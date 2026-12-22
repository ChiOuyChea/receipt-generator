<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Spatie\Activitylog\Models\Activity;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create();
    $this->agreement = Agreement::factory()->create([
        'status' => AgreementStatus::Active, 'approved_on' => '2026-11-01', 'total_price_cents' => 100000,
        'model' => 'iPhone 17 Pro Max 256GB', 'buyer_name' => 'Sokha', 'buyer_phone' => '098 765 432', 'delivery_days' => 7,
    ]);
});

afterEach(fn () => Carbon::setTestNow());

function swapPaid(Agreement $agreement, int $cents): void
{
    $payment = new AgreementPayment(['amount_cents' => $cents, 'paid_on' => '2026-11-10']);
    $payment->id = (string) Str::uuid();
    $payment->agreement_id = $agreement->id;
    $payment->save();
}

function swap(Agreement $agreement, array $body = [])
{
    return test()->actingAs(test()->staff)->postJson("/api/v1/agreements/{$agreement->id}/swap", [
        'model' => 'Galaxy S26 Ultra', 'total_price' => 1100, 'consent' => true, ...$body,
    ]);
}

it('moves the buyer to a new, approved agreement and carries the money over', function () {
    swapPaid($this->agreement, 35000);

    $new = swap($this->agreement, ['note' => 'iPhone out of stock'])->assertOk()->json('data');

    expect($new)->toMatchArray([
        'status' => 'active',
        'model' => 'Galaxy S26 Ultra',
        'title' => 'Galaxy S26 Ultra',
        'total_price_cents' => 110000,
        'total_paid_cents' => 35000,
        'remaining_cents' => 75000,
        'buyer_name' => 'Sokha',
        'approved_on' => '2026-12-08',
        'delivery_days' => 7,
    ])->and($new['swapped_from']['number'])->toBe($this->agreement->number)
        ->and($new['number'])->not->toBe($this->agreement->number);

    $old = $this->agreement->fresh();
    expect($old->status)->toBe(AgreementStatus::Swapped)
        ->and($old->close_reason)->toBe('swapped')
        ->and($old->swapped_to_id)->toBe($new['id'])
        ->and($old->refund_amount_cents)->toBeNull();

    $carried = AgreementPayment::query()->where('agreement_id', $new['id'])->sole();
    expect($carried->amount_cents)->toBe(35000)->and($carried->note)->toBe("Carried over from {$this->agreement->number} (model swap).");
    expect(Activity::query()->where('subject_id', $this->agreement->id)->latest('id')->first()->event)->toBe('swapped_to');
});

it('records the difference as refunded when the new model costs less than what was paid', function () {
    swapPaid($this->agreement, 60000);

    $new = swap($this->agreement, ['total_price' => 500, 'refund_method' => 'aba'])->assertOk()->json('data');

    expect($new['status'])->toBe('paid')
        ->and($new['total_paid_cents'])->toBe(50000);
    expect($this->agreement->fresh())
        ->refund_amount_cents->toBe(10000)
        ->refund_method->toBe('aba');
});

it('works with nothing paid yet', function () {
    $new = swap($this->agreement)->assertOk()->json('data');
    expect($new['payment_count'])->toBe(0)->and($new['status'])->toBe('active');
});

it('needs the new model, a price and the buyer agreeing', function (array $body, string $field) {
    swap($this->agreement, $body)->assertUnprocessable()->assertJsonValidationErrors([$field]);
})->with([
    'no model' => [['model' => ''], 'model'],
    'no price' => [['total_price' => null], 'total_price'],
    'not agreed' => [['consent' => false], 'consent'],
]);

it('only swaps active or paid agreements that are not handed over', function () {
    $draft = Agreement::factory()->create();
    swap($draft)->assertUnprocessable()->assertJsonValidationErrors(['status']);

    $delivered = Agreement::factory()->create(['status' => AgreementStatus::Paid, 'approved_on' => '2026-11-01', 'handed_over_on' => '2026-12-01']);
    swap($delivered)->assertUnprocessable()->assertJsonValidationErrors(['status']);
});

it('cannot reopen a swapped agreement', function () {
    swap($this->agreement)->assertOk();

    $this->getJson("/api/v1/agreements/{$this->agreement->id}")
        ->assertJsonPath('data.status', 'swapped')
        ->assertJsonPath('data.can.reopen', false)
        ->assertJsonPath('data.can.swap', false)
        ->assertJsonPath('data.swapped_to.number', Agreement::query()->where('swapped_from_id', $this->agreement->id)->value('number'));
    $this->postJson("/api/v1/agreements/{$this->agreement->id}/reopen", ['reason' => 'undo'])->assertUnprocessable()->assertJsonValidationErrors(['status']);
});

it('lists swapped agreements as closed', function () {
    swap($this->agreement)->assertOk();
    $this->getJson('/api/v1/agreements/summary')->assertJsonPath('data.counts.closed', 1)->assertJsonPath('data.counts.active', 1);
});
