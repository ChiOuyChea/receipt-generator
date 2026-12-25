<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Activitylog\Models\Activity;

// Phase 8a: the owner confirms that a payment's money arrived (plan-phase8-today.md §3).

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-11 10:00', 'Asia/Phnom_Penh'));
    Storage::fake('local');
    $this->staff = User::factory()->create(['name' => 'Dara']);
    $this->owner = User::factory()->owner()->create(['name' => 'Chi']);
    $this->agreement = Agreement::factory()->active()->create(['total_price_cents' => 100000, 'approved_on' => '2026-11-01']);
});

afterEach(fn () => Carbon::setTestNow());

/** Records a payment through the API (staff unless another user is given) and returns it. */
function cpPay(Agreement $agreement, mixed $amount = 50, array $extra = [], ?User $as = null): array
{
    return test()->actingAs($as ?? test()->staff)
        ->postJson("/api/v1/agreements/{$agreement->id}/payments", ['id' => (string) Str::uuid(), 'amount' => $amount, 'paid_on' => '2026-12-11', ...$extra])
        ->assertCreated()
        ->json('data');
}

/** Confirms a payment as the owner, sending the version it was returned with. */
function cpConfirm(array $payment): array
{
    return test()->actingAs(test()->owner)
        ->postJson("/api/v1/payments/{$payment['id']}/confirm", ['version' => $payment['version']])
        ->assertOk()
        ->json('data');
}

function cpEvents(Agreement $agreement): array
{
    return Activity::query()->where('subject_id', $agreement->id)->orderBy('id')->pluck('event')->all();
}

