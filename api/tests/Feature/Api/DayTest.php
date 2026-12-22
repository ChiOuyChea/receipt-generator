<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\Receipt;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

// Phase 8b: the Today screen's data and the to-confirm queue (plan-phase8-today.md §4.1, §6).

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-11 15:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create(['name' => 'Dara']);
    $this->owner = User::factory()->owner()->create(['name' => 'Chi']);
    $this->agreement = dayAgreement(['number' => 'AGR-0012', 'buyer_name' => 'Sok Dara', 'model' => 'iPhone 16 Pro']);
});

afterEach(fn () => Carbon::setTestNow());

function dayAgreement(array $attributes = []): Agreement
{
    return Agreement::factory()->create([
        'status' => AgreementStatus::Active, 'approved_on' => '2026-11-01', 'total_price_cents' => 100000, ...$attributes,
    ]);
}

/**
 * A payment recorded at a given Phnom Penh time (default: now), written directly so the time can
 * be set to the microsecond.
 */
function dayPayment(Agreement $agreement, int $cents, array $attributes = [], ?string $recordedAt = null, ?User $by = null): AgreementPayment
{
    $payment = new AgreementPayment(['amount_cents' => $cents, 'paid_on' => '2026-12-11', 'currency' => 'USD', ...$attributes]);
    $payment->id = (string) Str::uuid();
    $payment->agreement_id = $agreement->id;
    $payment->created_by = ($by ?? test()->staff)->id;
    $payment->confirmed_at = $attributes['confirmed_at'] ?? null;
    $payment->confirmed_by = $attributes['confirmed_by'] ?? null;
    $payment->save();

    if ($recordedAt) {
        DB::table('agreement_payments')->where('id', $payment->id)->update(['created_at' => $recordedAt, 'updated_at' => $recordedAt]);
    }

    return $payment->fresh();
}

function dayGet(array $query = [], ?User $as = null)
{
    return test()->actingAs($as ?? test()->owner)->getJson('/api/v1/day'.($query ? '?'.http_build_query($query) : ''));
}

describe('the day', function () {
    it('is today unless a date is given, as the server counts days', function () {
        dayGet()->assertOk()
            ->assertJsonPath('data.date', '2026-12-11')
            ->assertJsonPath('data.today', '2026-12-11')
            ->assertJsonPath('data.is_today', true);

        dayGet(['date' => '2026-12-10'])->assertOk()
            ->assertJsonPath('data.date', '2026-12-10')
            ->assertJsonPath('data.today', '2026-12-11')
            ->assertJsonPath('data.is_today', false)
            ->assertJsonPath('data.follow_up', null);
    });

    it('turns over at midnight in Phnom Penh, not UTC', function () {
        Carbon::setTestNow(Carbon::parse('2026-12-12 00:30', 'Asia/Phnom_Penh'));

        dayGet()->assertJsonPath('data.date', '2026-12-12');
    });

    it('refuses future and malformed dates', function (string $date) {
        dayGet(['date' => $date])->assertUnprocessable()->assertJsonValidationErrors(['date']);
    })->with(['tomorrow' => '2026-12-12', 'format' => '11-12-2026', 'nonsense' => 'today', 'ancient' => '1999-12-31']);

    it('is for signed-in owner and staff; only the owner hears about other days to confirm', function () {
        dayGet(as: $this->staff)->assertOk()->assertJsonMissingPath('data.other_days_to_confirm');
        dayGet()->assertOk()->assertJsonPath('data.other_days_to_confirm.count', 0);

        auth()->guard('web')->logout();
        $this->getJson('/api/v1/day')->assertUnauthorized();
    });
});

