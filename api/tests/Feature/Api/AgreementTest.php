<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\ShopSetting;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    ShopSetting::current()->update(['shop_name' => 'ChiOuy', 'shop_phone' => '017 685 141', 'default_delivery_days' => 7]);
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
});

afterEach(fn () => Carbon::setTestNow());

function complete(array $overrides = []): array
{
    return [
        'model' => 'iPhone 17 Pro Max 256GB',
        'total_price' => 1000,
        'buyer_name' => 'Sokha Lim',
        'buyer_phone' => '098 765 432',
        ...$overrides,
    ];
}

it('creates a numbered draft with seller and delivery days from shop settings', function () {
    $this->actingAs($this->staff);

    $response = $this->postJson('/api/v1/agreements', ['model' => 'Galaxy S26'])->assertCreated();

    $response->assertJsonPath('data.number', 'AGR-0001')
        ->assertJsonPath('data.status', 'draft')
        ->assertJsonPath('data.template_version', 1)
        ->assertJsonPath('data.title', 'Galaxy S26')
        ->assertJsonPath('data.title_is_custom', false)
        ->assertJsonPath('data.seller_name', 'ChiOuy')
        ->assertJsonPath('data.seller_phone', '017 685 141')
        ->assertJsonPath('data.delivery_days', 7)
        ->assertJsonPath('data.lock_version', 1)
        ->assertJsonPath('data.created_by.name', $this->staff->name)
        ->assertJsonPath('data.missing_fields', ['total_price', 'buyer_name', 'buyer_phone'])
        ->assertJsonPath('data.can.approve', false);

    $this->postJson('/api/v1/agreements', [])->assertCreated()->assertJsonPath('data.number', 'AGR-0002');
});

it('uses the agreement prefix from shop settings', function () {
    ShopSetting::current()->update(['agreement_number_prefix' => 'CHI']);
    $this->actingAs($this->staff)->postJson('/api/v1/agreements', [])->assertJsonPath('data.number', 'CHI-0001');
});

it('creates a draft only once when autosave retries with the same id', function () {
    $this->actingAs($this->staff);
    $id = (string) Str::uuid();

    $this->postJson('/api/v1/agreements', ['id' => $id, 'model' => 'A'])->assertCreated();
    $this->postJson('/api/v1/agreements', ['id' => $id, 'model' => 'A'])->assertOk()->assertJsonPath('data.number', 'AGR-0001');

    expect(Agreement::count())->toBe(1);
});

it('accepts incomplete drafts but validates what is there', function (array $payload, string $field) {
    $this->actingAs($this->staff)->postJson('/api/v1/agreements', $payload)->assertUnprocessable()->assertJsonValidationErrors([$field]);
})->with([
    'price zero' => [['total_price' => 0], 'total_price'],
    'price 3 decimals' => [['total_price' => 1.005], 'total_price'],
    'price too high' => [['total_price' => 1000001], 'total_price'],
    'delivery days 0' => [['delivery_days' => 0], 'delivery_days'],
    'delivery days 366' => [['delivery_days' => 366], 'delivery_days'],
    'long model' => [['model' => str_repeat('x', 121)], 'model'],
]);

it('saves edits, bumps the version and logs what changed', function () {
    $this->actingAs($this->staff);
    $agreement = $this->postJson('/api/v1/agreements', ['model' => 'A'])->json('data');

    $this->putJson("/api/v1/agreements/{$agreement['id']}", ['lock_version' => 1, ...complete()])
        ->assertOk()
        ->assertJsonPath('data.lock_version', 2)
        ->assertJsonPath('data.total_price_cents', 100000)
        ->assertJsonPath('data.title', 'iPhone 17 Pro Max 256GB')
        ->assertJsonPath('data.missing_fields', [])
        ->assertJsonPath('data.can.approve', true);

    $activity = $this->getJson("/api/v1/agreements/{$agreement['id']}/activity")->assertOk()->json('data');
    expect(collect($activity)->pluck('event')->all())->toBe(['updated', 'created'])
        ->and($activity[0]['properties']['changes']['model'])->toBe(['old' => 'A', 'new' => 'iPhone 17 Pro Max 256GB'])
        ->and($activity[0]['causer']['name'])->toBe($this->staff->name);
});

