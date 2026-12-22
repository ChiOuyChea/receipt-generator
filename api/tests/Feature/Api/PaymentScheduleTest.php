<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use App\Support\AgreementLifecycle;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Activitylog\Models\Activity;

// Phase 7c: the payment schedule (team only) and the next payment date worked out from it.

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-11 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
});

afterEach(fn () => Carbon::setTestNow());

/** An active agreement approved on `$approvedOn`, with this schedule (or none). */
function scheduled(?int $every, ?string $unit, string $approvedOn = '2026-12-01', array $attributes = []): Agreement
{
    return Agreement::factory()->create([
        'status' => AgreementStatus::Active,
        'approved_on' => $approvedOn,
        'total_price_cents' => 100000,
        'payment_every' => $every,
        'payment_unit' => $unit,
        ...$attributes,
    ]);
}

function paidOn(Agreement $agreement, string $date, int $cents = 1000): AgreementPayment
{
    $payment = new AgreementPayment(['amount_cents' => $cents, 'paid_on' => $date]);
    $payment->id = (string) Str::uuid();
    $payment->agreement_id = $agreement->id;
    $payment->save();

    return $payment;
}

/** [next_payment_on, next_payment_days] as the API reports them today. */
function nextPayment(Agreement $agreement): array
{
    $lifecycle = AgreementLifecycle::for($agreement->fresh());

    return [$lifecycle['next_payment_on'], $lifecycle['next_payment_days']];
}

function idsOf(array $rows): array
{
    return collect($rows)->pluck('id')->sort()->values()->all();
}

describe('next payment date', function () {
    it('counts from the approval, or the last payment once there is one', function () {
        $daily = scheduled(1, 'day', '2026-12-01');
        expect(nextPayment($daily))->toBe(['2026-12-02', -9]);
        paidOn($daily, '2026-12-10');
        expect(nextPayment($daily))->toBe(['2026-12-11', 0]);

        expect(nextPayment(scheduled(2, 'week', '2026-12-01')))->toBe(['2026-12-15', 4]);

        // A deleted payment no longer counts.
        $monthly = scheduled(1, 'month', '2026-10-05');
        $payment = paidOn($monthly, '2026-11-20');
        expect(nextPayment($monthly))->toBe(['2026-12-20', 9]);
        $payment->delete();
        expect(nextPayment($monthly))->toBe(['2026-11-05', -36]);
    });

    it('adds calendar months, ending on the last day of a shorter month', function () {
        expect(nextPayment(scheduled(1, 'month', '2027-01-31')))->toBe(['2027-02-28', 79])
            ->and(nextPayment(scheduled(1, 'month', '2028-01-31'))[0])->toBe('2028-02-29')
            ->and(nextPayment(scheduled(3, 'month', '2026-11-30'))[0])->toBe('2027-02-28')
            ->and(nextPayment(scheduled(12, 'month', '2026-02-28'))[0])->toBe('2027-02-28');
    });

    it('is only worked out for active agreements with a schedule', function () {
        expect(nextPayment(scheduled(null, null)))->toBe([null, null])
            ->and(nextPayment(Agreement::factory()->create(['payment_every' => 7, 'payment_unit' => 'day'])))->toBe([null, null])
            ->and(nextPayment(Agreement::factory()->status(AgreementStatus::Paid)->create([
                'approved_on' => '2026-10-01', 'paid_in_full_on' => '2026-12-10', 'payment_every' => 7, 'payment_unit' => 'day',
            ])))->toBe([null, null])
            ->and(nextPayment(Agreement::factory()->status(AgreementStatus::Terminated)->create([
                'approved_on' => '2026-10-01', 'closed_on' => '2026-12-01', 'payment_every' => 7, 'payment_unit' => 'day',
            ])))->toBe([null, null]);
    });
});