describe('confirming', function () {
    it('confirms a payment for the owner, without changing its details or the balance', function () {
        $payment = cpPay($this->agreement);
        expect($payment['confirmed_at'])->toBeNull()
            ->and($payment['confirmed_by'])->toBeNull()
            ->and($payment['confirmed_before_checks'])->toBeFalse()
            ->and($payment['version'])->toMatch('/^[0-9a-f]{20}$/');

        Carbon::setTestNow(Carbon::parse('2026-12-11 13:40', 'Asia/Phnom_Penh'));
        $response = $this->actingAs($this->owner)->postJson("/api/v1/payments/{$payment['id']}/confirm", ['version' => $payment['version']])
            ->assertOk()
            ->assertJsonPath('data.confirmed_by.name', 'Chi')
            ->assertJsonPath('data.confirmed_before_checks', false)
            ->assertJsonPath('data.version', $payment['version'])
            ->assertJsonPath('data.can.confirm', false)
            ->assertJsonPath('data.can.unconfirm', true)
            ->assertJsonPath('payments.0.id', $payment['id'])
            ->assertJsonMissingPath('agreement');

        expect($response->json('data.confirmed_at'))->toStartWith('2026-12-11T13:40:00')
            ->and($response->json('data.updated_at'))->toBe($payment['updated_at'])
            ->and($this->agreement->fresh()->updated_at->toIso8601String())->toBe($this->agreement->updated_at->toIso8601String())
            ->and(cpEvents($this->agreement))->toBe(['payment_recorded', 'payment_confirmed']);

        $log = Activity::query()->where('event', 'payment_confirmed')->sole();
        expect($log->causer_id)->toBe($this->owner->id)
            ->and($log->properties['payment_id'])->toBe($payment['id'])
            ->and($log->properties['amount_cents'])->toBe(5000)
            ->and($log->properties['paid_on'])->toBe('2026-12-11');
    });

    it('treats confirming twice as done, with no second log entry', function () {
        $payment = cpPay($this->agreement);
        cpConfirm($payment);
        cpConfirm($payment);

        expect(cpEvents($this->agreement))->toBe(['payment_recorded', 'payment_confirmed']);
    });

    it('refuses (409) a payment that changed after the owner opened it, and returns it as it is now', function () {
        $payment = cpPay($this->agreement);
        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 500, 'paid_on' => '2026-12-11'])->assertOk();

        $this->actingAs($this->owner)->postJson("/api/v1/payments/{$payment['id']}/confirm", ['version' => $payment['version']])
            ->assertStatus(409)
            ->assertJsonPath('message', 'Dara changed this payment after you opened it. Check it again.')
            ->assertJsonPath('data.amount_cents', 50000)
            ->assertJsonPath('data.confirmed_at', null);

        expect(AgreementPayment::find($payment['id'])->confirmed_at)->toBeNull();
    });

    it('still confirms after a change to only the note or the slips, which are not what is checked', function () {
        $payment = cpPay($this->agreement);
        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 50, 'paid_on' => '2026-12-11', 'note' => 'Paid by sister'])
            ->assertOk()->assertJsonPath('data.version', $payment['version']);
        $this->post("/api/v1/payments/{$payment['id']}/slips", ['slips' => [UploadedFile::fake()->image('aba.png')]], ['Accept' => 'application/json'])->assertOk();

        expect(cpConfirm($payment)['confirmed_by']['name'])->toBe('Chi');
    });

    it('says who changed it in Khmer too', function () {
        $payment = cpPay($this->agreement);
        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 60, 'paid_on' => '2026-12-11'])->assertOk();

        $this->actingAs($this->owner)->withHeader('Accept-Language', 'km')
            ->postJson("/api/v1/payments/{$payment['id']}/confirm", ['version' => $payment['version']])
            ->assertStatus(409)
            ->assertJsonPath('message', 'Dara បានកែការបង់ប្រាក់នេះ បន្ទាប់ពីអ្នកបានបើកវា។ សូមពិនិត្យម្ដងទៀត។');
    });

    it('needs the version', function () {
        $payment = cpPay($this->agreement);

        $this->actingAs($this->owner)->postJson("/api/v1/payments/{$payment['id']}/confirm", [])
            ->assertUnprocessable()->assertJsonValidationErrors(['version']);
    });

    it('still confirms payments of a closed agreement: the money arrived all the same', function () {
        $payment = cpPay($this->agreement);
        $this->agreement->update(['status' => AgreementStatus::Terminated, 'closed_on' => '2026-12-11', 'close_reason' => 'buyer_withdrew']);

        expect(cpConfirm($payment)['confirmed_by']['name'])->toBe('Chi');
    });

    it('does not confirm payments of an agreement in Trash, nor deleted payments', function () {
        $payment = cpPay($this->agreement, 10);
        $deleted = cpPay($this->agreement, 20);
        $this->actingAs($this->staff)->deleteJson("/api/v1/payments/{$deleted['id']}")->assertOk();

        $this->actingAs($this->owner)->postJson("/api/v1/payments/{$deleted['id']}/confirm", ['version' => $deleted['version']])->assertNotFound();

        $this->agreement->delete();
        $this->postJson("/api/v1/payments/{$payment['id']}/confirm", ['version' => $payment['version']])->assertNotFound();
    });

    it('un-confirms with an optional reason', function () {
        $payment = cpPay($this->agreement);
        cpConfirm($payment);

        $this->actingAs($this->owner)->deleteJson("/api/v1/payments/{$payment['id']}/confirm", ['reason' => 'Not in the ABA app yet'])
            ->assertOk()
            ->assertJsonPath('data.confirmed_at', null)
            ->assertJsonPath('data.confirmed_by', null)
            ->assertJsonPath('data.version', $payment['version'])
            ->assertJsonPath('data.can.confirm', true);

        $log = Activity::query()->where('event', 'payment_unconfirmed')->sole();
        expect($log->properties['reason'])->toBe('Not in the ABA app yet')
            ->and($log->properties['previous']['confirmed_by'])->toBe($this->owner->id);

        // Not confirmed: nothing to do.
        $this->deleteJson("/api/v1/payments/{$payment['id']}/confirm")->assertOk();
        expect(Activity::query()->where('event', 'payment_unconfirmed')->count())->toBe(1);
    });

    it('is owner only', function (string $method, string $path) {
        $payment = cpPay($this->agreement);
        $url = '/api/v1/'.str_replace('{id}', $payment['id'], $path);
        $body = $path === 'payments/confirm' ? ['items' => [['id' => $payment['id'], 'version' => $payment['version']]]] : ['version' => $payment['version']];

        $this->actingAs($this->staff)->json($method, $url, $body)->assertForbidden();
        auth()->guard('web')->logout();
        $this->json($method, $url, $body)->assertUnauthorized();

        expect(AgreementPayment::find($payment['id'])->confirmed_at)->toBeNull();
    })->with([
        ['POST', 'payments/{id}/confirm'],
        ['DELETE', 'payments/{id}/confirm'],
        ['POST', 'payments/confirm'],
    ]);
});

