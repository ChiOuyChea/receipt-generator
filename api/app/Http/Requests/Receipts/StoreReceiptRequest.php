<?php

namespace App\Http\Requests\Receipts;

use App\Models\Receipt;
use App\Support\Warranty;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Mirrors the receipt page's own checks (products: name, quantity > 0, price ≥ 0; delivery:
 * phone, address, fee ≥ 0; a ticked warranty within its unit's range), so anything the page accepts
 * is saved. An order the buyer collects (delivery service "pickup") needs no phone, address or fee.
 */
class StoreReceiptRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $delivered = Rule::requiredIf($this->input('delivery_service') !== Receipt::SERVICE_PICKUP);
        $money = ['numeric', 'decimal:0,6', 'min:0', 'max:999999999'];

        return [
            'id' => ['required', 'uuid'],
            'client_number' => ['nullable', 'string', 'max:60'],
            'issued_on' => ['nullable', 'date_format:Y-m-d', 'required_with:client_number'],
            'template_type' => ['required', 'in:standard,elderly'],
            'customer_name' => ['nullable', 'string', 'max:120'],
            'phone' => [$delivered, 'nullable', 'string', 'max:60'],
            'delivery_address' => [$delivered, 'nullable', 'string', 'max:1000'],
            'delivery_service' => ['nullable', 'string', 'max:40'],
            'delivery_service_custom' => ['nullable', 'string', 'max:120'],
            'delivery_fee' => [$delivered, 'nullable', ...$money],
            'discount' => ['nullable', ...$money],
            'fixed_total' => ['nullable', ...$money],
            'notes' => ['nullable', 'string', 'max:2000'],
            // The warranty conditions printed on this receipt (kept only when a product has a warranty).
            'warranty_terms' => ['nullable', 'string', 'max:'.Warranty::TERMS_MAX],
            // Made at hand-over from an agreement (plan §5.5): links the two.
            'agreement_id' => ['nullable', 'uuid', Rule::exists('agreements', 'id')->whereNull('deleted_at')],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.name' => ['required', 'string', 'max:255'],
            'items.*.quantity' => ['required', 'numeric', 'decimal:0,3', 'gt:0', 'max:999999'],
            'items.*.unit_price' => ['required', ...$money],
            // The product a line was tapped from. One that isn't (or no longer is) in the list is
            // dropped, never refused: a receipt made offline must always save. (The app only ever
            // sends ids it got from the server, so something that isn't an id at all is refused.)
            'items.*.product_id' => ['nullable', 'uuid'],
            ...Warranty::itemRules(),
        ];
    }
}