describe('late and due-soon flags', function () {
    it('flags payments late from the day after the next date, and due soon from 2 days before', function () {
        $late = scheduled(7, 'day', '2026-12-01');          // 8 Dec: 3 days late
        $today = scheduled(10, 'day', '2026-12-01');        // 11 Dec: due today
        $tomorrow = scheduled(1, 'month', '2026-11-12');    // 12 Dec
        $inTwo = scheduled(1, 'week', '2026-12-06');        // 13 Dec
        $inThree = scheduled(1, 'week', '2026-12-07');      // 14 Dec: not yet
        $paidEarly = scheduled(7, 'day', '2026-11-20');     // 27 Nov, but paid on 10 Dec: 17 Dec
        paidOn($paidEarly, '2026-12-10');
        // Clause 4 is unchanged, and an agreement without a schedule never gets these flags.
        $unscheduled = scheduled(null, null, '2026-08-01');

        $flags = fn (Agreement $a) => AgreementLifecycle::for($a->fresh())['attention'];
        expect($flags($late))->toBe(['payment_late'])
            ->and($flags($today))->toBe(['payment_due_soon'])
            ->and($flags($tomorrow))->toBe(['payment_due_soon'])
            ->and($flags($inTwo))->toBe(['payment_due_soon'])
            ->and($flags($inThree))->toBe([])
            ->and($flags($paidEarly))->toBe([])
            ->and($flags($unscheduled))->toBe(['reminder_due']);

        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$late->id}")
            ->assertJsonPath('data.payment_every', 7)
            ->assertJsonPath('data.payment_unit', 'day')
            ->assertJsonPath('data.next_payment_on', '2026-12-08')
            ->assertJsonPath('data.next_payment_days', -3)
            ->assertJsonPath('data.attention', ['payment_late']);
    });

    it('finds the same agreements in SQL as the rules for one agreement, day by day', function () {
        $agreements = collect([
            scheduled(7, 'day', '2026-12-01'),
            scheduled(1, 'day', '2026-12-10'),
            scheduled(2, 'week', '2026-11-27'),
            scheduled(1, 'month', '2026-10-31'),
            scheduled(3, 'month', '2026-08-31'),
            scheduled(1, 'month', '2026-11-12'),
            scheduled(null, null, '2026-09-01'),
            Agreement::factory()->create(['payment_every' => 1, 'payment_unit' => 'day']),
            Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-10-01', 'paid_in_full_on' => '2026-12-09', 'delivery_days' => 7, 'payment_every' => 1, 'payment_unit' => 'day']),
        ]);
        paidOn($agreements[0], '2026-12-09');
        paidOn($agreements[3], '2026-11-30');
        paidOn($agreements[4], '2026-12-02')->delete();

        foreach (['2026-11-30', '2026-12-08', '2026-12-11', '2026-12-13', '2026-12-14', '2026-12-16', '2026-12-31', '2027-01-01', '2027-03-01'] as $day) {
            foreach (['payment_late', 'payment_due_soon', 'any'] as $flag) {
                $sql = Agreement::query()->tap(fn ($q) => AgreementLifecycle::scope($q, $flag, Carbon::parse($day)))->pluck('id')->sort()->values()->all();
                $php = $agreements->filter(function (Agreement $a) use ($flag, $day) {
                    $attention = AgreementLifecycle::for($a->fresh(), Carbon::parse($day))['attention'];

                    return $flag === 'any' ? $attention !== [] : in_array($flag, $attention, true);
                })->pluck('id')->sort()->values()->all();

                expect($sql)->toBe($php, "{$flag} on {$day}");
            }
        }
    });

    it('filters the list, counts the flags and sorts by next payment, most late first', function () {
        $late3 = scheduled(7, 'day', '2026-12-01');                    // 8 Dec
        $late10 = scheduled(1, 'day', '2026-11-30');                   // 1 Dec
        $soon = scheduled(1, 'week', '2026-12-06');                    // 13 Dec
        $later = scheduled(1, 'month', '2026-12-01');                  // 1 Jan
        $quietLonger = scheduled(null, null, '2026-10-01');            // no schedule, inactive since 1 Oct
        $quietShorter = scheduled(null, null, '2026-12-05');           // no schedule, inactive since 5 Dec
        $draft = Agreement::factory()->create(['payment_every' => 1, 'payment_unit' => 'day']);

        $this->actingAs($this->staff);
        expect(idsOf($this->getJson('/api/v1/agreements?attention=payment_late')->json('data')))->toBe(idsOf([$late3, $late10]))
            ->and(idsOf($this->getJson('/api/v1/agreements?attention=payment_due_soon')->json('data')))->toBe(idsOf([$soon]));

        $this->getJson('/api/v1/agreements/summary')
            ->assertJsonPath('data.attention.payment_late', 2)
            ->assertJsonPath('data.attention.payment_due_soon', 1)
            ->assertJsonPath('data.attention.total', 3);

        $order = [$late10->id, $late3->id, $soon->id, $later->id, $quietLonger->id, $quietShorter->id, $draft->id];
        expect($this->getJson('/api/v1/agreements?sort=next_payment')->json('data.*.id'))->toBe($order);

        $page1 = $this->getJson('/api/v1/agreements?sort=next_payment&per_page=4')->assertJsonPath('meta.next_cursor', 'p2');
        $page2 = $this->getJson('/api/v1/agreements?sort=next_payment&per_page=4&cursor=p2')->assertJsonPath('meta.next_cursor', null);
        expect([...$page1->json('data.*.id'), ...$page2->json('data.*.id')])->toBe($order);

        $this->getJson('/api/v1/agreements?sort=soonest')->assertUnprocessable();
    });
});

