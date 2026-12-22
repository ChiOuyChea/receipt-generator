<?php

namespace App\Support;

/**
 * Exact decimal arithmetic for money (bcmath, no floats). Amounts are stored as integer cents.
 */
final class Money
{
    /** "12.555" → 1256 (rounded half up). Non-numeric input counts as 0. */
    public static function toCents(string|int|float|null $value): int
    {
        return (int) self::roundHalfUp(bcmul(self::decimal($value, 6), '100', 6));
    }

    /** A plain decimal string with at most $scale decimals: 1.5 → "1.500", "abc" → "0.000". */
    public static function decimal(string|int|float|null $value, int $scale = 3): string
    {
        if (is_float($value)) {
            $value = sprintf('%.'.($scale + 4).'F', $value);
        }

        $value = trim((string) $value);

        if (! is_numeric($value) || stripos($value, 'e') !== false) {
            return bcadd('0', '0', $scale);
        }

        return bcadd($value, '0', $scale);
    }

    /** Rounds a decimal string to a whole number, halves away from zero: "2.5" → "3", "-2.5" → "-3". */
    public static function roundHalfUp(string $decimal): string
    {
        return bcadd($decimal, str_starts_with($decimal, '-') ? '-0.5' : '0.5', 0);
    }
}
