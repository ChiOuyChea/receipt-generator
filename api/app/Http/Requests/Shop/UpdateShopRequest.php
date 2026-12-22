<?php

namespace App\Http\Requests\Shop;

use App\Support\PaymentSchedule;
use App\Support\Warranty;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Partial update: send only the fields that changed (the receipt page's shop dialog sends
 * name, address and phone; the settings page sends the defaults too).
 */
class UpdateShopRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $prefix = ['sometimes', 'required', 'string', 'max:20', 'regex:/^[A-Za-z0-9-]+$/'];

        return [
            'shop_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'shop_address' => ['sometimes', 'nullable', 'string', 'max:255'],
            'shop_phone' => ['sometimes', 'nullable', 'string', 'max:60'],
            'receipt_number_prefix' => $prefix,
            'agreement_number_prefix' => $prefix,
            'default_delivery_days' => ['sometimes', 'required', 'integer', 'between:1,365'],
            'khr_rate' => ['sometimes', 'required', 'integer', 'between:1000,10000'],
            // New agreements start with this payment schedule (Phase 7c): both or neither.
            ...PaymentSchedule::rules('default_payment_every', 'default_payment_unit'),
            // Printed on receipts that include a warranty (plan-warranty.md W3). Empty prints none.
            'warranty_terms' => ['sometimes', 'nullable', 'string', 'max:'.Warranty::TERMS_MAX],
        ];
    }
}
