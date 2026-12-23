<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Activitylog\Models\Activity;

// Buyer cancels (plan-for-review C1): the buyer asked to stop, the payments are kept, nothing more
// is owed, and the buyer gets the cancellation letter, whose values are frozen when it's saved.

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-22 14:05', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create(['name' => 'Dara']);
    $this->owner = User::factory()->owner()->create(['name' => 'Chi']);
});

afterEach(fn () => Carbon::setTestNow());

function bcAgreement(array $attributes = []): Agreement
{
    return Agreement::factory()->create([
        'status' => AgreementStatus::Active, 'approved_on' => '2026-10-05', 'total_price_cents' => 48000,
        'model' => 'Insta360 X4', 'buyer_name' => 'Sokha Chan', 'buyer_phone' => '012 345 678', ...$attributes,
    ]);
}

function bcPay(Agreement $agreement, int $cents, string $paidOn): AgreementPayment
{
    $payment = new AgreementPayment(['amount_cents' => $cents, 'paid_on' => $paidOn]);
    $payment->id = (string) Str::uuid();
    $payment->agreement_id = $agreement->id;
    $payment->save();

    return $payment;
}

function bcCancel(Agreement $agreement, array $data = [], ?User $as = null)
{
    return test()->actingAs($as ?? test()->staff)
        ->postJson("/api/v1/agreements/{$agreement->id}/buyer-cancel", ['confirm' => true, ...$data]);
}

