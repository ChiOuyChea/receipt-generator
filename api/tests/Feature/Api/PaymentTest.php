<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\AgreementPaymentSlip;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Activitylog\Models\Activity;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    Storage::fake('local');
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
    $this->agreement = Agreement::factory()->active()->create(['total_price_cents' => 100000, 'approved_on' => '2026-11-01']);
});

afterEach(fn () => Carbon::setTestNow());

/** Records a payment as staff and returns the JSON response body. */
function pay(Agreement $agreement, mixed $amount, string $date = '2026-12-08', array $extra = []): array
{
    return test()->actingAs(test()->staff)
        ->postJson("/api/v1/agreements/{$agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => $amount, 'paid_on' => $date, ...$extra])
        ->assertCreated()
        ->json();
}

function events(Agreement $agreement): array
{
    return Activity::query()->where('subject_id', $agreement->id)->orderBy('id')->pluck('event')->all();
}

describe('recording', function () {
    it('records a payment and returns it with the new totals and the full list', function () {
        $response = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/payments", [
            'id' => $id = (string) Str::uuid(),
            'amount' => '350.50',
            'paid_on' => '2026-12-07',
            'method' => 'aba',
            'note' => 'Paid by sister',
        ])->assertCreated();

        $response->assertJsonPath('data.id', $id)
            ->assertJsonPath('data.number', 1)
            ->assertJsonPath('data.amount_cents', 35050)
            ->assertJsonPath('data.paid_on', '2026-12-07')
            ->assertJsonPath('data.method', 'aba')
            ->assertJsonPath('data.note', 'Paid by sister')
            ->assertJsonPath('data.paid_after_cents', 35050)
            ->assertJsonPath('data.remaining_after_cents', 64950)
            ->assertJsonPath('data.created_by.name', $this->staff->name)
            ->assertJsonPath('data.can.update', true)
            ->assertJsonPath('data.has_slip', false)
            ->assertJsonPath('agreement.status', 'active')
            ->assertJsonPath('agreement.total_paid_cents', 35050)
            ->assertJsonPath('agreement.remaining_cents', 64950)
            ->assertJsonPath('agreement.progress_pct', 35)
            ->assertJsonPath('agreement.payment_count', 1)
            ->assertJsonPath('agreement.last_payment_on', '2026-12-07')
            ->assertJsonPath('agreement.can.revert', false)
            ->assertJsonCount(1, 'payments');

        expect(events($this->agreement))->toBe(['payment_recorded']);
        $log = Activity::query()->where('event', 'payment_recorded')->first();
        expect($log->causer_id)->toBe($this->staff->id)
            ->and($log->properties['amount_cents'])->toBe(35050)
            ->and($log->properties['paid_on'])->toBe('2026-12-07');
    });

    it('records a retried request only once (the app sends its own id)', function () {
        $this->actingAs($this->staff);
        $body = ['id' => (string) Str::uuid(), 'amount' => 50, 'paid_on' => '2026-12-08'];

        $this->postJson("/api/v1/agreements/{$this->agreement->id}/payments", $body)->assertCreated();
        $this->postJson("/api/v1/agreements/{$this->agreement->id}/payments", $body)->assertOk()->assertJsonPath('agreement.total_paid_cents', 5000);

        expect(AgreementPayment::count())->toBe(1)->and(events($this->agreement))->toBe(['payment_recorded']);
    });

    it('rejects an id that belongs to another agreement', function () {
        $other = Agreement::factory()->active()->create();
        $id = (string) Str::uuid();
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$other->id}/payments", ['id' => $id, 'amount' => 10, 'paid_on' => '2026-12-08'])->assertCreated();

        $this->postJson("/api/v1/agreements/{$this->agreement->id}/payments", ['id' => $id, 'amount' => 10, 'paid_on' => '2026-12-08'])
            ->assertUnprocessable()->assertJsonValidationErrors(['id']);
    });

    it('validates amount, date and method', function (array $payload, string $field) {
        $this->actingAs($this->staff)
            ->postJson("/api/v1/agreements/{$this->agreement->id}/payments", [
                'id' => (string) Str::uuid(), 'amount' => 10, 'paid_on' => '2026-12-08', ...$payload,
            ])
            ->assertUnprocessable()->assertJsonValidationErrors([$field]);
    })->with([
        'no amount' => [['amount' => null], 'amount'],
        'zero' => [['amount' => 0], 'amount'],
        'negative' => [['amount' => -5], 'amount'],
        'three decimals' => [['amount' => 10.005], 'amount'],
        'not a number' => [['amount' => 'ten'], 'amount'],
        'no date' => [['paid_on' => null], 'paid_on'],
        'future date' => [['paid_on' => '2026-12-09'], 'paid_on'],
        'wrong date format' => [['paid_on' => '08-12-2026'], 'paid_on'],
        'ancient date' => [['paid_on' => '1999-12-31'], 'paid_on'],
        'unknown method' => [['method' => 'bitcoin'], 'method'],
        'long note' => [['note' => str_repeat('x', 501)], 'note'],
        'no id' => [['id' => null], 'id'],
        'bad id' => [['id' => 'abc'], 'id'],
    ]);

    it('explains the future-date error in Khmer too', function () {
        $this->actingAs($this->staff)
            ->withHeader('Accept-Language', 'km')
            ->postJson("/api/v1/agreements/{$this->agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => 10, 'paid_on' => '2026-12-09'])
            ->assertJsonPath('errors.paid_on.0', 'កាលបរិច្ឆេទបង់មិនអាចនៅថ្ងៃអនាគតបានទេ។');
    });

    it('blocks paying more than the remaining balance', function () {
        pay($this->agreement, 600);

        $this->actingAs($this->staff)
            ->postJson("/api/v1/agreements/{$this->agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => 400.01, 'paid_on' => '2026-12-08'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.amount.0', 'The amount cannot be more than the remaining $400.00. The total price is fixed.');
    });

    it('marks the agreement paid in full on the last payment date, with the delivery deadline', function () {
        pay($this->agreement, 600, '2026-12-01');
        $response = pay($this->agreement, 400, '2026-12-05');

        expect($response['agreement']['status'])->toBe('paid')
            ->and($response['agreement']['paid_in_full_on'])->toBe('2026-12-05')
            ->and($response['agreement']['delivery_due_on'])->toBe('2026-12-12')
            ->and($response['agreement']['remaining_cents'])->toBe(0)
            ->and($response['agreement']['progress_pct'])->toBe(100)
            ->and($response['agreement']['can']['record_payment'])->toBeFalse()
            ->and($response['agreement']['can']['change_payments'])->toBeTrue()
            ->and(events($this->agreement))->toBe(['payment_recorded', 'payment_recorded', 'paid_in_full']);
    });

    it('only records payments on an active agreement', function (AgreementStatus $status) {
        $agreement = Agreement::factory()->status($status)->create();

        $this->actingAs($this->staff)
            ->postJson("/api/v1/agreements/{$agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => 10, 'paid_on' => '2026-12-08'])
            ->assertUnprocessable()->assertJsonValidationErrors(['agreement']);
    })->with([AgreementStatus::Draft, AgreementStatus::Paid, AgreementStatus::Terminated, AgreementStatus::Refunded, AgreementStatus::Cancelled]);

    it('never lets two payments together go over the price', function () {
        // The row lock serialises writers; the second payment sees the first one's total.
        pay($this->agreement, 700);
        $this->actingAs($this->owner)
            ->postJson("/api/v1/agreements/{$this->agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => 700, 'paid_on' => '2026-12-08'])
            ->assertUnprocessable();

        expect((int) $this->agreement->payments()->sum('amount_cents'))->toBe(70000);
    });

    it('clears the other-method text unless the method is other', function () {
        $response = pay($this->agreement, 10, extra: ['method' => 'cash', 'method_other' => 'Pi Pay']);
        expect($response['data']['method_other'])->toBe('');

        $response = pay($this->agreement, 10, extra: ['method' => 'other', 'method_other' => 'Pi Pay']);
        expect($response['data']['method_other'])->toBe('Pi Pay');
    });

    it('needs a signed-in user', function () {
        $this->postJson("/api/v1/agreements/{$this->agreement->id}/payments", [])->assertUnauthorized();
        $this->getJson("/api/v1/agreements/{$this->agreement->id}/payments")->assertUnauthorized();
    });

    it('hides payments of a deleted agreement', function () {
        pay($this->agreement, 10);
        $this->agreement->delete();

        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")->assertNotFound();
    });
});

describe('riel payments', function () {
    it('records riel at a rate, counting its dollar value', function () {
        $response = pay($this->agreement, null, extra: ['currency' => 'KHR', 'amount_khr' => 410000, 'khr_rate' => 4100]);

        expect($response['data'])->toMatchArray(['currency' => 'KHR', 'amount_khr' => 410000, 'khr_rate' => 4100, 'amount_cents' => 10000])
            ->and($response['agreement']['total_paid_cents'])->toBe(10000);
        $log = Activity::query()->where('event', 'payment_recorded')->sole();
        expect($log->properties['amount_khr'])->toBe(410000)->and($log->properties['currency'])->toBe('KHR');
    });

    it('rounds down to the cent', function () {
        expect(pay($this->agreement, null, extra: ['currency' => 'KHR', 'amount_khr' => 40000, 'khr_rate' => 4100])['data']['amount_cents'])->toBe(975)
            ->and(pay($this->agreement, null, extra: ['currency' => 'KHR', 'amount_khr' => 41040, 'khr_rate' => 4100])['data']['amount_cents'])->toBe(1000)
            ->and(pay($this->agreement, null, extra: ['currency' => 'KHR', 'amount_khr' => 41041, 'khr_rate' => 4100])['data']['amount_cents'])->toBe(1001);
    });

    it('lets the rest be paid in riel, but not more', function () {
        pay($this->agreement, '989.99');
        $this->actingAs($this->staff);
        $body = fn (int $riel) => ['id' => (string) Str::uuid(), 'paid_on' => '2026-12-08', 'currency' => 'KHR', 'amount_khr' => $riel, 'khr_rate' => 4123];

        $this->postJson("/api/v1/agreements/{$this->agreement->id}/payments", $body(41400))
            ->assertUnprocessable()
            ->assertJsonPath('errors.amount_khr.0', 'That is more than the remaining $10.01 (41,271៛ at this rate). The total price is fixed.');

        // 41,271៛ is $10.0099 rounded down to $10.00, but it is what remains in riel: it settles it.
        $this->postJson("/api/v1/agreements/{$this->agreement->id}/payments", $body(41271))
            ->assertCreated()
            ->assertJsonPath('data.amount_cents', 1001)
            ->assertJsonPath('agreement.status', 'paid');
    });

    it('validates the riel fields', function (array $extra, string $field) {
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/payments", [
            'id' => (string) Str::uuid(), 'paid_on' => '2026-12-08', 'currency' => 'KHR', 'amount_khr' => 41000, 'khr_rate' => 4100, ...$extra,
        ])->assertUnprocessable()->assertJsonValidationErrors([$field]);
    })->with([
        'no riel amount' => [['amount_khr' => null], 'amount_khr'],
        'no rate' => [['khr_rate' => null], 'khr_rate'],
        'rate too low' => [['khr_rate' => 999], 'khr_rate'],
        'rate too high' => [['khr_rate' => 10001], 'khr_rate'],
        'decimal riel' => [['amount_khr' => 100.5], 'amount_khr'],
        'worth less than a cent' => [['amount_khr' => 10], 'amount_khr'],
        'unknown currency' => [['currency' => 'THB'], 'currency'],
    ]);

    it('switches a payment between dollars and riel when editing', function () {
        $payment = pay($this->agreement, 100)['data'];

        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['paid_on' => '2026-12-08', 'currency' => 'KHR', 'amount_khr' => 205000, 'khr_rate' => 4100])
            ->assertOk()->assertJsonPath('data.amount_cents', 5000)->assertJsonPath('data.currency', 'KHR');
        $this->putJson("/api/v1/payments/{$payment['id']}", ['paid_on' => '2026-12-08', 'amount' => 70])
            ->assertOk()->assertJsonPath('data.currency', 'USD')->assertJsonPath('data.amount_khr', null)->assertJsonPath('data.khr_rate', null);
    });

    it('keeps the shop rate in shop settings (owner)', function () {
        $this->actingAs($this->owner)->putJson('/api/v1/shop', ['khr_rate' => 4050])->assertOk()->assertJsonPath('data.khr_rate', 4050);
        $this->putJson('/api/v1/shop', ['khr_rate' => 50])->assertUnprocessable()->assertJsonValidationErrors(['khr_rate']);
        $this->actingAs($this->staff)->getJson('/api/v1/shop')->assertJsonPath('data.khr_rate', 4050);
    });
});