describe('payments of the day', function () {
    it('lists payments by the day they were recorded, to the microsecond, newest first', function () {
        $lastNight = dayPayment($this->agreement, 1000, [], '2026-12-10 23:59:59.999999');
        $midnight = dayPayment($this->agreement, 2000, [], '2026-12-11 00:00:00.000000');
        $afternoon = dayPayment($this->agreement, 3000, [], '2026-12-11 14:05:00.000000');

        expect(dayGet()->json('data.payments.*.id'))->toBe([$afternoon->id, $midnight->id])
            ->and(dayGet(['date' => '2026-12-10'])->json('data.payments.*.id'))->toBe([$lastNight->id]);
    });

    it('puts a back-dated payment on the day it was recorded, and says so', function () {
        $payment = dayPayment($this->agreement, 5000, ['paid_on' => '2026-12-09']);

        dayGet()->assertJsonPath('data.payments.0.id', $payment->id)
            ->assertJsonPath('data.payments.0.paid_on', '2026-12-09')
            ->assertJsonPath('data.payments.0.recorded_on', '2026-12-11')
            ->assertJsonPath('data.payments.0.back_dated', true);
        expect(dayGet(['date' => '2026-12-09'])->json('data.payments'))->toBe([]);
    });

    it('gives each payment its agreement, its ledger place and what this user may do', function () {
        dayPayment($this->agreement, 10000, ['paid_on' => '2026-12-01'], '2026-12-01 09:00:00');
        $payment = dayPayment($this->agreement, 5000, ['method' => 'aba']);

        $row = dayGet()->assertJsonCount(1, 'data.payments')->json('data.payments.0');
        expect($row['id'])->toBe($payment->id)
            ->and($row['number'])->toBe(2)
            ->and($row['remaining_after_cents'])->toBe(85000)
            ->and($row['back_dated'])->toBeFalse()
            ->and($row['created_by']['name'])->toBe('Dara')
            ->and($row['version'])->toBe($payment->version())
            ->and($row['agreement'])->toBe([
                'id' => $this->agreement->id, 'number' => 'AGR-0012', 'status' => 'active', 'title' => $this->agreement->title,
                'model' => 'iPhone 16 Pro', 'buyer_name' => 'Sok Dara', 'buyer_phone' => $this->agreement->buyer_phone, 'total_price_cents' => 100000,
            ])
            ->and($row['can']['confirm'])->toBeTrue();

        expect(dayGet(as: $this->staff)->json('data.payments.0.can.confirm'))->toBeFalse();
    });

    it('leaves out deleted payments and agreements in Trash', function () {
        dayPayment($this->agreement, 1000)->delete();
        $trashed = dayAgreement();
        dayPayment($trashed, 2000);
        $trashed->delete();
        $kept = dayPayment($this->agreement, 3000);

        dayGet()->assertJsonPath('data.payments.*.id', [$kept->id])
            ->assertJsonPath('data.totals.payment_count', 1)
            ->assertJsonPath('data.totals.recorded_cents', 3000);
    });

    it('adds up the day per method and currency, with what is still to confirm', function () {
        $other = dayAgreement();
        dayPayment($this->agreement, 10000, ['method' => 'cash']);
        dayPayment($other, 2500, ['method' => 'cash', 'confirmed_at' => now(), 'confirmed_by' => $this->owner->id]);
        dayPayment($this->agreement, 31000, ['method' => 'aba']);
        dayPayment($other, 3000, ['method' => 'aba', 'currency' => 'KHR', 'amount_khr' => 123000, 'khr_rate' => 4100]);
        dayPayment($this->agreement, 500);
        dayPayment($this->agreement, 999, [], '2026-12-10 10:00:00');

        $totals = dayGet()->json('data.totals');

        expect($totals)->toMatchArray([
            'payment_count' => 5,
            'recorded_cents' => 47000,
            'khr_amount' => 123000,
            'khr_cents' => 3000,
            'to_confirm_count' => 4,
            'to_confirm_cents' => 44500,
            'confirmed_count' => 1,
            'confirmed_cents' => 2500,
            'receipt_count' => 0,
            'receipts_total_cents' => 0,
        ])->and($totals['by_method'])->toBe([
            ['method' => 'cash', 'count' => 2, 'total_cents' => 12500, 'usd_count' => 2, 'usd_cents' => 12500, 'khr_count' => 0, 'khr_amount' => 0, 'khr_cents' => 0, 'to_confirm_count' => 1, 'to_confirm_cents' => 10000],
            ['method' => 'aba', 'count' => 2, 'total_cents' => 34000, 'usd_count' => 1, 'usd_cents' => 31000, 'khr_count' => 1, 'khr_amount' => 123000, 'khr_cents' => 3000, 'to_confirm_count' => 2, 'to_confirm_cents' => 34000],
            ['method' => null, 'count' => 1, 'total_cents' => 500, 'usd_count' => 1, 'usd_cents' => 500, 'khr_count' => 0, 'khr_amount' => 0, 'khr_cents' => 0, 'to_confirm_count' => 1, 'to_confirm_cents' => 500],
        ]);
    });

    it('counts payments on other days still to confirm, for the owner\'s banner', function () {
        dayPayment($this->agreement, 1000, [], '2026-12-08 09:00:00');
        dayPayment($this->agreement, 2000, [], '2026-12-10 18:00:00');
        dayPayment($this->agreement, 4000, ['confirmed_at' => now(), 'confirmed_by' => $this->owner->id], '2026-12-09 09:00:00');
        dayPayment($this->agreement, 8000);

        dayGet()->assertJsonPath('data.other_days_to_confirm', ['count' => 2, 'total_cents' => 3000, 'oldest_recorded_at' => '2026-12-08T09:00:00+07:00']);
        dayGet(['date' => '2026-12-10'])->assertJsonPath('data.other_days_to_confirm.count', 2)
            ->assertJsonPath('data.other_days_to_confirm.total_cents', 9000);
    });

    it('runs the same number of queries for 3 payments as for 30', function () {
        $count = function () {
            DB::flushQueryLog();
            DB::enableQueryLog();
            dayGet()->assertOk();
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };

        foreach (range(1, 3) as $i) {
            dayPayment(dayAgreement(), 1000, ['method' => 'cash']);
        }
        $few = $count();

        foreach (range(1, 27) as $i) {
            dayPayment(dayAgreement(), 1000, ['method' => 'aba']);
        }

        expect($count())->toBe($few);
    });
});