it('keeps a custom title when the model changes', function () {
    $this->actingAs($this->staff);
    $agreement = $this->postJson('/api/v1/agreements', ['model' => 'A', 'title' => 'Special offer', 'title_is_custom' => true])->json('data');

    $this->putJson("/api/v1/agreements/{$agreement['id']}", ['lock_version' => 1, 'model' => 'B'])
        ->assertJsonPath('data.title', 'Special offer')
        ->assertJsonPath('data.model', 'B');
});

it('does not bump the version when nothing changed', function () {
    $agreement = Agreement::factory()->create();
    $this->actingAs($this->staff)
        ->putJson("/api/v1/agreements/{$agreement->id}", ['lock_version' => 1, 'model' => $agreement->model])
        ->assertOk()
        ->assertJsonPath('data.lock_version', 1);
});

it('refuses a stale save with 409 and the current version', function () {
    $agreement = Agreement::factory()->create();
    $this->actingAs($this->staff);

    $this->putJson("/api/v1/agreements/{$agreement->id}", ['lock_version' => 1, 'buyer_name' => 'First'])->assertOk();

    $this->putJson("/api/v1/agreements/{$agreement->id}", ['lock_version' => 1, 'buyer_name' => 'Second'])
        ->assertStatus(409)
        ->assertJsonPath('data.buyer_name', 'First')
        ->assertJsonPath('data.lock_version', 2)
        ->assertJsonPath('data.updated_by.name', $this->staff->name)
        ->assertJsonStructure(['message']);
});

it('approves a complete draft and locks the terms', function () {
    $agreement = Agreement::factory()->create();
    $this->actingAs($this->staff);

    $this->postJson("/api/v1/agreements/{$agreement->id}/approve", ['approved_on' => '2026-12-07', 'consent' => true])
        ->assertOk()
        ->assertJsonPath('data.status', 'active')
        ->assertJsonPath('data.approved_on', '2026-12-07')
        ->assertJsonPath('data.approved_by.name', $this->staff->name)
        // The payment schedule (team only, never printed) stays editable while payments are expected.
        ->assertJsonPath('data.editable_fields', ['buyer_phone', 'seller_phone', 'internal_note', 'payment_every', 'payment_unit'])
        ->assertJsonPath('data.can.revert', true);

    // The price is locked now…
    $this->putJson("/api/v1/agreements/{$agreement->id}", ['lock_version' => 2, 'total_price' => 900])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['total_price' => 'This can no longer be changed: the agreement has been approved.']);

    // …but a phone correction is fine, sent along with the unchanged form, and is logged.
    $this->putJson("/api/v1/agreements/{$agreement->id}", ['lock_version' => 2, 'model' => $agreement->model, 'total_price' => 1000, 'buyer_phone' => '012 000 111'])
        ->assertOk()
        ->assertJsonPath('data.buyer_phone', '012 000 111');

    expect(collect($this->getJson("/api/v1/agreements/{$agreement->id}/activity")->json('data'))->pluck('event')->all())
        ->toBe(['corrected', 'approved']);
});

it('approves with today when no date is given', function () {
    $agreement = Agreement::factory()->create();
    $this->actingAs($this->staff)
        ->postJson("/api/v1/agreements/{$agreement->id}/approve", ['consent' => true])
        ->assertJsonPath('data.approved_on', '2026-12-08');
});

it('will not approve without consent, in the future, twice, or with missing details', function () {
    $this->actingAs($this->staff);
    $complete = Agreement::factory()->create();

    $this->postJson("/api/v1/agreements/{$complete->id}/approve", [])->assertJsonValidationErrors(['consent']);
    $this->postJson("/api/v1/agreements/{$complete->id}/approve", ['consent' => true, 'approved_on' => '2026-12-09'])
        ->assertJsonValidationErrors(['approved_on' => 'The approval date cannot be in the future.']);

    $incomplete = Agreement::factory()->create(['buyer_phone' => '123', 'seller_name' => null]);
    $this->postJson("/api/v1/agreements/{$incomplete->id}/approve", ['consent' => true])
        ->assertUnprocessable()
        ->assertJsonValidationErrors([
            'status' => 'Fill in the missing details before approving.',
            'buyer_phone' => "Add the buyer's phone number (8–20 digits).",
            'seller_name' => "Add the seller's name.",
        ]);

    $active = Agreement::factory()->active()->create();
    $this->postJson("/api/v1/agreements/{$active->id}/approve", ['consent' => true])
        ->assertJsonValidationErrors(['status' => 'Only a draft can be approved.']);
});