describe('confirm all', function () {
    it('confirms what the owner saw, and reports what it skipped and why', function () {
        $ok = cpPay($this->agreement, 10);
        $ok2 = cpPay($this->agreement, 11);
        $already = cpPay($this->agreement, 12);
        cpConfirm($already);
        $changed = cpPay($this->agreement, 13);
        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$changed['id']}", ['amount' => 14, 'paid_on' => '2026-12-11'])->assertOk();
        $deleted = cpPay($this->agreement, 15);
        $this->deleteJson("/api/v1/payments/{$deleted['id']}")->assertOk();
        $trashedAgreement = Agreement::factory()->active()->create(['total_price_cents' => 10000]);
        $inTrash = cpPay($trashedAgreement, 16);
        $trashedAgreement->delete();
        $unknown = (string) Str::uuid();

        $items = collect([$ok, $ok2, $already, $changed, $deleted, $inTrash])->map(fn ($p) => ['id' => $p['id'], 'version' => $p['version']])
            ->push(['id' => $unknown, 'version' => 'x'])->all();

        $data = $this->actingAs($this->owner)->postJson('/api/v1/payments/confirm', ['items' => $items])->assertOk()->json('data');

        expect(collect($data['confirmed'])->pluck('id')->all())->toBe([$ok['id'], $ok2['id']])
            ->and($data['confirmed'][0]['confirmed_by']['name'])->toBe('Chi')
            ->and($data['confirmed'][0]['agreement_id'])->toBe($this->agreement->id)
            ->and($data['skipped'])->toBe([
                ['id' => $already['id'], 'reason' => 'already'],
                ['id' => $changed['id'], 'reason' => 'changed'],
                ['id' => $deleted['id'], 'reason' => 'gone'],
                ['id' => $inTrash['id'], 'reason' => 'gone'],
                ['id' => $unknown, 'reason' => 'gone'],
            ]);

        expect(AgreementPayment::find($changed['id'])->confirmed_at)->toBeNull();

        // One batch for the whole tap, so the timeline can show it as one line.
        $batch = Activity::query()->where('event', 'payment_confirmed')->latest('id')->take(2)->pluck('batch_uuid')->unique();
        expect($batch)->toHaveCount(1)->and($batch->first())->not->toBeNull();
    });

    it('validates the list', function (array $body, string $field) {
        $this->actingAs($this->owner)->postJson('/api/v1/payments/confirm', $body)
            ->assertUnprocessable()->assertJsonValidationErrors([$field]);
    })->with([
        'nothing' => [[], 'items'],
        'empty' => [['items' => []], 'items'],
        'over 100' => [['items' => array_map(fn () => ['id' => (string) Str::uuid(), 'version' => 'v'], range(1, 101))], 'items'],
        'bad id' => [['items' => [['id' => 'abc', 'version' => 'v']]], 'items.0.id'],
        'twice' => [['items' => [['id' => $id = (string) Str::uuid(), 'version' => 'v'], ['id' => $id, 'version' => 'v']]], 'items.0.id'],
        'no version' => [['items' => [['id' => (string) Str::uuid()]]], 'items.0.version'],
    ]);
});

