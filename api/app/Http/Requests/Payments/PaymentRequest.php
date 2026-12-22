<?php

namespace App\Http\Requests\Payments;

use App\Models\AgreementPayment;
use App\Models\AgreementPaymentSlip;
use App\Support\Riel;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Record or edit a payment (plan §3.4). Amount and date are required; the amount is checked
 * against the remaining balance by the action, with the agreement row locked.
 */
class PaymentRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $creating = $this->isMethod('post');

        return [
            ...($creating ? ['id' => ['required', 'uuid']] : []),
            ...self::fieldRules(),
            // Phase 8, owner only (ignored for staff): record it as checked, or keep it confirmed
            // after changing what was checked.
            ...($creating ? ['confirmed' => ['sometimes', 'boolean']] : ['keep_confirmed' => ['sometimes', 'boolean']]),
            // Slip photos may come with a new payment: `slips[]`, or `slip` from app versions before it.
            ...($creating ? [...self::slipsRules(required: false), 'slip' => self::slipRules(required: false)] : []),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function fieldRules(string $prefix = ''): array
    {
        return [
            // Dollars by default; riel (Phase 6) sends the riel amount and the rate instead.
            $prefix.'currency' => ['nullable', Rule::in(['USD', 'KHR'])],
            $prefix.'amount' => ["required_unless:{$prefix}currency,KHR", 'nullable', 'numeric', 'decimal:0,2', 'gt:0', 'max:1000000'],
            $prefix.'amount_khr' => ["required_if:{$prefix}currency,KHR", 'nullable', 'integer', 'min:1', 'max:10000000000'],
            $prefix.'khr_rate' => ["required_if:{$prefix}currency,KHR", 'nullable', 'integer', 'between:'.Riel::MIN_RATE.','.Riel::MAX_RATE],
            $prefix.'paid_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:today'],
            $prefix.'method' => ['nullable', Rule::in(AgreementPayment::METHODS)],
            $prefix.'method_other' => ['nullable', 'string', 'max:60'],
            $prefix.'note' => ['nullable', 'string', 'max:500'],
        ];
    }

    /** @return list<string> */
    public static function slipRules(bool $required = true): array
    {
        // No SVG or PDF: a slip is a photo. The app resizes it to 1600px before upload.
        return [$required ? 'required' : 'nullable', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048'];
    }

    /**
     * Several slip photos at once, `slips[]`. How many a payment may have in all is checked when
     * they are stored, with the agreement locked.
     *
     * @return array<string, list<string>>
     */
    public static function slipsRules(bool $required = true): array
    {
        return [
            'slips' => [$required ? 'required' : 'nullable', 'array', 'max:'.AgreementPaymentSlip::MAX_PER_PAYMENT],
            'slips.*' => self::slipRules(),
        ];
    }
}