it('reverts an active agreement to draft', function () {
    $agreement = Agreement::factory()->active()->create();
    $this->actingAs($this->staff);

    $this->postJson("/api/v1/agreements/{$agreement->id}/revert-to-draft")
        ->assertOk()
        ->assertJsonPath('data.status', 'draft')
        ->assertJsonPath('data.approved_on', null);

    $this->postJson("/api/v1/agreements/{$agreement->id}/revert-to-draft")
        ->assertJsonValidationErrors(['status' => 'Only an active agreement can go back to draft.']);
});

it('duplicates into a new draft with a new number', function () {
    $source = Agreement::factory()->active()->create(['number' => 'AGR-0007', 'total_price_cents' => 125050]);
    $this->actingAs($this->staff);

    $copy = $this->postJson("/api/v1/agreements/{$source->id}/duplicate")
        ->assertCreated()
        ->assertJsonPath('data.status', 'draft')
        ->assertJsonPath('data.total_price_cents', 125050)
        ->assertJsonPath('data.buyer_name', $source->buyer_name)
        ->json('data');

    expect($copy['number'])->not->toBe('AGR-0007')
        ->and($this->getJson("/api/v1/agreements/{$copy['id']}/activity")->json('data.0.properties'))->toBe(['duplicated_from' => 'AGR-0007']);
});

it('lists by tab, most recently changed first, with search and counts', function () {
    Agreement::factory()->create(['buyer_name' => 'Sokha', 'updated_at' => now()->subDay()]);
    Agreement::factory()->active()->create(['buyer_name' => 'Dara', 'buyer_phone' => '012-345-678', 'model' => 'Galaxy S26']);
    Agreement::factory()->status(AgreementStatus::Cancelled)->create(['buyer_name' => 'Bopha']);
    $this->actingAs($this->staff);

    $names = fn (string $query) => collect($this->getJson('/api/v1/agreements?'.$query)->json('data'))->pluck('buyer_name')->all();

    expect($names(''))->toBe(['Bopha', 'Dara', 'Sokha'])
        ->and($names('status=draft'))->toBe(['Sokha'])
        ->and($names('status=active'))->toBe(['Dara'])
        ->and($names('status=closed'))->toBe(['Bopha'])
        ->and($names('search=galaxy'))->toBe(['Dara'])
        ->and($names('search='.urlencode('012 345')))->toBe(['Dara']);

    $this->getJson('/api/v1/agreements/summary')
        ->assertJsonPath('data.counts', ['all' => 3, 'draft' => 1, 'active' => 1, 'paid' => 0, 'closed' => 1]);
});

it('does not match phone digits when searching an agreement number', function () {
    Agreement::factory()->create(['number' => 'AGR-0001', 'buyer_phone' => '098 765 432']);
    Agreement::factory()->create(['number' => 'AGR-0002', 'buyer_phone' => '012 000 111']);

    $numbers = collect($this->actingAs($this->staff)->getJson('/api/v1/agreements?search=AGR-0001')->json('data'))->pluck('number')->all();

    expect($numbers)->toBe(['AGR-0001']);
});

it('lets only the owner delete and restore, and logs both', function () {
    $agreement = Agreement::factory()->create();

    $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.can.delete', false);
    $this->deleteJson("/api/v1/agreements/{$agreement->id}")->assertForbidden();

    $this->actingAs($this->owner)->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.can.delete', true);
    $this->deleteJson("/api/v1/agreements/{$agreement->id}")->assertNoContent();
    $this->getJson("/api/v1/agreements/{$agreement->id}")->assertNotFound();

    $this->postJson("/api/v1/agreements/{$agreement->id}/restore")->assertOk()->assertJsonPath('data.deleted_at', null);
    expect(collect($this->getJson("/api/v1/agreements/{$agreement->id}/activity")->json('data'))->pluck('event')->take(2)->all())
        ->toBe(['restored', 'deleted']);
});

it('requires sign-in and 404s for malformed ids', function () {
    $this->getJson('/api/v1/agreements')->assertUnauthorized();
    $this->actingAs($this->staff)->getJson('/api/v1/agreements/nope')->assertNotFound();
});