describe('receipts of the day', function () {
    it('lists receipts by the date printed on them, newest first, with the totals', function () {
        $morning = Receipt::factory()->create(['issued_on' => '2026-12-11', 'final_total_cents' => 1200, 'created_by' => $this->staff->id]);
        Carbon::setTestNow(Carbon::parse('2026-12-11 16:00', 'Asia/Phnom_Penh'));
        $later = Receipt::factory()->create(['issued_on' => '2026-12-11', 'final_total_cents' => 5000]);
        // Made offline yesterday, synced today: it belongs to yesterday.
        Receipt::factory()->create(['issued_on' => '2026-12-10', 'origin' => 'offline']);
        Receipt::factory()->create(['issued_on' => '2026-12-11'])->delete();

        dayGet()->assertJsonPath('data.receipts.*.id', [$later->id, $morning->id])
            ->assertJsonPath('data.receipts.1.created_by.name', 'Dara')
            ->assertJsonPath('data.receipts.1.items.0.name', 'Phone case')
            ->assertJsonPath('data.totals.receipt_count', 2)
            ->assertJsonPath('data.totals.receipts_total_cents', 6200);
    });
});

describe('follow up', function () {
    it('lists late agreements (most late first), then due soon (soonest first), with counts of the rest', function () {
        $schedule = ['payment_every' => 7, 'payment_unit' => 'day'];
        $late = dayAgreement(['number' => 'AGR-0001', 'approved_on' => '2026-11-20', ...$schedule]);      // due 27 Nov
        $veryLate = dayAgreement(['number' => 'AGR-0002', 'approved_on' => '2026-11-01', ...$schedule]);  // due 8 Nov
        $dueTomorrow = dayAgreement(['number' => 'AGR-0003', 'approved_on' => '2026-12-05', ...$schedule]); // due 12 Dec
        $dueToday = dayAgreement(['number' => 'AGR-0004', 'approved_on' => '2026-12-04', ...$schedule]);    // due 11 Dec
        dayAgreement(['number' => 'AGR-0005', 'approved_on' => '2026-12-10', ...$schedule]);              // due 17 Dec: not yet
        // Clause 4: no payment for 3 months → reminder due; not about the schedule.
        dayAgreement(['number' => 'AGR-0006', 'approved_on' => '2026-08-01']);

        $followUp = dayGet()->json('data.follow_up');

        expect(collect($followUp['late'])->pluck('number')->all())->toBe(['AGR-0002', 'AGR-0001'])
            ->and($followUp['late_count'])->toBe(2)
            ->and(collect($followUp['due_soon'])->pluck('number')->all())->toBe(['AGR-0004', 'AGR-0003'])
            ->and($followUp['due_soon_count'])->toBe(2)
            ->and($followUp['late'][0]['next_payment_on'])->toBe('2026-11-08')
            ->and($followUp['late'][0])->toHaveKeys(['remaining_cents', 'last_payment_on', 'payment_every', 'can'])
            ->and($followUp['other_attention']['reminder_due'])->toBeGreaterThanOrEqual(1)
            ->and($followUp['other_attention']['total'])->toBe($followUp['other_attention']['reminder_due']);
    });

    it('counts an agreement with several other flags once', function () {
        dayAgreement(['approved_on' => '2026-08-01', 'reminder_sent_on' => '2026-11-20']); // reminder sent, 7 days passed

        $others = dayGet()->json('data.follow_up.other_attention');
        expect($others['termination_eligible'])->toBe(1)->and($others['total'])->toBe(
            Agreement::query()->needsAttention('any')->count() - Agreement::query()->needsAttention('payment_late')->count() - Agreement::query()->needsAttention('payment_due_soon')->count(),
        );
    });
});

