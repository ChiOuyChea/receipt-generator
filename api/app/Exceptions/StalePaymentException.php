<?php

namespace App\Exceptions;

use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Support\PaymentPayload;
use Exception;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The payment's details changed after the owner opened it (Phase 8, plan §3.4), so confirming
 * what they saw would confirm something else. Answers 409 with the payment as it is now, so the
 * app can show it again.
 */
class StalePaymentException extends Exception
{
    public function __construct(public readonly AgreementPayment $current)
    {
        $name = $current->editor?->name;

        parent::__construct($name ? __('payments.confirm_stale', ['name' => $name]) : __('payments.confirm_stale_unknown'));
    }

    public function render(Request $request): JsonResponse
    {
        $agreement = Agreement::query()->findOrFail($this->current->agreement_id);

        return response()->json([
            'message' => $this->getMessage(),
            'data' => PaymentPayload::one($agreement, $this->current)->resolve($request),
        ], 409);
    }
}
