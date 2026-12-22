<?php

namespace App\Actions\Payments;

use App\Actions\Agreements\AgreementActivity;
use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\User;

/**
 * After any payment change (plan §3.1): Active → Paid in full when the payments reach the total
 * (dated by the latest payment), and Paid → Active again if an edit or delete reopens the balance.
 * Call with the agreement row locked, inside the payment's transaction.
 */
final class SyncAgreementBalance
{
    public static function handle(Agreement $agreement, ?User $user): void
    {
        $totalPaid = (int) $agreement->payments()->sum('amount_cents');
        $fullyPaid = $agreement->total_price_cents > 0 && $totalPaid >= $agreement->total_price_cents;
        $lastPaidOn = $agreement->payments()->max('paid_on');

        if ($agreement->status === AgreementStatus::Active && $fullyPaid) {
            $agreement->status = AgreementStatus::Paid;
            $agreement->paid_in_full_on = $lastPaidOn;
            $agreement->lock_version++;
            AgreementActivity::log($agreement, $user, 'paid_in_full', ['paid_in_full_on' => substr((string) $lastPaidOn, 0, 10)]);
        } elseif ($agreement->status === AgreementStatus::Paid && ! $fullyPaid) {
            $agreement->status = AgreementStatus::Active;
            $agreement->paid_in_full_on = null;
            $agreement->lock_version++;
            AgreementActivity::log($agreement, $user, 'reopened_balance');
        } elseif ($agreement->status === AgreementStatus::Paid) {
            // Still paid, but a payment date may have changed.
            $agreement->paid_in_full_on = $lastPaidOn;
        }

        // Recent payments count as recent activity for list ordering.
        $agreement->updated_by = $user?->id ?? $agreement->updated_by;
        $agreement->touch();
    }
}