describe('ledger', function () {
    it('numbers payments by date, so a back-dated payment renumbers the others', function () {
        $first = pay($this->agreement, 100, '2026-12-05')['data']['id'];
        $second = pay($this->agreement, 200, '2026-12-07')['data']['id'];
        $response = pay($this->agreement, 50, '2026-12-01');

        expect($response['data']['number'])->toBe(1)
            ->and(collect($response['payments'])->pluck('id')->all())->toBe([$response['data']['id'], $first, $second])
            ->and(collect($response['payments'])->pluck('number')->all())->toBe([1, 2, 3])
            ->and(collect($response['payments'])->pluck('paid_after_cents')->all())->toBe([5000, 15000, 35000])
            ->and(collect($response['payments'])->pluck('remaining_after_cents')->all())->toBe([95000, 85000, 65000]);

        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")
            ->assertJsonPath('data.0.number', 1)
            ->assertJsonPath('data.2.id', $second);
    });

    it('keeps the recorded order of same-day payments, even within one second', function () {
        Carbon::setTestNow(Carbon::parse('2026-12-08 10:00:00.400000', 'Asia/Phnom_Penh'));
        $first = pay($this->agreement, 60, '2026-12-08')['data']['id'];
        Carbon::setTestNow(Carbon::parse('2026-12-08 10:00:00.700000', 'Asia/Phnom_Penh'));
        $response = pay($this->agreement, 10, '2026-12-08');

        expect(collect($response['payments'])->pluck('id')->all())->toBe([$first, $response['data']['id']])
            ->and($response['data']['number'])->toBe(2)
            ->and($response['data']['created_at'])->toBe('2026-12-08T10:00:00.700000+07:00');
    })->repeat(5);

    it('shows totals on list rows', function () {
        pay($this->agreement, 250, '2026-12-03');
        pay($this->agreement, 100, '2026-12-06');

        $this->actingAs($this->staff)->getJson('/api/v1/agreements')
            ->assertJsonPath('data.0.total_paid_cents', 35000)
            ->assertJsonPath('data.0.remaining_cents', 65000)
            ->assertJsonPath('data.0.payment_count', 2)
            ->assertJsonPath('data.0.last_payment_on', '2026-12-06');
    });
});

