<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\User;
use Illuminate\Support\Carbon;

// Phase 7b: models used on earlier agreements, with their latest price, for filling in a new one.

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-11 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create();
});

afterEach(fn () => Carbon::setTestNow());

/** An agreement created at a given time (newest last), approved unless it's a draft. */
function usedModel(string $model, ?int $priceCents, string $createdAt, AgreementStatus $status = AgreementStatus::Active, array $extra = []): Agreement
{
    Carbon::setTestNow(Carbon::parse($createdAt, 'Asia/Phnom_Penh'));
    $agreement = Agreement::factory()->status($status)->create([
        'model' => $model,
        'total_price_cents' => $priceCents,
        'approved_on' => $status === AgreementStatus::Draft ? null : substr($createdAt, 0, 10),
        ...$extra,
    ]);
    Carbon::setTestNow(Carbon::parse('2026-12-11 10:00', 'Asia/Phnom_Penh'));

    return $agreement;
}

it('lists each model once, however it was typed, with the price of its latest approved agreement', function () {
    usedModel('Insta360 X3', 20000, '2026-11-01 09:00');
    $latest = usedModel('insta360  x3 ', 21000, '2026-12-09 09:00', extra: ['number' => 'AGR-0022']);
    usedModel(' Insta360   X3', 19900, '2026-12-10 09:00', AgreementStatus::Draft);
    usedModel('Insta360 X4', 28900, '2026-12-02 09:00', AgreementStatus::Paid);

    $rows = $this->actingAs($this->staff)->getJson('/api/v1/agreements/models')->assertOk()->json('data');

    expect($rows)->toHaveCount(2)
        // The latest use (the draft on 10 Dec) puts X3 first. It is named the way it's written
        // most often (extra spaces aside), and its price comes from AGR-0022.
        ->and($rows[0])->toBe([
            'model' => 'Insta360 X3',
            'total_price_cents' => 21000,
            'agreement_number' => 'AGR-0022',
            'used_on' => '2026-12-09',
            'uses' => 3,
        ])
        ->and($rows[1])->toMatchArray(['model' => 'Insta360 X4', 'total_price_cents' => 28900, 'uses' => 1]);
    expect($latest->number)->toBe('AGR-0022');
});

it('uses a draft price only when the model has no other, and skips drafts without a price', function () {
    usedModel('DJI Osmo Pocket 3', 52000, '2026-12-05 09:00', AgreementStatus::Draft, ['number' => 'AGR-0030']);
    usedModel('Half typed', null, '2026-12-10 09:00', AgreementStatus::Draft);
    usedModel('Zero price', 0, '2026-12-10 10:00', AgreementStatus::Draft);

    $rows = $this->actingAs($this->staff)->getJson('/api/v1/agreements/models')->json('data');

    expect($rows)->toHaveCount(1)
        ->and($rows[0])->toMatchArray(['model' => 'DJI Osmo Pocket 3', 'total_price_cents' => 52000, 'agreement_number' => 'AGR-0030', 'used_on' => '2026-12-05']);
});

it('leaves out Trash and the agreement being edited', function () {
    usedModel('Gone model', 10000, '2026-12-01 09:00')->delete();
    $editing = usedModel('Being edited', 10000, '2026-12-02 09:00', AgreementStatus::Draft);
    usedModel('Kept', 10000, '2026-12-03 09:00');

    $this->actingAs($this->staff);
    expect($this->getJson('/api/v1/agreements/models')->json('data.*.model'))->toBe(['Kept', 'Being edited'])
        ->and($this->getJson('/api/v1/agreements/models?except='.$editing->id)->json('data.*.model'))->toBe(['Kept']);
});

it('searches anywhere in the name, models starting with the search first', function () {
    usedModel('GoPro Hero 13', 40000, '2026-12-09 09:00');
    usedModel('Insta360 X3', 21000, '2026-12-01 09:00');
    usedModel('Camera Insta360 bundle', 30000, '2026-12-10 09:00');
    usedModel('100%_cotton case', 500, '2026-12-08 09:00');

    $this->actingAs($this->staff);
    expect($this->getJson('/api/v1/agreements/models?search=insta')->json('data.*.model'))->toBe(['Insta360 X3', 'Camera Insta360 bundle'])
        // % and _ are plain characters, not wildcards.
        ->and($this->getJson('/api/v1/agreements/models?search=%25_')->json('data.*.model'))->toBe(['100%_cotton case'])
        ->and($this->getJson('/api/v1/agreements/models?search=nothing')->json('data'))->toBe([]);
});

it('shows the 6 most recently used models by default, and up to 20 on request', function () {
    foreach (range(1, 9) as $n) {
        usedModel("Model {$n}", 1000 * $n, sprintf('2026-12-%02d 09:00', $n));
    }

    $this->actingAs($this->staff);
    expect($this->getJson('/api/v1/agreements/models')->json('data.*.model'))->toBe(['Model 9', 'Model 8', 'Model 7', 'Model 6', 'Model 5', 'Model 4'])
        ->and($this->getJson('/api/v1/agreements/models?limit=20')->json('data'))->toHaveCount(9);
    $this->getJson('/api/v1/agreements/models?limit=21')->assertUnprocessable();
    $this->getJson('/api/v1/agreements/models?except=not-an-id')->assertUnprocessable();
});

it('needs a signed-in user', function () {
    $this->getJson('/api/v1/agreements/models')->assertUnauthorized();
});
