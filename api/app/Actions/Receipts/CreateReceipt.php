<?php

namespace App\Actions\Receipts;

use App\Actions\Agreements\AgreementActivity;
use App\Models\Agreement;
use App\Models\Receipt;
use App\Models\User;
use App\Support\Money;
use App\Support\ReceiptNumbers;
use App\Support\ReceiptTotals;
use App\Support\Warranty;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Saves a receipt from the receipt page.
 *
 * - The app sends its own UUID, so retrying the same request returns the receipt already saved
 *   instead of creating a second one with a new number.
 * - Online, the server assigns the number. A receipt made offline sends `client_number`: the
 *   number already printed on its PDF, which is kept as-is (origin "offline").
 * - Totals are recalculated here from the items, in exact cents.
 * - A product's warranty end date is worked out here from the receipt date (App\Support\Warranty).
 *   The warranty conditions are kept only when a product has a warranty, as only then are they
 *   printed.
 */
final class CreateReceipt
{
    public function __construct(private readonly ReceiptNumbers $numbers) {}

    /**
     * @param  array<string, mixed>  $data  validated StoreReceiptRequest data
     * @return array{0: Receipt, 1: bool} the receipt and whether it was created now
     */
    public function handle(User $user, array $data): array
    {
        if ($existing = $this->find($data['id'])) {
            return [$existing, false];
        }

        try {
            return [DB::transaction(fn () => $this->create($user, $data)), true];
        } catch (UniqueConstraintViolationException $exception) {
            // The same receipt arrived twice at once; the other request saved it.
            return [$this->find($data['id']) ?? throw $exception, false];
        }
    }

    private function find(string $id): ?Receipt
    {
        return Receipt::withTrashed()->with(['items', 'creator'])->find($id);
    }

    /** The agreement shows its hand-over receipt (the first one made for it). */
    private function linkAgreement(User $user, Receipt $receipt): void
    {
        $agreement = Agreement::query()->lockForUpdate()->find($receipt->agreement_id);
        if (! $agreement) {
            return;
        }

        if ($agreement->receipt_id === null) {
            $agreement->receipt_id = $receipt->id;
            $agreement->saveQuietly();
        }
        AgreementActivity::log($agreement, $user, 'receipt_created', ['receipt_id' => $receipt->id, 'receipt_number' => $receipt->receipt_number]);
    }

    /** @param  array<string, mixed>  $data */
    private function create(User $user, array $data): Receipt
    {
        $offline = filled($data['client_number'] ?? null);
        $issuedOn = $offline && isset($data['issued_on']) ? $data['issued_on'] : today()->toDateString();

        $items = collect($data['items'])->values()->map(fn (array $item, int $index) => [
            'position' => $index,
            'name' => trim($item['name']),
            'quantity' => Money::decimal($item['quantity'], 3),
            'unit_price_cents' => Money::toCents($item['unit_price']),
            ...Warranty::columns($item['warranty_value'] ?? null, $item['warranty_unit'] ?? null, $issuedOn),
        ]);
        $terms = trim((string) ($data['warranty_terms'] ?? ''));
        $hasWarranty = $items->contains(fn (array $item) => $item['warranty_value'] !== null);

        $deliveryFee = Money::toCents($data['delivery_fee'] ?? 0);
        $discount = Money::toCents($data['discount'] ?? 0);
        $fixedTotal = isset($data['fixed_total']) ? Money::toCents($data['fixed_total']) : null;

        $receipt = new Receipt([
            'receipt_number' => $offline ? $data['client_number'] : $this->numbers->allocate(),
            'issued_on' => $issuedOn,
            'template_type' => $data['template_type'],
            'customer_name' => $data['customer_name'] ?? null,
            'phone' => $data['phone'] ?? null,
            'delivery_address' => $data['delivery_address'] ?? null,
            'delivery_service' => $data['delivery_service'] ?? null,
            'delivery_service_custom' => $data['delivery_service_custom'] ?? null,
            'delivery_fee_cents' => $deliveryFee,
            'discount_cents' => $discount,
            'fixed_total_cents' => $fixedTotal,
            'notes' => $data['notes'] ?? null,
            'warranty_terms' => $hasWarranty && $terms !== '' ? $terms : null,
            ...ReceiptTotals::calculate($items, $deliveryFee, $discount, $fixedTotal),
        ]);

        $receipt->id = $data['id'];
        $receipt->origin = $offline ? Receipt::ORIGIN_OFFLINE : Receipt::ORIGIN_APP;
        $receipt->created_by = $user->id;
        $receipt->agreement_id = $data['agreement_id'] ?? null;
        $receipt->save();
        $receipt->items()->createMany($items->all());

        if ($receipt->agreement_id) {
            $this->linkAgreement($user, $receipt);
        }

        return $receipt->load(['items', 'creator']);
    }
}
