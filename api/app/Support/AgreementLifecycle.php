<?php

namespace App\Support;

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use InvalidArgumentException;

/**
 * What needs attention on an agreement (plan §3.3), in calendar days and months in the shop's
 * timezone (Asia/Phnom_Penh).
 *
 * Clause 4: the clock starts at the latest of approval, last payment and last buyer reply. Three
 * calendar months later a reminder is due (30 Nov + 3 months = 28 Feb). After the reminder the
 * buyer has 7 days to pay or reply; after that the agreement may be terminated. A payment or reply
 * after the reminder clears it.
 * Clause 2: once paid in full, delivery is due within `delivery_days`; "due soon" is the last 2 days.
 * Payment schedule (Phase 7c, team only): an active agreement with a schedule expects its next
 * payment at the latest of approval and last payment, plus the interval (PaymentSchedule). After
 * that date it's "payment late"; from 2 days before, "payment due soon". Agreements without a
 * schedule never get these flags.
 *
 * The same rules exist twice, deliberately: in PHP for one agreement (`for()`), and as SQL for
 * list filters and dashboard counts (`scope()`). A test keeps the two in agreement.
 */
final class AgreementLifecycle
{
    public const REMINDER_AFTER_MONTHS = 3;

    public const REPLY_DAYS = 7;

    public const DELIVERY_SOON_DAYS = 2;

    public const FLAGS = ['reminder_due', 'awaiting_reply', 'termination_eligible', 'delivery_due_soon', 'delivery_overdue', 'payment_late', 'payment_due_soon'];

    /**
     * @return array{
     *     attention: list<string>,
     *     activity_anchor: ?string,
     *     reminder_due_from: ?string,
     *     reply_by: ?string,
     *     reply_days_left: ?int,
     *     delivery_days_left: ?int,
     *     next_payment_on: ?string,
     *     next_payment_days: ?int,
     * }
     */
    public static function for(Agreement $agreement, ?CarbonInterface $today = null): array
    {
        $today = CarbonImmutable::parse(($today ?? today())->toDateString());
        $result = [
            'attention' => [],
            'activity_anchor' => null,
            'reminder_due_from' => null,
            'reply_by' => null,
            'reply_days_left' => null,
            'delivery_days_left' => null,
            'next_payment_on' => null,
            'next_payment_days' => null,
        ];

        if ($agreement->trashed()) {
            return $result;
        }

        if ($agreement->status === AgreementStatus::Active && $agreement->approved_on) {
            $activity = self::latest($agreement->lastPaymentOn(), $agreement->buyer_replied_on?->toDateString());
            $anchor = self::latest($agreement->approved_on->toDateString(), $activity);
            $reminder = $agreement->reminder_sent_on?->toDateString();
            $pending = $reminder !== null && ($activity === null || $activity < $reminder);
            $dueFrom = CarbonImmutable::parse($anchor)->addMonthsNoOverflow(self::REMINDER_AFTER_MONTHS);

            $result['activity_anchor'] = $anchor;
            $result['reminder_due_from'] = $dueFrom->toDateString();

            if ($pending) {
                $deadline = CarbonImmutable::parse($reminder)->addDays(self::REPLY_DAYS);
                $result['reply_by'] = $deadline->toDateString();
                if ($today->lessThanOrEqualTo($deadline)) {
                    $result['attention'][] = 'awaiting_reply';
                    $result['reply_days_left'] = (int) $today->diffInDays($deadline);
                } else {
                    $result['attention'][] = 'termination_eligible';
                    $result['reply_days_left'] = 0;
                }
            } elseif ($dueFrom->lessThanOrEqualTo($today)) {
                $result['attention'][] = 'reminder_due';
            }

            if ($agreement->payment_every && $agreement->payment_unit) {
                $from = self::latest($agreement->approved_on->toDateString(), $agreement->lastPaymentOn());
                $next = PaymentSchedule::next($from, $agreement->payment_every, $agreement->payment_unit);
                $days = (int) $today->diffInDays($next, false);
                $result['next_payment_on'] = $next->toDateString();
                $result['next_payment_days'] = $days;
                if ($days < 0) {
                    $result['attention'][] = 'payment_late';
                } elseif ($days <= PaymentSchedule::DUE_SOON_DAYS) {
                    $result['attention'][] = 'payment_due_soon';
                }
            }
        }

        if ($agreement->status === AgreementStatus::Paid && ! $agreement->handed_over_on && ($due = $agreement->deliveryDueOn())) {
            $daysLeft = (int) $today->diffInDays(CarbonImmutable::parse($due->toDateString()), false);
            $result['delivery_days_left'] = $daysLeft;
            if ($daysLeft < 0) {
                $result['attention'][] = 'delivery_overdue';
            } elseif ($daysLeft <= self::DELIVERY_SOON_DAYS) {
                $result['attention'][] = 'delivery_due_soon';
            }
        }

        return $result;
    }

