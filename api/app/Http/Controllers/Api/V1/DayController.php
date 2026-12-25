<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Http\Resources\AgreementResource;
use App\Http\Resources\ReceiptResource;
use App\Models\Agreement;
use App\Models\Receipt;
use App\Support\AgreementLifecycle;
use App\Support\DayActivity;
use App\Support\Sql;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The Today screen (Phase 8, plan-phase8-today.md §4.1): one day's payments, receipts, timeline
 * and totals in one request, plus, for today only, the agreements to follow up. Owner and staff
 * alike; only the owner gets the count of payments still to confirm on other days.
 */
class DayController extends Controller
{
    /** Agreements listed per follow-up group (late, due soon); the counts cover them all. */
    private const FOLLOW_UP_LIMIT = 50;

    /** Attention flags that aren't about the payment schedule: shown as one "others" link. */
    private const OTHER_FLAGS = ['reminder_due', 'awaiting_reply', 'termination_eligible', 'delivery_due_soon', 'delivery_overdue'];

    public function show(Request $request): JsonResponse
    {
        $day = $this->day($request);
        $today = CarbonImmutable::parse(today()->toDateString());
        $isToday = $day->equalTo($today);
        $events = DayActivity::events($day);

        $receipts = Receipt::query()
            ->with(['items', 'creator', 'statusChanger'])
            ->where('issued_on', $day->toDateString())
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get();

        // A cancelled order stays in the day's list, but isn't counted.
        $counted = $receipts->reject(fn (Receipt $receipt) => $receipt->isCancelled());

        $owner = $request->user()->hasPermission(Permission::ConfirmPayments);

        return response()->json(['data' => [
            'date' => $day->toDateString(),
            'today' => $today->toDateString(),
            'is_today' => $isToday,
            'totals' => [
                ...DayActivity::totals($day),
                'receipt_count' => $counted->count(),
                'receipts_total_cents' => (int) $counted->sum('final_total_cents'),
            ],
            'payments' => DayActivity::payments($day, $request->user()),
            'payments_limit' => DayActivity::PAYMENTS_LIMIT,
            'receipts' => ReceiptResource::collection($receipts),
            'follow_up' => $isToday ? $this->followUp() : null,
            'events' => $events['data'],
            'events_next_cursor' => $events['next_cursor'],
            ...($owner ? ['other_days_to_confirm' => DayActivity::toConfirmSummary(except: $day)] : []),
        ]]);
    }

    /** More of the day's timeline ("Show more"): entries older than the cursor. */
    public function events(Request $request): JsonResponse
    {
        $request->validate(['cursor' => ['nullable', 'integer', 'min:1']]);
        $events = DayActivity::events($this->day($request), $request->integer('cursor') ?: null);

        return response()->json(['data' => $events['data'], 'meta' => ['next_cursor' => $events['next_cursor']]]);
    }

    /**
     * Active agreements whose (team-only) payment schedule says a payment is late, most late
     * first, then due within the next days, soonest first. The other attention flags only come
     * as counts, for a link to the filtered agreements list.
     *
     * @return array<string, mixed>
     */
    private function followUp(): array
    {
        $group = fn (string $flag) => Agreement::query()->needsAttention($flag);
        $list = fn (string $flag) => AgreementResource::collection(
            $group($flag)
                ->with(AgreementController::RELATIONS)
                ->withBalance()
                ->orderByRaw(Sql::nullsLast(AgreementLifecycle::nextPaymentSql()))
                ->orderBy('number')
                ->limit(self::FOLLOW_UP_LIMIT)
                ->get(),
        );

        $others = collect(self::OTHER_FLAGS)->mapWithKeys(fn (string $flag) => [$flag => $group($flag)->count()]);

        return [
            'late' => $list('payment_late'),
            'late_count' => $group('payment_late')->count(),
            'due_soon' => $list('payment_due_soon'),
            'due_soon_count' => $group('payment_due_soon')->count(),
            'other_attention' => [
                // One agreement can carry several flags; this counts it once.
                'total' => Agreement::query()->where(function (Builder $query) {
                    foreach (self::OTHER_FLAGS as $flag) {
                        $query->orWhere(fn (Builder $q) => $q->needsAttention($flag));
                    }
                })->count(),
                ...$others->all(),
            ],
        ];
    }

    private function day(Request $request): CarbonImmutable
    {
        $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:today'],
        ]);

        return CarbonImmutable::parse($request->input('date') ?? today()->toDateString())->startOfDay();
    }
}
