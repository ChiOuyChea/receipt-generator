<?php

namespace App\Actions\Receipts;

use App\Actions\Agreements\AgreementActivity;
use App\Models\Agreement;
use App\Models\Product;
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
 * - A line tapped from the product list carries `product_id`. One that isn't in the list is saved
 *   without it, so the receipt still saves. A typed line named like a product (capitals and spaces
 *   aside) is linked to it, so it counts as that product's sale. The line keeps its own name and
 *   price either way.
 * - An order the buyer collects ("pickup") keeps no address and no delivery fee, whatever was sent.
 * - The order starts open, or completed when the goods are handed over there and then: a pickup, or
 *   a receipt made at an agreement's hand-over.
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
        return Receipt::withTrashed()->with(['items', 'creator', 'statusChanger'])->find($id);
    }

    /**
     * The products the lines point at that exist, keyed by lower-case id.
     *
     * @param  list<array<string, mixed>>  $items
     * @return array<string, true>
     */
    private function knownProducts(array $items): array
    {
        $ids = collect($items)->pluck('product_id')->filter()->map(fn ($id) => strtolower((string) $id))->unique()->values();
        if ($ids->isEmpty()) {
            return [];
        }

        return Product::query()->whereIn('id', $ids)->pluck('id')->mapWithKeys(fn ($id) => [strtolower($id) => true])->all();
    }

    /** The agreement shows its hand-over receipt: the first one made for it, until that is cancelled. */
    private function linkAgreement(User $user, Receipt $receipt): void
    {
        $agreement = Agreement::query()->lockForUpdate()->find($receipt->agreement_id);
        if (! $agreement) {
            return;
        }

        if ($agreement->receipt_id === null || $agreement->receipt?->isCancelled()) {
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

        $products = $this->knownProducts($data['items']);
        $byName = Product::idsByNameKey(collect($data['items'])->pluck('name'));
        $items = collect($data['items'])->values()->map(fn (array $item, int $index) => [
            'position' => $index,
            'product_id' => isset($item['product_id']) && isset($products[strtolower($item['product_id'])])
                ? strtolower($item['product_id'])
                : ($byName[Product::nameKey($item['name'])] ?? null),
            'name' => trim($item['name']),
            'quantity' => Money::decimal($item['quantity'], 3),
            'unit_price_cents' => Money::toCents($item['unit_price']),
            ...Warranty::columns($item['warranty_value'] ?? null, $item['warranty_unit'] ?? null, $issuedOn),
        ]);
        $terms = trim((string) ($data['warranty_terms'] ?? ''));
        $hasWarranty = $items->contains(fn (array $item) => $item['warranty_value'] !== null);

        $pickup = ($data['delivery_service'] ?? null) === Receipt::SERVICE_PICKUP;
        $deliveryFee = $pickup ? 0 : Money::toCents($data['delivery_fee'] ?? 0);
        $discount = Money::toCents($data['discount'] ?? 0);
        $fixedTotal = isset($data['fixed_total']) ? Money::toCents($data['fixed_total']) : null;

        $receipt = new Receipt([
            'receipt_number' => $offline ? $data['client_number'] : $this->numbers->allocate(),
            'issued_on' => $issuedOn,
            'template_type' => $data['template_type'],
            'customer_name' => $data['customer_name'] ?? null,
            'phone' => $data['phone'] ?? null,
            'delivery_address' => $pickup ? null : ($data['delivery_address'] ?? null),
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
        $receipt->status = $pickup || $receipt->agreement_id ? Receipt::STATUS_COMPLETED : Receipt::STATUS_OPEN;
        $receipt->save();
        $receipt->items()->createMany($items->all());

        if ($receipt->agreement_id) {
            $this->linkAgreement($user, $receipt);
        }

        return $receipt->load(['items', 'creator', 'statusChanger']);
    }
}