describe('editing and deleting', function () {
    it('edits a payment, logging before and after', function () {
        $payment = pay($this->agreement, 100, '2026-12-05', ['method' => 'cash'])['data'];

        $response = $this->actingAs($this->owner)->putJson("/api/v1/payments/{$payment['id']}", [
            'amount' => 150, 'paid_on' => '2026-12-06', 'method' => 'aba', 'note' => 'fixed',
        ])->assertOk();

        $response->assertJsonPath('data.amount_cents', 15000)
            ->assertJsonPath('data.updated_by.name', $this->owner->name)
            ->assertJsonPath('agreement.total_paid_cents', 15000);

        $log = Activity::query()->where('event', 'payment_updated')->sole();
        expect($log->properties['changes'])->toBe([
            'amount_cents' => ['old' => 10000, 'new' => 15000],
            'paid_on' => ['old' => '2026-12-05', 'new' => '2026-12-06'],
            'method' => ['old' => 'cash', 'new' => 'aba'],
            'note' => ['old' => null, 'new' => 'fixed'],
        ]);
    });

    it('does not log an edit that changes nothing', function () {
        $payment = pay($this->agreement, 100, '2026-12-05')['data'];
        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => '100.00', 'paid_on' => '2026-12-05'])->assertOk();

        expect(events($this->agreement))->toBe(['payment_recorded']);
    });

    it('lets an edit use this payment\'s own amount plus what remains', function () {
        pay($this->agreement, 600);
        $payment = pay($this->agreement, 300)['data'];

        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 400.01, 'paid_on' => '2026-12-08'])
            ->assertUnprocessable()->assertJsonValidationErrors(['amount']);
        $this->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 400, 'paid_on' => '2026-12-08'])
            ->assertOk()->assertJsonPath('agreement.status', 'paid');
    });

    it('reopens a paid agreement when an edit lowers the total', function () {
        pay($this->agreement, 600);
        $last = pay($this->agreement, 400)['data'];

        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$last['id']}", ['amount' => 300, 'paid_on' => '2026-12-08'])
            ->assertOk()
            ->assertJsonPath('agreement.status', 'active')
            ->assertJsonPath('agreement.paid_in_full_on', null)
            ->assertJsonPath('agreement.remaining_cents', 10000);

        expect(events($this->agreement))->toContain('reopened_balance');
    });

    it('keeps paid-in-full dated by the latest payment when a date changes', function () {
        $first = pay($this->agreement, 600, '2026-12-01')['data'];
        pay($this->agreement, 400, '2026-12-03');

        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$first['id']}", ['amount' => 600, 'paid_on' => '2026-12-06'])
            ->assertJsonPath('agreement.status', 'paid')
            ->assertJsonPath('agreement.paid_in_full_on', '2026-12-06');
    });

    it('deletes softly (staff too), recalculates and can be undone', function () {
        pay($this->agreement, 600, '2026-12-01');
        $last = pay($this->agreement, 400)['data'];

        $this->actingAs($this->staff)->deleteJson("/api/v1/payments/{$last['id']}")
            ->assertOk()
            ->assertJsonPath('data', null)
            ->assertJsonPath('agreement.status', 'active')
            ->assertJsonPath('agreement.total_paid_cents', 60000)
            ->assertJsonCount(1, 'payments');

        expect(AgreementPayment::withTrashed()->count())->toBe(2);

        $this->postJson("/api/v1/payments/{$last['id']}/restore")
            ->assertOk()
            ->assertJsonPath('data.number', 2)
            ->assertJsonPath('agreement.status', 'paid');

        expect(events($this->agreement))->toBe(['payment_recorded', 'payment_recorded', 'paid_in_full', 'payment_deleted', 'reopened_balance', 'payment_restored', 'paid_in_full']);
    });

    it('refuses to restore a payment that no longer fits the balance', function () {
        $first = pay($this->agreement, 600)['data'];
        $this->actingAs($this->staff)->deleteJson("/api/v1/payments/{$first['id']}")->assertOk();
        pay($this->agreement, 500);

        $this->postJson("/api/v1/payments/{$first['id']}/restore")->assertUnprocessable()->assertJsonValidationErrors(['amount']);
    });

    it('locks payments after hand-over and once the agreement is closed', function (array $state) {
        $payment = pay($this->agreement, 100)['data'];
        Agreement::query()->whereKey($this->agreement->id)->update($state);

        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 50, 'paid_on' => '2026-12-08'])
            ->assertUnprocessable()->assertJsonValidationErrors(['agreement']);
        $this->deleteJson("/api/v1/payments/{$payment['id']}")->assertUnprocessable();
        $this->getJson("/api/v1/agreements/{$this->agreement->id}/payments")->assertJsonPath('data.0.can.update', false);
    })->with([
        'handed over' => [['status' => 'paid', 'handed_over_on' => '2026-12-08']],
        'terminated' => [['status' => 'terminated']],
        'refunded' => [['status' => 'refunded']],
    ]);

    it('returns 404 for an unknown or malformed payment id', function () {
        $this->actingAs($this->staff)->putJson('/api/v1/payments/'.Str::uuid(), ['amount' => 1, 'paid_on' => '2026-12-08'])->assertNotFound();
        $this->deleteJson('/api/v1/payments/nope')->assertNotFound();
    });
});