describe('changing a confirmed payment', function () {
    it('is closed to staff: no edit, delete or slip removal', function () {
        $payment = cpPay($this->agreement, 50, ['slips' => [UploadedFile::fake()->image('aba.jpg')]]);
        $payment = cpConfirm($payment);
        $slip = $payment['slips'][0]['id'];

        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")
            ->assertOk()
            ->assertJsonPath('data.0.can', ['update' => false, 'delete' => false, 'add_slip' => true, 'remove_slip' => false, 'confirm' => false, 'unconfirm' => false]);

        $message = 'The owner has confirmed this payment, so only the owner can change it.';
        $this->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 60, 'paid_on' => '2026-12-11'])->assertForbidden()->assertJsonPath('message', $message);
        $this->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 50, 'paid_on' => '2026-12-11', 'note' => 'only a note'])->assertForbidden();
        $this->deleteJson("/api/v1/payments/{$payment['id']}")->assertForbidden();
        $this->deleteJson("/api/v1/payments/{$payment['id']}/slips/{$slip}")->assertForbidden();
        $this->deleteJson("/api/v1/payments/{$payment['id']}/slip")->assertForbidden();
        $this->post("/api/v1/payments/{$payment['id']}/slip", ['slip' => UploadedFile::fake()->image('b.png')], ['Accept' => 'application/json'])->assertForbidden();

        // Adding proof is fine.
        $this->post("/api/v1/payments/{$payment['id']}/slips", ['slips' => [UploadedFile::fake()->image('more.png')]], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonCount(2, 'data.slips')->assertJsonPath('data.confirmed_by.name', 'Chi');

        $fresh = AgreementPayment::find($payment['id']);
        expect($fresh->amount_cents)->toBe(5000)->and($fresh->trashed())->toBeFalse()->and($fresh->slips()->count())->toBe(2);
    });

    it('stays open to staff while the payment is not confirmed', function () {
        $payment = cpPay($this->agreement);

        $this->actingAs($this->staff)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 70, 'paid_on' => '2026-12-11'])
            ->assertOk()->assertJsonPath('data.can.update', true)->assertJsonPath('data.can.confirm', false);
        $this->deleteJson("/api/v1/payments/{$payment['id']}")->assertOk();
        $this->postJson("/api/v1/payments/{$payment['id']}/restore")->assertOk();
    });

    it('puts it back to "to confirm" when the owner changes what was checked', function (array $change) {
        $payment = cpConfirm(cpPay($this->agreement, 50, ['method' => 'aba']));

        $this->actingAs($this->owner)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 50, 'paid_on' => '2026-12-11', 'method' => 'aba', ...$change])
            ->assertOk()
            ->assertJsonPath('data.confirmed_at', null)
            ->assertJsonPath('data.can.confirm', true);

        $log = Activity::query()->where('event', 'payment_updated')->sole();
        expect($log->properties['confirmation_cleared'])->toBeTrue();
    })->with([
        'amount' => [['amount' => 55]],
        'date' => [['paid_on' => '2026-12-10']],
        'method' => [['method' => 'cash']],
        'other method text' => [['method' => 'other', 'method_other' => 'Bakong']],
        'riel' => [['currency' => 'KHR', 'amount_khr' => 205000, 'khr_rate' => 4100]],
    ]);

    it('keeps it confirmed for a note change, or when the owner says the new details are checked', function () {
        $payment = cpConfirm(cpPay($this->agreement, 50));

        $this->actingAs($this->owner)->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 50, 'paid_on' => '2026-12-11', 'note' => 'Paid by sister'])
            ->assertOk()->assertJsonPath('data.confirmed_by.name', 'Chi');

        $this->putJson("/api/v1/payments/{$payment['id']}", ['amount' => 80, 'paid_on' => '2026-12-11', 'keep_confirmed' => true])
            ->assertOk()->assertJsonPath('data.amount_cents', 8000)->assertJsonPath('data.confirmed_by.name', 'Chi');

        expect(Activity::query()->where('event', 'payment_updated')->get()->pluck('properties')->pluck('confirmation_cleared')->filter()->all())->toBe([]);
    });

    it('lets the owner delete it, and Undo brings it back confirmed; staff cannot undo it', function () {
        $payment = cpConfirm(cpPay($this->agreement));

        $this->actingAs($this->owner)->deleteJson("/api/v1/payments/{$payment['id']}")->assertOk();
        $this->actingAs($this->staff)->postJson("/api/v1/payments/{$payment['id']}/restore")->assertForbidden();
        $this->actingAs($this->owner)->postJson("/api/v1/payments/{$payment['id']}/restore")
            ->assertOk()->assertJsonPath('data.confirmed_by.name', 'Chi');
    });
});

