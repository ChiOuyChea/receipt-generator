<?php

namespace App\Support;

/**
 * Riel ↔ dollar cents, in whole integers (no floats). Rates are riel per dollar, e.g. 4,100.
 * Every conversion rounds down, in both directions (like src/lib/riel.js).
 */
final class Riel
{
    public const MIN_RATE = 1000;

    public const MAX_RATE = 10000;

    /** 410,000 ៛ at 4,100 → 10,000 cents. Rounded down: 40,000 ៛ → 975 cents (not 976). */
    public static function toCents(int $riel, int $rate): int
    {
        return intdiv($riel * 100, $rate);
    }

    /** $650.00 at 4,100 → 2,665,000 ៛. Rounded down: $10.01 at 4,123 → 41,271 ៛ (not 41,272). */
    public static function fromCents(int $cents, int $rate): int
    {
        return intdiv($cents * $rate, 100);
    }

    public static function format(int $riel): string
    {
        return number_format($riel).'៛';
    }
}
