<?php

namespace App\Actions\Receipts;

use App\Models\Product;
use App\Models\Receipt;
use App\Models\User;
use App\Support\Money;
use App\Support\ReceiptTotals;
use App\Support\Warranty;
use Carbon\Carbon;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * Imports receipt history saved in a browser before the API existed (plan §6).
 *
 * Entries arrive exactly as the old app stored them (camelCase, numbers as strings, dates like
 * "Dec 08, 2026"). Each is matched by its browser id (`legacy_client_id`), so running the import
 * twice is safe. One bad entry never stops the rest. Imported receipts keep their number and
 * creation time, count as created by the importing user (decision 19), and don't use up any of
 * today's receipt numbers.
 *
 * Entries made after warranties existed also carry `issuedOn` (ISO), `warrantyTerms` and
 * `products[].warranty`. A warranty that isn't valid is dropped, not the entry: the receipt still
 * counts, and the warranty was never printed as anything else.
 */
final class ImportLegacyReceipts
{
    /**
     * @param  list<array<string, mixed>>  $entries
     * @return array{imported: int, skipped: int, failed: list<array{id: string, receipt_number: string, message: string}>}
     */
    public function handle(User $user, array $entries): array
    {
        $ids = array_values(array_filter(array_map(fn ($entry) => (string) ($entry['id'] ?? ''), $entries)));
        $known = Receipt::withTrashed()->whereIn('legacy_client_id', $ids)->pluck('legacy_client_id')->flip()->all();

        $result = ['imported' => 0, 'skipped' => 0, 'failed' => []];

        foreach ($entries as $entry) {
            $id = Str::limit((string) ($entry['id'] ?? ''), 64, '');
            $number = trim((string) ($entry['receiptNumber'] ?? ''));

            if ($id === '' || $number === '') {
                $result['failed'][] = ['id' => $id, 'receipt_number' => $number, 'message' => 'Missing id or receipt number.'];

                continue;
            }

            if (isset($known[$id])) {
                $result['skipped']++;

                continue;
            }

            try {
                DB::transaction(fn () => $this->importOne($user, $id, $number, $entry));
                $known[$id] = true;
                $result['imported']++;
            } catch (UniqueConstraintViolationException) {
                $result['skipped']++;
            } catch (Throwable $exception) {
                report($exception);
                $result['failed'][] = ['id' => $id, 'receipt_number' => $number, 'message' => 'Could not be imported.'];
            }
        }

        return $result;
    }