describe('agreement rules that depend on payments', function () {
    it('blocks going back to draft once there is a payment, and allows it again after deleting it', function () {
        $payment = pay($this->agreement, 100)['data'];

        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/revert-to-draft")
            ->assertUnprocessable()->assertJsonPath('errors.status.0', 'This agreement has payments, so it can no longer go back to draft.');

        $this->deleteJson("/api/v1/payments/{$payment['id']}")->assertJsonPath('agreement.can.revert', true);
        $this->postJson("/api/v1/agreements/{$this->agreement->id}/revert-to-draft")->assertOk()->assertJsonPath('data.status', 'draft');
    });

    it('approves and records the first payment in one step', function () {
        $draft = Agreement::factory()->create(['total_price_cents' => 100000]);

        $response = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$draft->id}/approve", [
            'consent' => true,
            'approved_on' => '2026-12-08',
            'first_payment' => ['id' => $id = (string) Str::uuid(), 'amount' => 100, 'paid_on' => '2026-12-08', 'method' => 'cash'],
        ])->assertOk();

        $response->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.total_paid_cents', 10000)
            ->assertJsonPath('data.payment_count', 1)
            ->assertJsonPath('data.can.revert', false);
        expect(AgreementPayment::find($id)->created_by)->toBe($this->staff->id)
            ->and(events($draft))->toBe(['approved', 'payment_recorded']);
    });

    it('approves straight to paid in full when the first payment covers the price', function () {
        $draft = Agreement::factory()->create(['total_price_cents' => 50000]);

        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$draft->id}/approve", [
            'consent' => true,
            'first_payment' => ['id' => (string) Str::uuid(), 'amount' => 500, 'paid_on' => '2026-12-08'],
        ])->assertOk()->assertJsonPath('data.status', 'paid')->assertJsonPath('data.delivery_due_on', '2026-12-15');
    });

    it('leaves the draft untouched when the first payment is invalid', function (array $payment, string $field) {
        $draft = Agreement::factory()->create(['total_price_cents' => 50000]);

        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$draft->id}/approve", [
            'consent' => true,
            'first_payment' => ['id' => (string) Str::uuid(), 'amount' => 10, 'paid_on' => '2026-12-08', ...$payment],
        ])->assertUnprocessable()->assertJsonValidationErrors([$field]);

        expect($draft->fresh()->status)->toBe(AgreementStatus::Draft)
            ->and(AgreementPayment::count())->toBe(0)
            ->and(events($draft))->toBe([]);
    })->with([
        'over the price' => [['amount' => 500.01], 'amount'],
        'future date' => [['paid_on' => '2026-12-09'], 'first_payment.paid_on'],
        'no amount' => [['amount' => null], 'first_payment.amount'],
    ]);

    it('takes payments along when the agreement goes to Trash and back', function () {
        pay($this->agreement, 100);
        $this->actingAs($this->owner)->deleteJson("/api/v1/agreements/{$this->agreement->id}")->assertNoContent();
        $this->postJson("/api/v1/agreements/{$this->agreement->id}/restore")->assertOk()->assertJsonPath('data.total_paid_cents', 10000);
    });
});