    /**
     * Restricts a query to agreements with this flag ('any' = at least one).
     *
     * @param  Builder<Agreement>  $query
     */
    public static function scope(Builder $query, string $flag, ?CarbonInterface $today = null): void
    {
        [$sql, $bindings] = self::condition($flag, $today ?? today());
        $query->whereRaw($sql, $bindings);
    }

    /**
     * SQL condition (and bindings) for a flag, against the `agreements` table.
     *
     * @return array{0: string, 1: list<string>}
     */
    public static function condition(string $flag, CarbonInterface $today): array
    {
        $day = $today->toDateString();

        $lastPayment = '(select max(p.paid_on) from agreement_payments p where p.agreement_id = agreements.id and p.deleted_at is null)';
        $activity = Sql::latestDate($lastPayment, 'agreements.buyer_replied_on');
        $anchor = Sql::latestDate('agreements.approved_on', $lastPayment, 'agreements.buyer_replied_on');
        $pending = "(agreements.reminder_sent_on is not null and ({$activity} is null or {$activity} < agreements.reminder_sent_on))";
        $months = self::REMINDER_AFTER_MONTHS;
        $replyDays = self::REPLY_DAYS;
        $soonDays = self::DELIVERY_SOON_DAYS;
        $active = "agreements.status = 'active' and agreements.approved_on is not null";
        $awaitingDelivery = "agreements.status = 'paid' and agreements.handed_over_on is null and agreements.paid_in_full_on is not null and agreements.delivery_days is not null";
        $scheduled = "{$active} and agreements.payment_every is not null and agreements.payment_unit is not null";
        $nextPayment = self::nextPaymentSql();
        $paymentSoonDays = PaymentSchedule::DUE_SOON_DAYS;

        $conditions = [
            'reminder_due' => ["({$active} and not {$pending} and {$anchor} + interval {$months} month <= cast(? as date))", [$day]],
            'awaiting_reply' => ["({$active} and {$pending} and agreements.reminder_sent_on + interval {$replyDays} day >= cast(? as date))", [$day]],
            'termination_eligible' => ["({$active} and {$pending} and agreements.reminder_sent_on + interval {$replyDays} day < cast(? as date))", [$day]],
            'delivery_due_soon' => ["({$awaitingDelivery} and agreements.paid_in_full_on + interval agreements.delivery_days day between cast(? as date) and cast(? as date) + interval {$soonDays} day)", [$day, $day]],
            'delivery_overdue' => ["({$awaitingDelivery} and agreements.paid_in_full_on + interval agreements.delivery_days day < cast(? as date))", [$day]],
            'payment_late' => ["({$scheduled} and {$nextPayment} < cast(? as date))", [$day]],
            'payment_due_soon' => ["({$scheduled} and {$nextPayment} between cast(? as date) and cast(? as date) + interval {$paymentSoonDays} day)", [$day, $day]],
        ];

        if ($flag === 'any') {
            return [
                '('.implode(' or ', array_column($conditions, 0)).')',
                array_merge(...array_column($conditions, 1)),
            ];
        }

        if (! isset($conditions[$flag])) {
            throw new InvalidArgumentException("Unknown attention flag [{$flag}].");
        }

        return $conditions[$flag];
    }

    /** SQL for the date the clause 4 clock starts (for "longest inactive" sorting). */
    public static function anchorSql(): string
    {
        $lastPayment = '(select max(p.paid_on) from agreement_payments p where p.agreement_id = agreements.id and p.deleted_at is null)';

        return Sql::latestDate('agreements.approved_on', $lastPayment, 'agreements.buyer_replied_on');
    }

    /**
     * SQL for the next payment date (null without a schedule): the latest of approval and last
     * payment, plus the schedule. Meaningful for active agreements only.
     */
    public static function nextPaymentSql(): string
    {
        $lastPayment = '(select max(p.paid_on) from agreement_payments p where p.agreement_id = agreements.id and p.deleted_at is null)';

        return PaymentSchedule::nextSql(Sql::latestDate('agreements.approved_on', $lastPayment));
    }

    private static function latest(?string ...$dates): ?string
    {
        $dates = array_filter($dates);

        return $dates ? max($dates) : null;
    }
}
