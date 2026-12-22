<?php

namespace App\Support;

use App\Http\Resources\DayEventResource;
use App\Http\Resources\DayPaymentResource;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;
use Spatie\Activitylog\Models\Activity;

/**
 * What happened on one day, for the Today screen (Phase 8, plan-phase8-today.md §4.1). A day runs
 * from midnight to midnight in the app's time zone (Asia/Phnom_Penh), and a payment belongs to
 * the day it was recorded on (decision 6), whatever date it says it was paid.
 */
final class DayActivity
{
    /** Timeline entries per page. */
    public const EVENTS_PER_PAGE = 100;

    /** The most payments one day lists; its totals always count all of them. */
    public const PAYMENTS_LIMIT = 500;

    private const METHOD_ORDER = ['cash', 'aba', 'acleda', 'wing', 'other', null];

    private const PAYMENT_RELATIONS = ['agreement', 'creator', 'editor', 'confirmer', 'slips'];

    /**
     * The day's first and next midnight, as stored timestamps are written.
     *
     * @return array{0: string, 1: string}
     */
    public static function bounds(CarbonImmutable $day): array
    {
        return [$day->startOfDay()->format('Y-m-d H:i:s.u'), $day->addDay()->startOfDay()->format('Y-m-d H:i:s.u')];
    }

    /**
     * Payments recorded on the day (newest first), not deleted, of agreements not in Trash.
     *
     * @return Builder<AgreementPayment>
     */
    public static function paymentsQuery(CarbonImmutable $day): Builder
    {
        [$from, $to] = self::bounds($day);

        return AgreementPayment::query()
            ->whereHas('agreement')
            ->where('agreement_payments.created_at', '>=', $from)
            ->where('agreement_payments.created_at', '<', $to);
    }

    /**
     * Unconfirmed payments the owner still has to check: not deleted, agreement not in Trash.
     *
     * @return Builder<AgreementPayment>
     */
    public static function toConfirmQuery(): Builder
    {
        return AgreementPayment::query()->whereNull('confirmed_at')->whereHas('agreement');
    }

    /**
     * One page of the to-confirm queue, oldest recorded first. The cursor keeps the exact stored
     * time (to the microsecond) and the id: Laravel's own cursor drops the microseconds, which
     * repeats or skips payments recorded within the same second.
     *
     * @return array{0: Collection<int, AgreementPayment>, 1: ?string}
     */
    public static function toConfirmPage(?string $cursor, int $perPage): array
    {
        $query = self::toConfirmQuery();
        if ($cursor !== null) {
            $position = json_decode((string) base64_decode(strtr($cursor, '-_', '+/'), true), true);
            if (! is_array($position) || ! is_string($position[0] ?? null) || ! is_string($position[1] ?? null)) {
                throw ValidationException::withMessages(['cursor' => 'Invalid cursor.']);
            }
            [$at, $id] = $position;
            $query->where(fn (Builder $q) => $q->where('agreement_payments.created_at', '>', $at)
                ->orWhere(fn (Builder $q) => $q->where('agreement_payments.created_at', $at)->where('agreement_payments.id', '>', $id)));
        }

        $rows = $query->orderBy('agreement_payments.created_at')->orderBy('agreement_payments.id')->limit($perPage + 1)->get();
        $page = $rows->take($perPage);
        $last = $page->last();
        $next = $rows->count() > $perPage && $last
            ? rtrim(strtr(base64_encode(json_encode([$last->getRawOriginal('created_at'), $last->id])), '+/', '-_'), '=')
            : null;

        return [$page, $next];
    }

    /**
     * Payments as the Today screen shows them: each with its agreement, its place in that
     * agreement's ledger (#N, balance after) and what this user may do with it.
     *
     * @param  Collection<int, AgreementPayment>  $payments
     * @return list<DayPaymentResource>
     */
    public static function present(Collection $payments, ?User $user): array
    {
        $payments->loadMissing(self::PAYMENT_RELATIONS);

        $agreementIds = $payments->pluck('agreement_id')->unique()->values()->all();
        $ledgers = AgreementPayment::query()
            ->whereIn('agreement_id', $agreementIds)
            ->get(['id', 'agreement_id', 'paid_on', 'created_at', 'amount_cents'])
            ->groupBy('agreement_id');

        $ledger = [];
        $agreementCan = [];
        foreach ($payments->pluck('agreement')->unique('id') as $agreement) {
            $ledger += PaymentLedger::for($ledgers->get($agreement->id, collect()), (int) $agreement->total_price_cents);
            $agreementCan[$agreement->id] = PaymentPayload::can($agreement);
        }

        return $payments->map(fn (AgreementPayment $p) => new DayPaymentResource(
            $p,
            $ledger[$p->id] ?? null,
            PaymentPayload::paymentCan($p->agreement, $p, $user, $agreementCan[$p->agreement_id]),
        ))->values()->all();
    }

    /** @return list<DayPaymentResource> */
    public static function payments(CarbonImmutable $day, ?User $user): array
    {
        $payments = self::paymentsQuery($day)
            ->orderByDesc('agreement_payments.created_at')
            ->orderByDesc('agreement_payments.id')
            ->limit(self::PAYMENTS_LIMIT)
            ->get();

        return self::present($payments, $user);
    }

