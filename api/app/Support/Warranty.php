<?php

namespace App\Support;

use Carbon\CarbonImmutable;
use Illuminate\Validation\Rule;

/**
 * Product warranty on receipts (plan-warranty.md). The same rules as the app's
 * src/lib/warranty.js: keep the two in step (both test suites run
 * api/tests/fixtures/warranty-end-dates.json).
 *
 * The warranty starts on the receipt date. Its end date is the last covered day: whole days, or
 * calendar months and years that end on the last day of a shorter month
 * (31 Jan + 1 month = 28 Feb, 29 Feb + 1 year = 28 Feb), the payment schedule's rule.
 */
final class Warranty
{
    /** The units, each with its largest count. */
    public const UNITS = ['day' => 365, 'month' => 60, 'year' => 10];

    /** Longest warranty conditions text. */
    public const TERMS_MAX = 1000;

    public static function isValid(mixed $value, mixed $unit): bool
    {
        $max = is_string($unit) ? (self::UNITS[$unit] ?? null) : null;
        $count = self::count($value);

        return $max !== null && $count !== null && $count >= 1 && $count <= $max;
    }

    /** The last covered day, counted from the receipt date (Y-m-d). */
    public static function endsOn(string $issuedOn, int $value, string $unit): CarbonImmutable
    {
        $date = CarbonImmutable::parse($issuedOn)->startOfDay();

        return match ($unit) {
            'day' => $date->addDays($value),
            'month' => $date->addMonthsNoOverflow($value),
            'year' => $date->addMonthsNoOverflow(12 * $value),
        };
    }

    /**
     * The item's warranty columns: all three set for a valid warranty, all three null otherwise.
     *
     * @return array{warranty_value: int|null, warranty_unit: string|null, warranty_ends_on: string|null}
     */
    public static function columns(mixed $value, mixed $unit, string $issuedOn): array
    {
        if (! self::isValid($value, $unit)) {
            return ['warranty_value' => null, 'warranty_unit' => null, 'warranty_ends_on' => null];
        }

        $count = self::count($value);

        return [
            'warranty_value' => $count,
            'warranty_unit' => $unit,
            'warranty_ends_on' => self::endsOn($issuedOn, $count, $unit)->toDateString(),
        ];
    }

    /**
     * Validation for one item: value and unit both or neither (null and null is no warranty), the
     * count within its unit's range. One without the other is refused, so a warranty is never
     * half set.
     *
     * @return array<string, mixed>
     */
    public static function itemRules(string $prefix = 'items.*.'): array
    {
        $value = "{$prefix}warranty_value";
        $unit = "{$prefix}warranty_unit";

        return [
            // forEach gets the item ($context) the count belongs to, so the limit is its own
            // unit's. It must be the attribute's only rule: Laravel compiles a forEach only then.
            $value => Rule::forEach(function (mixed $count, string $attribute, mixed $data = null, mixed $context = null) use ($unit) {
                $max = is_array($context) && is_string($context['warranty_unit'] ?? null)
                    ? (self::UNITS[$context['warranty_unit']] ?? max(self::UNITS))
                    : max(self::UNITS);

                return ['nullable', 'integer', "required_with:{$unit}", 'min:1', "max:{$max}"];
            }),
            $unit => ['nullable', 'string', Rule::in(array_keys(self::UNITS)), "required_with:{$value}"],
        ];
    }

    /** The count as a whole number, or null when it isn't one. */
    private static function count(mixed $value): ?int
    {
        if (is_int($value)) {
            return $value;
        }

        if (is_string($value) && preg_match('/^\d{1,5}$/', trim($value))) {
            return (int) trim($value);
        }

        if (is_float($value) && floor($value) === $value && $value >= 0 && $value < 100000) {
            return (int) $value;
        }

        return null;
    }
}