describe('timeline', function () {
    it('shows every agreement event of the day, newest first, with its agreement', function () {
        $other = dayAgreement(['number' => 'AGR-0020', 'buyer_name' => 'Lim Vanna']);
        Carbon::setTestNow(Carbon::parse('2026-12-10 22:00', 'Asia/Phnom_Penh'));
        activity('agreements')->performedOn($this->agreement)->event('approved')->log('approved');
        Carbon::setTestNow(Carbon::parse('2026-12-11 09:00', 'Asia/Phnom_Penh'));
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => 50, 'paid_on' => '2026-12-11'])->assertCreated();
        Carbon::setTestNow(Carbon::parse('2026-12-11 10:00', 'Asia/Phnom_Penh'));
        activity('agreements')->performedOn($other)->causedBy($this->owner)->event('reminder_sent')->withProperties(['sent_on' => '2026-12-11'])->log('reminder_sent');
        activity('default')->log('not an agreement event');

        $events = dayGet()->json('data.events');

        expect(collect($events)->pluck('event')->all())->toBe(['reminder_sent', 'payment_recorded'])
            ->and($events[0]['agreement'])->toBe(['id' => $other->id, 'number' => 'AGR-0020', 'title' => $other->title, 'model' => $other->model, 'buyer_name' => 'Lim Vanna', 'deleted' => false])
            ->and($events[0]['causer']['name'])->toBe('Chi')
            ->and($events[0]['properties']['sent_on'])->toBe('2026-12-11')
            ->and($events[1]['causer']['name'])->toBe('Dara')
            ->and(dayGet()->json('data.events_next_cursor'))->toBeNull();
    });

    it('keeps entries of agreements now in Trash, marked deleted', function () {
        activity('agreements')->performedOn($this->agreement)->event('created')->log('created');
        $this->agreement->delete();
        activity('agreements')->performedOn($this->agreement)->event('deleted')->log('deleted');

        dayGet()->assertJsonPath('data.events.0.event', 'deleted')
            ->assertJsonPath('data.events.0.agreement.number', 'AGR-0012')
            ->assertJsonPath('data.events.0.agreement.deleted', true);
    });

    it('pages a busy day 100 at a time', function () {
        foreach (range(1, 130) as $i) {
            activity('agreements')->performedOn($this->agreement)->event('updated')->withProperties(['i' => $i])->log('updated');
        }

        $first = dayGet()->json('data');
        expect($first['events'])->toHaveCount(100)
            ->and($first['events'][0]['properties']['i'])->toBe(130)
            ->and($first['events_next_cursor'])->toBe($first['events'][99]['id']);

        $next = $this->getJson('/api/v1/day/events?cursor='.$first['events_next_cursor'])->assertOk()->json();
        expect($next['data'])->toHaveCount(30)
            ->and($next['data'][0]['properties']['i'])->toBe(30)
            ->and($next['data'][29]['properties']['i'])->toBe(1)
            ->and($next['meta']['next_cursor'])->toBeNull();

        expect($this->getJson('/api/v1/day/events?date=2026-12-10')->json('data'))->toBe([]);
    });

    it('carries the batch of a "Confirm all", so it can show as one line', function () {
        $a = dayPayment($this->agreement, 1000);
        $b = dayPayment(dayAgreement(), 2000);
        $this->actingAs($this->owner)->postJson('/api/v1/payments/confirm', ['items' => [
            ['id' => $a->id, 'version' => $a->version()], ['id' => $b->id, 'version' => $b->version()],
        ]])->assertOk();

        $events = dayGet()->json('data.events');
        expect($events)->toHaveCount(2)
            ->and($events[0]['batch_uuid'])->not->toBeNull()
            ->and($events[1]['batch_uuid'])->toBe($events[0]['batch_uuid']);
    });
});