describe('setting the schedule', function () {
    it('takes both fields or neither, each count within its unit', function () {
        $draft = Agreement::factory()->create();
        $put = fn (array $body) => $this->putJson("/api/v1/agreements/{$draft->id}", ['lock_version' => $draft->fresh()->lock_version, ...$body]);
        $this->actingAs($this->staff);

        $put(['payment_every' => 7])->assertUnprocessable()->assertJsonValidationErrors('payment_unit');
        $put(['payment_unit' => 'day'])->assertUnprocessable()->assertJsonValidationErrors('payment_every');
        $put(['payment_every' => 7, 'payment_unit' => null])->assertJsonValidationErrors('payment_unit');
        $put(['payment_every' => 0, 'payment_unit' => 'day'])->assertJsonValidationErrors('payment_every');
        $put(['payment_every' => 366, 'payment_unit' => 'day'])->assertJsonValidationErrors('payment_every');
        $put(['payment_every' => 53, 'payment_unit' => 'week'])->assertJsonValidationErrors('payment_every');
        $put(['payment_every' => 13, 'payment_unit' => 'month'])->assertJsonValidationErrors('payment_every');
        $put(['payment_every' => 1, 'payment_unit' => 'year'])->assertJsonValidationErrors('payment_unit');

        $put(['payment_every' => 2, 'payment_unit' => 'week'])->assertOk()
            ->assertJsonPath('data.payment_every', 2)
            ->assertJsonPath('data.payment_unit', 'week')
            // A draft has no date yet: it starts at approval.
            ->assertJsonPath('data.next_payment_on', null);

        // App tabs opened before this update send no schedule: it's kept.
        $put(['internal_note' => 'Call before 5pm'])->assertOk()->assertJsonPath('data.payment_every', 2)->assertJsonPath('data.payment_unit', 'week');

        $put(['payment_every' => null, 'payment_unit' => null])->assertOk()->assertJsonPath('data.payment_every', null)->assertJsonPath('data.payment_unit', null);
    });

    it('can be changed after approval, as a logged correction', function () {
        $active = scheduled(null, null, '2026-12-01');
        $this->actingAs($this->staff);

        $this->putJson("/api/v1/agreements/{$active->id}", ['lock_version' => $active->fresh()->lock_version, 'payment_every' => 1, 'payment_unit' => 'month'])
            ->assertOk()
            ->assertJsonPath('data.next_payment_on', '2027-01-01')
            ->assertJsonPath('data.next_payment_days', 21);

        $this->putJson("/api/v1/agreements/{$active->id}", ['lock_version' => $active->fresh()->lock_version, 'payment_every' => 7, 'payment_unit' => 'day'])
            ->assertOk()
            ->assertJsonPath('data.next_payment_on', '2026-12-08')
            ->assertJsonPath('data.attention', ['payment_late']);

        $log = Activity::query()->where('subject_id', $active->id)->where('event', 'corrected')->orderBy('id')->get();
        expect($log)->toHaveCount(2)
            ->and($log[0]->properties['changes'])->toBe(['payment_schedule' => ['old' => null, 'new' => ['every' => 1, 'unit' => 'month']]])
            ->and($log[1]->properties['changes'])->toBe(['payment_schedule' => ['old' => ['every' => 1, 'unit' => 'month'], 'new' => ['every' => 7, 'unit' => 'day']]]);
    });

    it('is never half set or out of range, even written straight to the database', function () {
        $agreement = scheduled(7, 'day');
        $write = fn (array $values) => fn () => DB::transaction(fn () => DB::table('agreements')->where('id', $agreement->id)->update($values));

        expect($write(['payment_unit' => null]))->toThrow(QueryException::class)
            ->and($write(['payment_every' => null]))->toThrow(QueryException::class)
            ->and($write(['payment_every' => 13, 'payment_unit' => 'month']))->toThrow(QueryException::class)
            ->and($write(['payment_unit' => 'year']))->toThrow(QueryException::class);
        expect($agreement->fresh()->only(['payment_every', 'payment_unit']))->toBe(['payment_every' => 7, 'payment_unit' => 'day']);
    });

    it('is kept but locked once the agreement is paid or closed', function () {
        $paid = Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-10-01', 'paid_in_full_on' => '2026-12-10', 'payment_every' => 7, 'payment_unit' => 'day']);
        $closed = Agreement::factory()->status(AgreementStatus::Cancelled)->create(['payment_every' => 7, 'payment_unit' => 'day']);
        $this->actingAs($this->staff);

        foreach ([$paid, $closed] as $agreement) {
            $url = "/api/v1/agreements/{$agreement->id}";
            // The editor sends the whole form; the same values are fine.
            $this->putJson($url, ['lock_version' => $agreement->fresh()->lock_version, 'payment_every' => 7, 'payment_unit' => 'day'])->assertOk();
            $this->putJson($url, ['lock_version' => $agreement->fresh()->lock_version, 'payment_every' => 1, 'payment_unit' => 'month'])
                ->assertUnprocessable()
                ->assertJsonValidationErrors(['payment_every', 'payment_unit']);
            expect($agreement->fresh()->only(['payment_every', 'payment_unit']))->toBe(['payment_every' => 7, 'payment_unit' => 'day']);
        }
    });
});