describe('cancelling', function () {
    it('closes an active agreement with payments and freezes the letter', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 16000, '2026-11-14');
        bcPay($agreement, 5000, '2026-11-30');
        $version = $agreement->fresh()->lock_version;

        bcCancel($agreement, ['requested_on' => '2026-12-20', 'note' => 'Moving to Siem Reap'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.close_reason', 'buyer_request')
            ->assertJsonPath('data.closed_on', '2026-12-20')
            ->assertJsonPath('data.close_note', 'Moving to Siem Reap')
            ->assertJsonPath('data.lock_version', $version + 1)
            ->assertJsonPath('data.can.record_payment', false)
            ->assertJsonPath('data.can.buyer_cancel', false)
            ->assertJsonPath('data.buyer_cancellation', [
                'version' => 1,
                'number' => $agreement->number,
                'buyer_name' => 'Sokha Chan',
                'buyer_phone' => '012 345 678',
                'model' => 'Insta360 X4',
                'total_price_cents' => 48000,
                'total_paid_cents' => 21000,
                'requested_on' => '2026-12-20',
                'recorded_by' => 'Dara',
                'recorded_at' => '2026-12-22T14:05:00+07:00',
            ]);

        $entry = Activity::query()->where('subject_id', $agreement->id)->latest('id')->first();
        expect($entry->event)->toBe('buyer_cancelled')
            ->and($entry->causer_id)->toBe($this->staff->id)
            ->and($entry->properties['requested_on'])->toBe('2026-12-20')
            ->and($entry->properties['note'])->toBe('Moving to Siem Reap')
            ->and($entry->properties['total_paid_cents'])->toBe(21000)
            ->and($entry->properties['from'])->toBe('active')
            ->and($entry->properties['letter']['total_paid_cents'])->toBe(21000);
    });

    it('takes today when no date is given', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-12-01');

        bcCancel($agreement)->assertOk()
            ->assertJsonPath('data.closed_on', '2026-12-22')
            ->assertJsonPath('data.buyer_cancellation.requested_on', '2026-12-22');
    });

    it('needs the confirm tick', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-12-01');

        bcCancel($agreement, ['confirm' => false])->assertUnprocessable()->assertJsonValidationErrors(['confirm']);
        expect($agreement->fresh()->status)->toBe(AgreementStatus::Active);
    });

    it('is offered and allowed only on an active agreement with at least one payment', function (string $setup, bool $allowed) {
        $agreement = match ($setup) {
            'active with a payment' => tap(bcAgreement(), fn ($a) => bcPay($a, 1000, '2026-12-01')),
            'active, nothing paid' => bcAgreement(),
            'draft' => Agreement::factory()->create(),
            'paid in full' => tap(bcAgreement(['status' => AgreementStatus::Paid, 'paid_in_full_on' => '2026-12-01']), fn ($a) => bcPay($a, 48000, '2026-12-01')),
            'terminated' => tap(bcAgreement(['status' => AgreementStatus::Terminated, 'closed_on' => '2026-12-10', 'close_reason' => 'inactivity']), fn ($a) => bcPay($a, 1000, '2026-12-01')),
        };

        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.can.buyer_cancel', $allowed);
        $response = bcCancel($agreement);
        $allowed ? $response->assertOk() : $response->assertUnprocessable()->assertJsonValidationErrors(['status']);
    })->with([
        ['active with a payment', true],
        ['active, nothing paid', false],
        ['draft', false],
        ['paid in full', false],
        ['terminated', false],
    ]);

    it('says to use the plain cancel when nothing has been paid', function () {
        bcCancel(bcAgreement())->assertUnprocessable()
            ->assertJsonPath('errors.status.0', __('agreements.lifecycle.buyer_cancel_no_payments'));
    });

    it('refuses a date before approval, before the last payment, or in the future', function (string $date, string $message) {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-11-30');

        bcCancel($agreement, ['requested_on' => $date])->assertUnprocessable()->assertJsonValidationErrors(['requested_on']);
        if ($message !== '') {
            bcCancel($agreement, ['requested_on' => $date])->assertJsonPath('errors.requested_on.0', $message);
        }
        expect($agreement->fresh()->status)->toBe(AgreementStatus::Active);
    })->with([
        'before approval' => ['2026-10-01', 'This date is before the approval date (05-10-2026).'],
        'before the last payment' => ['2026-11-29', 'The buyer paid on 30-11-2026, after this date. Pick 30-11-2026 or later.'],
        'in the future' => ['2026-12-23', ''],
    ]);

    it('allows the day of the last payment', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-11-30');

        bcCancel($agreement, ['requested_on' => '2026-11-30'])->assertOk();
    });

    it('locks the payments afterwards', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-12-01');
        bcCancel($agreement)->assertOk();

        $this->postJson("/api/v1/agreements/{$agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => 10, 'paid_on' => '2026-12-22'])
            ->assertUnprocessable();
    });

    it('needs a signed-in user', function () {
        $agreement = bcAgreement();
        $this->postJson("/api/v1/agreements/{$agreement->id}/buyer-cancel", ['confirm' => true])->assertUnauthorized();
    });
});

describe('the letter', function () {
    it('keeps the values it was saved with', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 21000, '2026-12-01');
        bcCancel($agreement)->assertOk();

        $agreement->forceFill(['buyer_name' => 'Someone else', 'model' => 'Insta360 X5', 'total_price_cents' => 1])->save();

        $this->getJson("/api/v1/agreements/{$agreement->id}")
            ->assertJsonPath('data.buyer_cancellation.buyer_name', 'Sokha Chan')
            ->assertJsonPath('data.buyer_cancellation.model', 'Insta360 X4')
            ->assertJsonPath('data.buyer_cancellation.total_price_cents', 48000);
    });

    it('comes with the agreement in the list too', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-12-01');
        bcCancel($agreement)->assertOk();
        bcAgreement();

        $rows = collect($this->getJson('/api/v1/agreements?status=all&page=1')->assertOk()->json('data'))->keyBy('id');
        expect($rows[$agreement->id]['buyer_cancellation']['recorded_by'])->toBe('Dara')
            ->and($rows->except($agreement->id)->first()['buyer_cancellation'])->toBeNull();
    });

    it('is not given for other cancellations', function () {
        $draft = Agreement::factory()->create();
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$draft->id}/cancel")->assertOk()
            ->assertJsonPath('data.close_reason', 'cancelled')
            ->assertJsonPath('data.buyer_cancellation', null);
    });

    it('shows on the buyer page with the phone partly hidden and no staff name', function () {
        $agreement = bcAgreement(['buyer_phone' => '098 765 432']);
        bcPay($agreement, 21000, '2026-12-01');
        $token = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/share")->json('data.share_token');

        $this->getJson("/api/v1/public/agreements/{$token}")->assertOk()->assertJsonPath('data.cancellation_letter', null);

        bcCancel($agreement, ['requested_on' => '2026-12-20'])->assertOk();
        $this->getJson("/api/v1/public/agreements/{$token}")->assertOk()
            ->assertJsonPath('data.agreement.status', 'cancelled')
            ->assertJsonPath('data.cancellation_letter.buyer_phone', '098 ••• 432')
            ->assertJsonPath('data.cancellation_letter.buyer_name', 'Sokha Chan')
            ->assertJsonPath('data.cancellation_letter.total_paid_cents', 21000)
            ->assertJsonPath('data.cancellation_letter.requested_on', '2026-12-20')
            ->assertJsonPath('data.cancellation_letter.recorded_by', null);
    });
});

