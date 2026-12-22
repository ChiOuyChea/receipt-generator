<?php

namespace App\Actions\Payments;

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use Illuminate\Validation\ValidationException;

/**
 * When payments may change (plan §3.4): add only while Active; edit/delete while Active or Paid,
 * unless the goods were handed over; never once the agreement is closed. The amount can never take
 * the total paid above the (fixed) price.
 */
final class PaymentRules
{
    public static function assertCanAdd(Agreement $agreement): void
    {
        if ($agreement->status !== AgreementStatus::Active) {
            throw ValidationException::withMessages(['agreement' => __('payments.not_active')]);
        }
    }

    public static function assertCanChange(Agreement $agreement): void
    {
        if (! in_array($agreement->status, [AgreementStatus::Active, AgreementStatus::Paid], true)) {
            throw ValidationException::withMessages(['agreement' => __('payments.locked')]);
        }

        if ($agreement->handed_over_on) {
            throw ValidationException::withMessages(['agreement' => __('payments.handed_over')]);
        }
    }

    /** @param  int  $credit  the amount this payment already counts for (when editing or restoring) */
    public static function assertWithinRemaining(Agreement $agreement, int $amountCents, int $credit = 0): void
    {
        $available = $agreement->remainingCents() + $credit;

        if ($amountCents > $available) {
            throw ValidationException::withMessages([
                'amount' => __('payments.over_remaining', ['remaining' => '$'.number_format($available / 100, 2)]),
            ]);
        }
    }
}