describe('where the schedule comes from and goes', function () {
    it('starts new agreements with the shop default, unless one is given', function () {
        $this->actingAs($this->owner)->putJson('/api/v1/shop', ['default_payment_every' => 1])->assertJsonValidationErrors('default_payment_unit');
        $this->putJson('/api/v1/shop', ['default_payment_every' => 13, 'default_payment_unit' => 'month'])->assertJsonValidationErrors('default_payment_every');
        $this->putJson('/api/v1/shop', ['default_payment_every' => 1, 'default_payment_unit' => 'month'])->assertOk()
            ->assertJsonPath('data.default_payment_every', 1)
            ->assertJsonPath('data.default_payment_unit', 'month');
        // Saving other shop fields leaves the default alone.
        $this->putJson('/api/v1/shop', ['shop_name' => 'ChiOuy Shop'])->assertOk()->assertJsonPath('data.default_payment_unit', 'month');

        $this->actingAs($this->staff);
        $this->postJson('/api/v1/agreements', ['model' => 'Insta360 X3'])->assertSuccessful()
            ->assertJsonPath('data.payment_every', 1)->assertJsonPath('data.payment_unit', 'month');
        $this->postJson('/api/v1/agreements', ['model' => 'Insta360 X4', 'payment_every' => 3, 'payment_unit' => 'day'])->assertSuccessful()
            ->assertJsonPath('data.payment_every', 3)->assertJsonPath('data.payment_unit', 'day');
        $this->postJson('/api/v1/agreements', ['model' => 'GoPro', 'payment_every' => null, 'payment_unit' => null])->assertSuccessful()
            ->assertJsonPath('data.payment_every', null)->assertJsonPath('data.payment_unit', null);

        $this->actingAs($this->owner)->putJson('/api/v1/shop', ['default_payment_every' => null, 'default_payment_unit' => null])->assertOk()
            ->assertJsonPath('data.default_payment_every', null);
    });

    it('is copied by Duplicate and by a model swap, "none" included', function () {
        $this->actingAs($this->owner)->putJson('/api/v1/shop', ['default_payment_every' => 1, 'default_payment_unit' => 'day'])->assertOk();
        $weekly = scheduled(2, 'week', '2026-12-01');
        $none = scheduled(null, null, '2026-12-01');

        $this->actingAs($this->staff);
        $this->postJson("/api/v1/agreements/{$weekly->id}/duplicate")->assertCreated()
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.payment_every', 2)
            ->assertJsonPath('data.payment_unit', 'week');
        $this->postJson("/api/v1/agreements/{$none->id}/duplicate")->assertCreated()
            ->assertJsonPath('data.payment_every', null)
            ->assertJsonPath('data.payment_unit', null);

        // The new agreement is approved today, so its first payment is expected 2 weeks from now.
        $this->postJson("/api/v1/agreements/{$weekly->id}/swap", ['model' => 'Insta360 X4', 'total_price' => 1200, 'consent' => true])->assertOk()
            ->assertJsonPath('data.payment_every', 2)
            ->assertJsonPath('data.payment_unit', 'week')
            ->assertJsonPath('data.next_payment_on', '2026-12-25');
    });

    it('is exported, and never shown on the buyer page', function () {
        $agreement = scheduled(7, 'day', '2026-12-01', ['number' => 'AGR-0077']);

        $csv = $this->actingAs($this->owner)->get('/api/v1/export/agreements.csv')->assertOk()->streamedContent();
        expect(strtok($csv, "\n"))->toEndWith('refund_amount,payment_every,payment_unit,next_payment_on')
            ->and($csv)->toContain(',7,day,2026-12-08');

        $json = json_decode($this->get('/api/v1/export')->streamedContent(), true);
        expect($json['agreements'][0])->toMatchArray(['payment_every' => 7, 'payment_unit' => 'day'])
            ->and($json['shop'])->toHaveKeys(['default_payment_every', 'default_payment_unit']);

        $token = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/share")->assertOk()->json('data.share_token');
        $public = $this->getJson("/api/v1/public/agreements/{$token}")->assertOk();
        expect($public->json('data.agreement'))->not->toHaveKeys(['payment_every', 'payment_unit', 'next_payment_on', 'next_payment_days', 'attention'])
            ->and($public->getContent())->not->toContain('payment_every')->not->toContain('2026-12-08');
    });
});
