<?php

namespace App\Http\Requests\Agreements;

use App\Support\PaymentSchedule;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Drafts may be incomplete: every field is optional here. Completeness and phone formats are
 * checked when approving, so autosave never fails halfway through typing a phone number.
 */
class StoreAgreementRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'id' => ['sometimes', 'uuid'],
            ...self::contentRules(),
        ];
    }

    /** @return array<string, mixed> */
    public static function contentRules(): array
    {
        return [
            'title' => ['sometimes', 'nullable', 'string', 'max:120'],
            'title_is_custom' => ['sometimes', 'boolean'],
            'model' => ['sometimes', 'nullable', 'string', 'max:120'],
            'total_price' => ['sometimes', 'nullable', 'numeric', 'decimal:0,2', 'gt:0', 'max:1000000'],
            'buyer_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'buyer_phone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'seller_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'seller_phone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'delivery_days' => ['sometimes', 'nullable', 'integer', 'between:1,365'],
            'internal_note' => ['sometimes', 'nullable', 'string', 'max:2000'],
            // Team only (Phase 7c): both or neither; null and null clears it.
            ...PaymentSchedule::rules(),
        ];
    }
}