describe('slip photo', function () {
    it('stores a slip sent with the payment, privately, and serves it to signed-in users only', function () {
        $response = $this->actingAs($this->staff)->post("/api/v1/agreements/{$this->agreement->id}/payments", [
            'id' => (string) Str::uuid(), 'amount' => 50, 'paid_on' => '2026-12-08',
            'slip' => UploadedFile::fake()->image('aba.jpg', 800, 1200),
        ], ['Accept' => 'application/json'])->assertCreated();

        $payment = AgreementPayment::sole();
        $slip = AgreementPaymentSlip::sole();
        expect($response->json('data.has_slip'))->toBeTrue()
            ->and($response->json('data.slips'))->toBe([['id' => $slip->id, 'url' => "/api/v1/payments/{$payment->id}/slips/{$slip->id}"]])
            ->and($response->json('data.slip_url'))->toBe("/api/v1/payments/{$payment->id}/slips/{$slip->id}")
            ->and($slip->path)->toStartWith("slips/{$this->agreement->id}/");
        Storage::disk('local')->assertExists($slip->path);

        $this->get($response->json('data.slip_url'))->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->get("/api/v1/payments/{$payment->id}/slip")->assertOk();
        expect(events($this->agreement))->toBe(['payment_recorded', 'payment_slip_added']);

        auth()->guard('web')->logout();
        $this->getJson("/api/v1/payments/{$payment->id}/slips/{$slip->id}")->assertUnauthorized();
    });

    it('replaces and removes a slip the way app versions before several slips do', function () {
        $payment = pay($this->agreement, 50)['data'];

        $this->actingAs($this->staff)->post("/api/v1/payments/{$payment['id']}/slip", ['slip' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])->assertOk();
        $this->post("/api/v1/payments/{$payment['id']}/slips", ['slips' => [UploadedFile::fake()->image('extra.png')]], ['Accept' => 'application/json'])->assertOk();
        $before = AgreementPaymentSlip::query()->pluck('path')->all();

        $this->post("/api/v1/payments/{$payment['id']}/slip", ['slip' => UploadedFile::fake()->image('b.webp')], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('data.has_slip', true)->assertJsonCount(1, 'data.slips');
        $after = AgreementPaymentSlip::sole()->path;
        foreach ($before as $path) {
            Storage::disk('local')->assertMissing($path);
        }
        Storage::disk('local')->assertExists($after);

        $this->deleteJson("/api/v1/payments/{$payment['id']}/slip")->assertOk()
            ->assertJsonPath('data.has_slip', false)->assertJsonPath('data.slip_url', null)->assertJsonPath('data.slips', []);
        Storage::disk('local')->assertMissing($after);
        expect(events($this->agreement))->toBe(['payment_recorded', 'payment_slip_added', 'payment_slip_added', 'payment_slip_replaced', 'payment_slip_removed']);
    });

    it('takes several slips with a new payment, in order', function () {
        $response = $this->actingAs($this->staff)->post("/api/v1/agreements/{$this->agreement->id}/payments", [
            'id' => (string) Str::uuid(), 'amount' => 50, 'paid_on' => '2026-12-08',
            'slips' => [UploadedFile::fake()->image('one.jpg'), UploadedFile::fake()->image('two.png'), UploadedFile::fake()->image('three.webp')],
        ], ['Accept' => 'application/json'])->assertCreated();

        $slips = AgreementPaymentSlip::query()->orderBy('position')->get();
        expect($slips->pluck('position')->all())->toBe([1, 2, 3])
            ->and(collect($response->json('data.slips'))->pluck('id')->all())->toBe($slips->modelKeys())
            ->and($response->json('data.slip_url'))->toEndWith("/slips/{$slips[0]->id}")
            ->and(Activity::query()->where('event', 'payment_slip_added')->sole()->properties['count'])->toBe(3);
    });

    it('adds and removes slips one by one, deleting the removed file', function () {
        $payment = pay($this->agreement, 50)['data'];
        $add = fn (int $count) => $this->post("/api/v1/payments/{$payment['id']}/slips", [
            'slips' => array_map(fn (int $i) => UploadedFile::fake()->image("slip-{$i}.jpg"), range(1, $count)),
        ], ['Accept' => 'application/json']);

        $this->actingAs($this->staff);
        $add(2)->assertOk()->assertJsonCount(2, 'data.slips');
        $slips = $add(1)->assertOk()->assertJsonCount(3, 'data.slips')->json('data.slips');
        $removed = AgreementPaymentSlip::find($slips[1]['id']);

        $response = $this->deleteJson("/api/v1/payments/{$payment['id']}/slips/{$removed->id}")->assertOk();
        expect(collect($response->json('data.slips'))->pluck('id')->all())->toBe([$slips[0]['id'], $slips[2]['id']]);
        Storage::disk('local')->assertMissing($removed->path);

        // Removing it again, or a slip that never existed, changes nothing.
        $this->deleteJson("/api/v1/payments/{$payment['id']}/slips/{$removed->id}")->assertOk()->assertJsonCount(2, 'data.slips');
        $this->deleteJson("/api/v1/payments/{$payment['id']}/slips/not-a-uuid")->assertOk()->assertJsonCount(2, 'data.slips');
        $this->getJson("/api/v1/payments/{$payment['id']}/slips/{$removed->id}")->assertNotFound();

        // Added after a removal, a slip still goes to the end.
        $add(1)->assertOk();
        expect(AgreementPaymentSlip::query()->orderBy('position')->pluck('position')->all())->toBe([1, 3, 4]);
        expect(events($this->agreement))->toBe(['payment_recorded', 'payment_slip_added', 'payment_slip_added', 'payment_slip_removed', 'payment_slip_added']);
    });

    it('keeps each slip to its own payment', function () {
        $first = pay($this->agreement, 50)['data'];
        $second = pay($this->agreement, 50)['data'];
        $this->actingAs($this->staff)->post("/api/v1/payments/{$first['id']}/slips", ['slips' => [UploadedFile::fake()->image('a.jpg')]], ['Accept' => 'application/json'])->assertOk();
        $slip = AgreementPaymentSlip::sole();

        $this->getJson("/api/v1/payments/{$second['id']}/slips/{$slip->id}")->assertNotFound();
        $this->deleteJson("/api/v1/payments/{$second['id']}/slips/{$slip->id}")->assertOk();
        expect(AgreementPaymentSlip::query()->count())->toBe(1);
    });

    it('allows at most 5 slips on a payment', function () {
        $payment = pay($this->agreement, 50)['data'];
        $add = fn (int $count) => $this->post("/api/v1/payments/{$payment['id']}/slips", [
            'slips' => array_map(fn (int $i) => UploadedFile::fake()->image("slip-{$i}.jpg"), range(1, $count)),
        ], ['Accept' => 'application/json']);

        $this->actingAs($this->staff);
        $add(6)->assertUnprocessable()->assertJsonValidationErrors(['slips']);
        $add(4)->assertOk();
        $add(2)->assertUnprocessable()->assertJsonPath('errors.slips.0', 'A payment can have at most 5 slip photos. Remove one to add another.');
        expect(AgreementPaymentSlip::query()->count())->toBe(4)
            ->and(Storage::disk('local')->allFiles("slips/{$this->agreement->id}"))->toHaveCount(4);
        $add(1)->assertOk()->assertJsonCount(5, 'data.slips');
    });

    it('accepts only photos up to 2 MB', function (UploadedFile $file) {
        $payment = pay($this->agreement, 50)['data'];

        $this->actingAs($this->staff)->post("/api/v1/payments/{$payment['id']}/slip", ['slip' => $file], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonValidationErrors(['slip']);
        $this->post("/api/v1/payments/{$payment['id']}/slips", ['slips' => [UploadedFile::fake()->image('fine.jpg'), $file]], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonValidationErrors(['slips.1']);
        expect(AgreementPaymentSlip::query()->count())->toBe(0);
    })->with([
        'pdf' => fn () => UploadedFile::fake()->create('slip.pdf', 100, 'application/pdf'),
        'svg' => fn () => UploadedFile::fake()->create('slip.svg', 10, 'image/svg+xml'),
        'too big' => fn () => UploadedFile::fake()->image('big.jpg')->size(2049),
    ]);

    it('locks the slip with the rest of the payment after hand-over', function () {
        $payment = pay($this->agreement, 50)['data'];
        Agreement::query()->whereKey($this->agreement->id)->update(['status' => 'paid', 'handed_over_on' => '2026-12-08']);

        $this->actingAs($this->staff)->post("/api/v1/payments/{$payment['id']}/slip", ['slip' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])
            ->assertUnprocessable();
        $this->post("/api/v1/payments/{$payment['id']}/slips", ['slips' => [UploadedFile::fake()->image('a.png')]], ['Accept' => 'application/json'])
            ->assertUnprocessable();
    });
});