describe('recording as confirmed', function () {
    it('lets the owner record a payment already checked', function () {
        $payment = cpPay($this->agreement, 50, ['confirmed' => true], $this->owner);

        expect($payment['confirmed_by']['name'])->toBe('Chi');
        $log = Activity::query()->where('event', 'payment_recorded')->sole();
        expect($log->properties['confirmed'])->toBeTrue()->and(cpEvents($this->agreement))->toBe(['payment_recorded']);
    });

    it('ignores it for staff', function () {
        $payment = cpPay($this->agreement, 50, ['confirmed' => true]);

        expect($payment['confirmed_at'])->toBeNull();
        expect(Activity::query()->where('event', 'payment_recorded')->sole()->properties->has('confirmed'))->toBeFalse();
    });

    it('works for the first payment in the approve dialog', function () {
        $draft = Agreement::factory()->create(['total_price_cents' => 50000]);

        $this->actingAs($this->owner)->postJson("/api/v1/agreements/{$draft->id}/approve", [
            'consent' => true,
            'first_payment' => ['id' => $id = (string) Str::uuid(), 'amount' => 100, 'paid_on' => '2026-12-11', 'confirmed' => true],
        ])->assertOk();

        expect(AgreementPayment::find($id)->confirmed_by)->toBe($this->owner->id);
    });

    it('carries the confirmation over in a model swap only when every source payment was confirmed', function (bool $allConfirmed) {
        $first = cpConfirm(cpPay($this->agreement, 100));
        $second = cpPay($this->agreement, 200);
        if ($allConfirmed) {
            cpConfirm($second);
        }

        $new = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/swap", [
            'model' => 'Galaxy S26 Ultra', 'total_price' => 1100, 'consent' => true,
        ])->assertOk()->json('data');

        $carried = AgreementPayment::query()->where('agreement_id', $new['id'])->sole();
        expect($carried->amount_cents)->toBe(30000)
            ->and($carried->confirmed_at !== null)->toBe($allConfirmed)
            ->and($carried->confirmed_by)->toBe($allConfirmed ? $this->owner->id : null);
    })->with(['all confirmed' => true, 'one not confirmed' => false]);
});

describe('what each user may do', function () {
    it('offers confirm and un-confirm to the owner only', function () {
        $payment = cpPay($this->agreement);

        $this->actingAs($this->owner)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")
            ->assertJsonPath('data.0.can', ['update' => true, 'delete' => true, 'add_slip' => true, 'remove_slip' => true, 'confirm' => true, 'unconfirm' => false]);
        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")
            ->assertJsonPath('data.0.can', ['update' => true, 'delete' => true, 'add_slip' => true, 'remove_slip' => true, 'confirm' => false, 'unconfirm' => false]);

        cpConfirm($payment);
        $this->actingAs($this->owner)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")
            ->assertJsonPath('data.0.can', ['update' => true, 'delete' => true, 'add_slip' => true, 'remove_slip' => true, 'confirm' => false, 'unconfirm' => true]);
    });

    it('keeps the agreement-level payment rules (handed over: nothing changes, but it can still be confirmed)', function () {
        $payment = cpPay($this->agreement, 1000);
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/hand-over", ['handed_over_on' => '2026-12-11'])->assertOk();

        $this->actingAs($this->owner)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")
            ->assertJsonPath('data.0.can', ['update' => false, 'delete' => false, 'add_slip' => false, 'remove_slip' => false, 'confirm' => true, 'unconfirm' => false]);
        cpConfirm($payment);
    });

    it('never shows the confirmation on the buyer page', function () {
        cpConfirm(cpPay($this->agreement));
        $token = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/share")->json('data.share_token');
        auth()->guard('web')->logout();

        $payment = $this->getJson("/api/v1/public/agreements/{$token}")->assertOk()->json('data.payments.0');
        expect($payment)->not->toHaveKeys(['confirmed_at', 'confirmed_by', 'confirmed_before_checks', 'version', 'can']);
    });
});