    /** @param  array<string, mixed>  $entry */
    private function importOne(User $user, string $id, string $number, array $entry): void
    {
        $customer = Arr::wrap($entry['customerInfo'] ?? []);
        $createdAt = $this->parseTimestamp($entry['createdAt'] ?? null) ?? now();
        $issuedOn = $this->parseReceiptDate($entry['issuedOn'] ?? null)
            ?? $this->parseReceiptDate($entry['receiptDate'] ?? null)
            ?? $createdAt->copy()->timezone(config('app.timezone'))->startOfDay();

        $lines = collect(Arr::wrap($entry['products'] ?? []))->filter(fn ($product) => is_array($product))->values();
        // A line keeps the product it was tapped from once that product is on the server (the app
        // moves the browser's products first, with their ids); otherwise a line named like a
        // product counts as its sale (as CreateReceipt).
        $givenIds = $lines->map(fn (array $product) => $product['productId'] ?? null)->filter(fn ($id) => is_string($id) && Str::isUuid($id))->unique()->values();
        $known = $givenIds->isEmpty() ? [] : Product::query()->whereIn('id', $givenIds->all())->pluck('id')->flip()->all();
        $byName = Product::idsByNameKey($lines->map(fn (array $product) => (string) ($product['name'] ?? '')));
        $items = $lines
            ->map(fn (array $product, int $index) => [
                'position' => $index,
                'product_id' => is_string($product['productId'] ?? null) && isset($known[$product['productId']])
                    ? $product['productId']
                    : ($byName[Product::nameKey(Str::limit(trim((string) ($product['name'] ?? '')), 255, ''))] ?? null),
                'name' => Str::limit(trim((string) ($product['name'] ?? '')), 255, ''),
                'quantity' => $this->nonNegative(Money::decimal($product['quantity'] ?? 0, 3)),
                'unit_price_cents' => max(0, Money::toCents($product['unitPrice'] ?? 0)),
                ...Warranty::columns(
                    is_array($product['warranty'] ?? null) ? ($product['warranty']['value'] ?? null) : null,
                    is_array($product['warranty'] ?? null) ? ($product['warranty']['unit'] ?? null) : null,
                    $issuedOn->toDateString(),
                ),
            ]);
        $terms = $items->contains(fn (array $item) => $item['warranty_value'] !== null)
            ? $this->text(is_string($entry['warrantyTerms'] ?? null) ? $entry['warrantyTerms'] : null, Warranty::TERMS_MAX)
            : null;

        // The old app showed negative fees and discounts as 0, so import them as 0.
        $pickup = ($customer['deliveryService'] ?? null) === Receipt::SERVICE_PICKUP;
        $deliveryFee = $pickup ? 0 : max(0, Money::toCents($customer['deliveryFee'] ?? 0));
        $discount = max(0, Money::toCents($customer['discount'] ?? 0));
        $fixedRaw = $customer['fixedTotalPrice'] ?? '';
        $fixedTotal = $fixedRaw === '' || $fixedRaw === null || Money::toCents($fixedRaw) < 0 ? null : Money::toCents($fixedRaw);

        $receipt = new Receipt([
            'receipt_number' => Str::limit($number, 60, ''),
            'issued_on' => $issuedOn,
            'template_type' => ($entry['templateType'] ?? '') === 'elderly' ? 'elderly' : 'standard',
            'customer_name' => $this->text($customer['customerName'] ?? null, 120),
            'phone' => $this->text($customer['phoneNumber'] ?? null, 60),
            'delivery_address' => $pickup ? null : $this->text($customer['deliveryAddress'] ?? null, 1000),
            'delivery_service' => $this->text($customer['deliveryService'] ?? null, 40),
            'delivery_service_custom' => $this->text($customer['deliveryServiceCustom'] ?? null, 120),
            'delivery_fee_cents' => $deliveryFee,
            'discount_cents' => $discount,
            'fixed_total_cents' => $fixedTotal,
            'notes' => $this->text($customer['notes'] ?? null, 2000),
            'warranty_terms' => $terms,
            ...ReceiptTotals::calculate($items, $deliveryFee, $discount, $fixedTotal),
        ]);

        $receipt->origin = Receipt::ORIGIN_LEGACY_IMPORT;
        $receipt->legacy_client_id = $id;
        // Saved before orders had a status: a past sale, so completed.
        $receipt->status = in_array($entry['status'] ?? null, Receipt::STATUSES, true) ? $entry['status'] : Receipt::STATUS_COMPLETED;
        $receipt->created_by = $user->id;
        $receipt->created_at = $createdAt;
        $receipt->updated_at = now();
        $receipt->save();
        $receipt->items()->createMany($items->all());
    }

    /** "Dec 08, 2026" (the old app's en-US format) → that date. */
    private function parseReceiptDate(mixed $value): ?Carbon
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        $value = trim($value);

        foreach (['M d, Y', 'M j, Y', 'd-m-Y', 'Y-m-d'] as $format) {
            try {
                $date = Carbon::createFromFormat('!'.$format, $value, config('app.timezone'));
            } catch (Throwable) {
                continue;
            }

            // Reject overflowing dates such as "Feb 30, 2026".
            if ($date && $date->format($format) === $value) {
                return $date;
            }
        }

        return null;
    }

    private function parseTimestamp(mixed $value): ?Carbon
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            // Timestamps are stored without a zone, in the shop's timezone, so convert first:
            // "2026-11-20T03:15:00Z" is 10:15 in Phnom Penh.
            return Carbon::parse($value)->setTimezone(config('app.timezone'));
        } catch (Throwable) {
            return null;
        }
    }

    private function text(mixed $value, int $max): ?string
    {
        $text = trim((string) ($value ?? ''));

        return $text === '' ? null : Str::limit($text, $max, '');
    }

    private function nonNegative(string $decimal): string
    {
        return bccomp($decimal, '0', 3) < 0 ? '0.000' : $decimal;
    }
}