describe('to-confirm queue', function () {
    it('lists every unconfirmed payment from any day, oldest recorded first, for the owner', function () {
        $newest = dayPayment($this->agreement, 3000);
        $oldest = dayPayment($this->agreement, 1000, ['paid_on' => '2026-12-01'], '2026-12-01 09:00:00');
        $middle = dayPayment(dayAgreement(), 2000, [], '2026-12-05 09:00:00');
        dayPayment($this->agreement, 4000, ['confirmed_at' => now(), 'confirmed_by' => $this->owner->id], '2026-12-02 09:00:00');
        dayPayment($this->agreement, 5000, [], '2026-12-03 09:00:00')->delete();
        $trashed = dayAgreement();
        dayPayment($trashed, 6000, [], '2026-12-04 09:00:00');
        $trashed->delete();

        $response = $this->actingAs($this->owner)->getJson('/api/v1/payments/to-confirm')->assertOk();
        expect($response->json('data.*.id'))->toBe([$oldest->id, $middle->id, $newest->id])
            ->and($response->json('data.0.agreement.number'))->toBe('AGR-0012')
            ->and($response->json('data.0.recorded_on'))->toBe('2026-12-01')
            ->and($response->json('data.0.can.confirm'))->toBeTrue()
            ->and($response->json('meta.next_cursor'))->toBeNull();

        $this->getJson('/api/v1/payments/to-confirm/summary')->assertOk()
            ->assertJsonPath('data', ['count' => 3, 'total_cents' => 6000, 'oldest_recorded_at' => '2026-12-01T09:00:00+07:00']);
    });

    it('pages without losing payments recorded in the same second', function () {
        $ids = collect(range(1, 5))->map(fn ($i) => dayPayment($this->agreement, 100 * $i, [], '2026-12-10 09:00:00.'.str_pad((string) $i, 6, '0', STR_PAD_LEFT))->id);
        // Same microsecond: the id breaks the tie.
        $tied = collect(range(1, 3))->map(fn () => dayPayment($this->agreement, 50, [], '2026-12-10 10:00:00.000000')->id)->sort()->values();

        $seen = [];
        $cursor = null;
        $pages = 0;
        do {
            expect(++$pages)->toBeLessThan(10);
            $page = $this->actingAs($this->owner)->getJson('/api/v1/payments/to-confirm?per_page=2'.($cursor ? '&cursor='.$cursor : ''))->assertOk()->json();
            array_push($seen, ...array_column($page['data'], 'id'));
            $cursor = $page['meta']['next_cursor'];
        } while ($cursor);

        expect($seen)->toBe([...$ids->all(), ...$tied->all()]);
    });

    it('rejects a cursor it did not make', function () {
        $this->actingAs($this->owner)->getJson('/api/v1/payments/to-confirm?cursor=bm90LWpzb24')
            ->assertUnprocessable()->assertJsonValidationErrors(['cursor']);
    });

    it('is owner only', function (string $path) {
        $this->actingAs($this->staff)->getJson("/api/v1/{$path}")->assertForbidden();
    })->with(['payments/to-confirm', 'payments/to-confirm/summary']);
});