describe('reopening', function () {
    it('is for the owner only', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-12-01');
        bcCancel($agreement)->assertOk();

        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.can.reopen', false);
        $this->postJson("/api/v1/agreements/{$agreement->id}/reopen", ['reason' => 'Changed my mind'])
            ->assertForbidden()
            ->assertJsonPath('message', __('agreements.lifecycle.reopen_owner_only'));
        expect($agreement->fresh()->status)->toBe(AgreementStatus::Cancelled);

        $this->actingAs($this->owner)->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.can.reopen', true);
        $this->postJson("/api/v1/agreements/{$agreement->id}/reopen", ['reason' => 'Cancelled the wrong one'])
            ->assertOk()
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.close_reason', null)
            ->assertJsonPath('data.closed_on', null)
            ->assertJsonPath('data.buyer_cancellation', null)
            ->assertJsonPath('data.can.record_payment', true);
    });

    it('leaves staff reopening other closed agreements alone', function () {
        $agreement = bcAgreement(['status' => AgreementStatus::Terminated, 'closed_on' => '2026-12-10', 'close_reason' => 'buyer_withdrew']);

        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.can.reopen', true);
        $this->postJson("/api/v1/agreements/{$agreement->id}/reopen", ['reason' => 'Buyer came back'])->assertOk();
    });

    it('gives a new letter when the buyer cancels again', function () {
        $agreement = bcAgreement();
        bcPay($agreement, 1000, '2026-12-01');
        bcCancel($agreement, ['requested_on' => '2026-12-10'])->assertOk();
        $this->actingAs($this->owner)->postJson("/api/v1/agreements/{$agreement->id}/reopen", ['reason' => 'Wrong date'])->assertOk();

        bcCancel($agreement, ['requested_on' => '2026-12-15'], $this->owner)->assertOk()
            ->assertJsonPath('data.buyer_cancellation.requested_on', '2026-12-15')
            ->assertJsonPath('data.buyer_cancellation.recorded_by', 'Chi');
    });
});

it('keeps the close reason check, now with buyer_request', function () {
    $agreement = bcAgreement();

    DB::table('agreements')->where('id', $agreement->id)->update(['status' => 'cancelled', 'close_reason' => 'buyer_request']);
    expect(fn () => DB::table('agreements')->where('id', $agreement->id)->update(['close_reason' => 'nonsense']))->toThrow(QueryException::class);
});

it('still counts the money kept as paid on the customer page', function () {
    $agreement = bcAgreement();
    bcPay($agreement, 21000, '2026-11-30');
    bcCancel($agreement)->assertOk();

    $this->actingAs($this->staff)->getJson('/api/v1/customers')
        ->assertOk()
        ->assertJsonPath('data.0.paid_cents', 21000)
        ->assertJsonPath('data.0.owed_cents', 0)
        ->assertJsonPath('data.0.active_count', 0);
});
