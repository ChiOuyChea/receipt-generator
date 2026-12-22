<?php

namespace App\Support;

use Carbon\CarbonImmutable;
use Illuminate\Support\Fluent;
use Illuminate\Validation\Rule;

/**
 * How often the team expects a payment (Phase 7c): every N days, weeks or months. Team only: it
 * is never printed and never on the buyer page, so clause 1 ("pay what you can") is unchanged.
 *
 * The next payment date is never stored. It is the latest of the approval date and the last
 * payment, plus the interval, in calendar days and months in the shop's timezone
 * (31 Jan + 1 month = 28 Feb, the same rule as clause 4).
 */
final class PaymentSchedule
{
    /** The units, each with its largest count. */
    public const UNITS = ['day' => 365, 'week' => 52, 'month' => 12];

    /** "Due soon": the next payment date is today or within this many days. */
    public const DUE_SOON_DAYS = 2;

    public static function next(string $from, int $every, string $unit): CarbonImmutable
    {
        $date = CarbonImmutable::parse($from);

        return match ($unit) {
            'day' => $date->addDays($every),
            'week' => $date->addDays(7 * $every),
            'month' => $date->addMonthsNoOverflow($every),
        };
    }

    /** The same date in SQL, against `agreements`, given the SQL for the date it counts from. */
    public static function nextSql(string $fromSql): string
    {
        return '(case agreements.payment_unit'
            ." when 'day' then {$fromSql} + agreements.payment_every::int"
            ." when 'week' then {$fromSql} + 7 * agreements.payment_every::int"
            ." when 'month' then ({$fromSql} + make_interval(months => agreements.payment_every::int))::date end)";
    }

    /**
     * Validation: both fields or neither (null and null clears the schedule), each count within
     * its unit's range. Sending one without the other is refused, so a schedule is never half set.
     *
     * @return array<string, list<mixed>>
     */
    public static function rules(string $every = 'payment_every', string $unit = 'payment_unit'): array
    {
        $everyRules = ["present_with:{$unit}", 'nullable', 'integer', "required_with:{$unit}", 'min:1', 'max:'.max(self::UNITS)];
        foreach (self::UNITS as $name => $max) {
            $everyRules[] = Rule::when(fn (Fluent $input) => $input->get($unit) === $name, ["max:{$max}"]);
        }

        return [
            $every => $everyRules,
            $unit => ["present_with:{$every}", 'nullable', 'string', Rule::in(array_keys(self::UNITS)), "required_with:{$every}"],
        ];
    }

    /**
     * The schedule as one value, for comparing and logging.
     *
     * @return array{every: int, unit: string}|null
     */
    public static function of(?int $every, ?string $unit): ?array
    {
        return $every && $unit ? ['every' => $every, 'unit' => $unit] : null;
    }
}
