<?php

namespace App\Support;

use App\Models\ShopSetting;
use Carbon\CarbonInterface;

/**
 * Receipt numbers (decision 12): the first receipt of a day keeps today's format,
 * "ChiOuy-20261208"; later ones get "-2", "-3", … The prefix comes from shop settings and the
 * day is in the shop's timezone (Asia/Phnom_Penh).
 */
final class ReceiptNumbers
{
    /**
     * Takes the next number. Call inside the transaction that saves the receipt, so a failed
     * save gives the number back.
     */
    public function allocate(?CarbonInterface $day = null): string
    {
        $day ??= now();

        return $this->format($day, Counters::next(self::key($day)));
    }

    /** The number the next receipt will get, without taking it (shown before Create PDF). */
    public function peek(?CarbonInterface $day = null): string
    {
        $day ??= now();

        return $this->format($day, Counters::current(self::key($day)) + 1);
    }

    private static function key(CarbonInterface $day): string
    {
        return 'receipt:'.$day->format('Ymd');
    }

    private function format(CarbonInterface $day, int $sequence): string
    {
        $base = ShopSetting::current()->receipt_number_prefix.'-'.$day->format('Ymd');

        return $sequence === 1 ? $base : "{$base}-{$sequence}";
    }
}
