<?php

namespace App\Support;

use App\Models\AgreementPayment;
use Illuminate\Support\Collection;

/**
 * "Payment #N" and the running balance, computed from date order rather than stored, so a
 * back-dated payment renumbers correctly (plan §3.4).
 */
final class PaymentLedger
{
    /**
     * @param  Collection<int, AgreementPayment>  $payments
     * @return array<string, array{number: int, paid_after_cents: int, remaining_after_cents: int}>
     */
    public static function for(Collection $payments, int $totalPriceCents): array
    {
        $ordered = $payments->sortBy([
            fn ($a, $b) => $a->paid_on <=> $b->paid_on,
            fn ($a, $b) => $a->created_at <=> $b->created_at,
            fn ($a, $b) => strcmp($a->id, $b->id),
        ])->values();

        $ledger = [];
        $paid = 0;
        foreach ($ordered as $index => $payment) {
            $paid += $payment->amount_cents;
            $ledger[$payment->id] = [
                'number' => $index + 1,
                'paid_after_cents' => $paid,
                'remaining_after_cents' => max(0, $totalPriceCents - $paid),
            ];
        }

        return $ledger;
    }
}