describe('data', function () {
    it('marks payments from before the go-live day confirmed, and keeps that day\'s to confirm', function () {
        $migration = include database_path('migrations/2026_12_11_150000_add_payment_confirmation.php');
        $migration->down();

        $insert = function (string $createdAt) {
            $id = (string) Str::uuid();
            DB::table('agreement_payments')->insert([
                'id' => $id, 'agreement_id' => $this->agreement->id, 'amount_cents' => 1000, 'paid_on' => '2026-12-01',
                'created_at' => $createdAt, 'updated_at' => $createdAt,
            ]);

            return $id;
        };
        $old = $insert('2026-12-01 09:00:00.000000');
        $lastNight = $insert('2026-12-10 23:59:59.999999');
        $thisMorning = $insert('2026-12-11 00:00:00.000000');

        $migration->up();

        $rows = DB::table('agreement_payments')->get()->keyBy('id');
        expect($rows[$old]->confirmed_at)->toStartWith('2026-12-01 09:00:00')
            ->and($rows[$lastNight]->confirmed_at)->not->toBeNull()
            ->and($rows[$thisMorning]->confirmed_at)->toBeNull()
            ->and($rows[$old]->confirmed_by)->toBeNull();

        $this->actingAs($this->owner)->getJson("/api/v1/agreements/{$this->agreement->id}/payments")
            ->assertJsonPath('data.0.confirmed_before_checks', true)
            ->assertJsonPath('data.0.confirmed_by', null);
    });

    it('refuses a confirmer without a confirmation time', function () {
        $payment = cpPay($this->agreement);

        expect(fn () => DB::table('agreement_payments')->where('id', $payment['id'])->update(['confirmed_by' => $this->owner->id]))
            ->toThrow(QueryException::class);
    });

    it('exports the confirmation in the last columns of the payments CSV and in the JSON export', function () {
        cpConfirm(cpPay($this->agreement, 25));
        Carbon::setTestNow(now()->addSecond());
        cpPay($this->agreement, 30);

        $csv = $this->actingAs($this->owner)->get('/api/v1/export/payments.csv')->streamedContent();
        $lines = array_map('str_getcsv', array_filter(explode("\n", trim(substr($csv, 3)))));
        expect($lines[0])->toBe(['agreement', 'buyer_name', 'paid_on', 'amount', 'currency', 'amount_khr', 'khr_rate', 'method', 'note', 'recorded_by', 'recorded_at', 'confirmed_at', 'confirmed_by'])
            ->and($lines[1][3])->toBe('25.00')
            ->and($lines[1][11])->toStartWith('2026-12-11T10:00:00')
            ->and($lines[1][12])->toBe('Chi')
            ->and($lines[2][11])->toBe('')
            ->and($lines[2][12])->toBe('');

        $json = json_decode($this->get('/api/v1/export')->streamedContent(), true);
        $payments = collect($json['agreements'])->firstWhere('id', $this->agreement->id)['payments'];
        expect($payments[0]['confirmed_by'])->toBe($this->owner->id)->and($payments[1]['confirmed_at'])->toBeNull();
    });
});
