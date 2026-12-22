<?php

namespace App\Http\Requests\Receipts;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Only the envelope is validated here; each entry is checked while importing, so one bad entry
 * is reported instead of rejecting the whole batch.
 */
class ImportReceiptsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'receipts' => ['required', 'array', 'max:200'],
            'receipts.*' => ['array'],
        ];
    }
}
