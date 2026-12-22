<?php

namespace App\Actions\Payments;

use App\Models\Agreement;
use App\Support\Money;
use App\Support\Riel;
use Illuminate\Validation\ValidationException;

/**
 * The dollar value a payment counts for, from validated fields: a dollar amount, or a riel amount
 * and rate (Phase 6). It can never take the total above the price. Riel converts rounded down, and
 * so does what remains when shown in riel: paying that riel amount settles the balance in full, even
 * at a rate like 4,123 where rounding down twice would otherwise leave a cent behind.
 */
final class PaymentAmount
{
    /**
     * @param  array<string, mixed>  $data  validated payment fields
     * @param  int  $credit  what this payment already counts for (when editing)
     * @return array{amount_cents: int, currency: string, amount_khr: ?int, khr_rate: ?int}
     */
    public static function resolve(Agreement $agreement, array $data, int $credit = 0): array
    {
        $available = $agreement->remainingCents() + $credit;

        if (($data['currency'] ?? 'USD') !== 'KHR') {
            $cents = Money::toCents($data['amount']);
            PaymentRules::assertWithinRemaining($agreement, $cents, $credit);

            return ['amount_cents' => $cents, 'currency' => 'USD', 'amount_khr' => null, 'khr_rate' => null];
        }

        $riel = (int) $data['amount_khr'];
        $rate = (int) $data['khr_rate'];
        $cents = Riel::toCents($riel, $rate);
        $remainingRiel = Riel::fromCents($available, $rate);

        if ($cents < $available && $riel >= $remainingRiel) {
            $cents = $available;
        }

        if ($cents < 1) {
            throw ValidationException::withMessages(['amount_khr' => __('payments.riel_too_small')]);
        }

        if ($cents > $available) {
            throw ValidationException::withMessages(['amount_khr' => __('payments.riel_over_remaining', [
                'remaining' => '$'.number_format($available / 100, 2),
                'riel' => Riel::format($remainingRiel),
            ])]);
        }

        return ['amount_cents' => $cents, 'currency' => 'KHR', 'amount_khr' => $riel, 'khr_rate' => $rate];
    }
}