    /**
     * The day's totals, worked out in SQL so they count every payment: overall, to confirm,
     * confirmed, and per method (cash, ABA, …) split by currency, riel with its dollar value.
     *
     * @return array<string, mixed>
     */
    public static function totals(CarbonImmutable $day): array
    {
        $rows = self::paymentsQuery($day)
            ->toBase()
            ->selectRaw("method, coalesce(currency, 'USD') as currency")
            ->selectRaw('count(*) as payments, coalesce(sum(amount_cents), 0) as cents, coalesce(sum(amount_khr), 0) as khr')
            ->selectRaw('count(*) filter (where confirmed_at is null) as to_confirm')
            ->selectRaw('coalesce(sum(amount_cents) filter (where confirmed_at is null), 0) as to_confirm_cents')
            // Old rows may have no currency: they are dollars, grouped with the rest.
            ->groupByRaw("method, coalesce(currency, 'USD')")
            ->get();

        $methods = [];
        foreach (self::METHOD_ORDER as $method) {
            $group = $rows->filter(fn ($row) => $row->method === $method);
            if ($group->isEmpty()) {
                continue;
            }
            $usd = $group->firstWhere('currency', 'USD');
            $khr = $group->firstWhere('currency', 'KHR');
            $methods[] = [
                'method' => $method,
                'count' => (int) $group->sum('payments'),
                'total_cents' => (int) $group->sum('cents'),
                'usd_count' => (int) ($usd->payments ?? 0),
                'usd_cents' => (int) ($usd->cents ?? 0),
                'khr_count' => (int) ($khr->payments ?? 0),
                'khr_amount' => (int) ($khr->khr ?? 0),
                'khr_cents' => (int) ($khr->cents ?? 0),
                'to_confirm_count' => (int) $group->sum('to_confirm'),
                'to_confirm_cents' => (int) $group->sum('to_confirm_cents'),
            ];
        }

        $count = (int) $rows->sum('payments');
        $cents = (int) $rows->sum('cents');
        $toConfirm = (int) $rows->sum('to_confirm');
        $toConfirmCents = (int) $rows->sum('to_confirm_cents');

        return [
            'payment_count' => $count,
            'recorded_cents' => $cents,
            'khr_amount' => (int) $rows->where('currency', 'KHR')->sum('khr'),
            'khr_cents' => (int) $rows->where('currency', 'KHR')->sum('cents'),
            'to_confirm_count' => $toConfirm,
            'to_confirm_cents' => $toConfirmCents,
            'confirmed_count' => $count - $toConfirm,
            'confirmed_cents' => $cents - $toConfirmCents,
            'by_method' => $methods,
        ];
    }

    /**
     * Unconfirmed payments outside the given day (or all of them): the owner's safety net, so a
     * day that was never checked doesn't drop out of sight.
     *
     * @return array{count: int, total_cents: int, oldest_recorded_at: ?string}
     */
    public static function toConfirmSummary(?CarbonImmutable $except = null): array
    {
        $query = self::toConfirmQuery();
        if ($except) {
            [$from, $to] = self::bounds($except);
            $query->where(fn (Builder $q) => $q->where('agreement_payments.created_at', '<', $from)->orWhere('agreement_payments.created_at', '>=', $to));
        }

        $row = $query->toBase()
            ->selectRaw('count(*) as payments, coalesce(sum(amount_cents), 0) as cents, min(agreement_payments.created_at) as oldest')
            ->first();

        return [
            'count' => (int) $row->payments,
            'total_cents' => (int) $row->cents,
            'oldest_recorded_at' => $row->oldest ? CarbonImmutable::parse($row->oldest)->toIso8601String() : null,
        ];
    }

    /**
     * One page of the day's timeline: every agreement activity entry, newest first. The cursor is
     * the id of the last entry already shown.
     *
     * @return array{data: list<DayEventResource>, next_cursor: ?int}
     */
    public static function events(CarbonImmutable $day, ?int $before = null): array
    {
        [$from, $to] = self::bounds($day);
        $entries = Activity::query()
            ->where('log_name', 'agreements')
            ->where('created_at', '>=', $from)
            ->where('created_at', '<', $to)
            ->when($before, fn (Builder $q) => $q->where('id', '<', $before))
            ->with('causer')
            ->orderByDesc('id')
            ->limit(self::EVENTS_PER_PAGE + 1)
            ->get();

        $more = $entries->count() > self::EVENTS_PER_PAGE;
        $entries = $entries->take(self::EVENTS_PER_PAGE);

        // Agreements in Trash too: their entries stay part of the day.
        $agreements = Agreement::withTrashed()
            ->whereIn('id', $entries->where('subject_type', (new Agreement)->getMorphClass())->pluck('subject_id')->unique()->values())
            ->get(['id', 'number', 'title', 'model', 'buyer_name', 'deleted_at'])
            ->keyBy('id');

        return [
            'data' => $entries->map(fn (Activity $entry) => new DayEventResource($entry, $agreements->get($entry->subject_id)))->values()->all(),
            'next_cursor' => $more ? $entries->last()->id : null,
        ];
    }
}
