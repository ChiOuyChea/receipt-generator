<?php

use App\Models\Receipt;
use App\Models\ShopSetting;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

function receiptPayload(array $overrides = []): array
{
    return array_replace_recursive([
        'id' => (string) Str::uuid(),
        'template_type' => 'standard',
        'customer_name' => 'សុខា លឹម',
        'phone' => '012 345 678',
        'delivery_address' => 'ភ្នំពេញ ទួលគោក',
        'delivery_service' => 'vireakbutham',
        'delivery_fee' => 2,
        'discount' => 0,
        'fixed_total' => null,
        'notes' => 'Paid by ABA',
        'items' => [
            ['name' => 'iPhone 17 Pro Max', 'quantity' => 1, 'unit_price' => 1199],
            ['name' => 'Case', 'quantity' => 2, 'unit_price' => 12.5],
        ],
    ], $overrides);
}

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create();
});

afterEach(fn () => Carbon::setTestNow());

it('numbers the first receipt of the day as today and later ones -2, -3', function () {
    $this->actingAs($this->staff);

    $numbers = collect(range(1, 3))->map(fn () => $this->postJson('/api/v1/receipts', receiptPayload())
        ->assertCreated()
        ->json('data.receipt_number'));

    expect($numbers->all())->toBe(['ChiOuy-20261208', 'ChiOuy-20261208-2', 'ChiOuy-20261208-3']);
});

it('starts again the next day in the shop timezone', function () {
    $this->actingAs($this->staff);
    $this->postJson('/api/v1/receipts', receiptPayload())->assertCreated();

    // 00:30 in Phnom Penh is still the 8th in UTC: the shop's day decides.
    Carbon::setTestNow(Carbon::parse('2026-12-09 00:30', 'Asia/Phnom_Penh'));

    $this->postJson('/api/v1/receipts', receiptPayload())
        ->assertCreated()
        ->assertJsonPath('data.receipt_number', 'ChiOuy-20261209')
        ->assertJsonPath('data.issued_on', '2026-12-09');
});

it('uses the receipt prefix from shop settings', function () {
    ShopSetting::current()->update(['receipt_number_prefix' => 'SHOP']);

    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', receiptPayload())
        ->assertJsonPath('data.receipt_number', 'SHOP-20261208');
});

it('previews the next number without using it', function () {
    $this->actingAs($this->staff);

    $this->getJson('/api/v1/receipts/next-number')->assertOk()->assertJsonPath('data.receipt_number', 'ChiOuy-20261208');
    $this->getJson('/api/v1/receipts/next-number')->assertJsonPath('data.receipt_number', 'ChiOuy-20261208');

    $this->postJson('/api/v1/receipts', receiptPayload())->assertJsonPath('data.receipt_number', 'ChiOuy-20261208');
    $this->getJson('/api/v1/receipts/next-number')->assertJsonPath('data.receipt_number', 'ChiOuy-20261208-2');
});

it('stores items and recalculates totals in exact cents', function () {
    $response = $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', receiptPayload(['discount' => 1.5]))
        ->assertCreated();

    $response
        ->assertJsonPath('data.subtotal_cents', 122400)
        ->assertJsonPath('data.delivery_fee_cents', 200)
        ->assertJsonPath('data.discount_cents', 150)
        ->assertJsonPath('data.final_total_cents', 122450)
        ->assertJsonPath('data.total_quantity', 3)
        ->assertJsonPath('data.origin', 'app')
        ->assertJsonPath('data.created_by.name', $this->staff->name)
        ->assertJsonPath('data.items.1', [
            'product_id' => null, 'name' => 'Case', 'quantity' => 2, 'unit_price_cents' => 1250,
            'warranty_value' => null, 'warranty_unit' => null, 'warranty_ends_on' => null,
        ]);
});

it('uses a fixed total when one is given', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', receiptPayload(['fixed_total' => 1150]))
        ->assertJsonPath('data.fixed_total_cents', 115000)
        ->assertJsonPath('data.final_total_cents', 115000);
});

it('handles decimal quantities and sub-cent prices without float drift', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', receiptPayload([
            'delivery_fee' => 0,
            'items' => [['name' => 'A', 'quantity' => 3, 'unit_price' => 0.1], ['name' => 'B', 'quantity' => 1.5, 'unit_price' => 0.2]],
        ]))
        ->assertJsonPath('data.subtotal_cents', 60)
        ->assertJsonPath('data.final_total_cents', 60);
});

it('saves a retried request once and returns the same number', function () {
    $this->actingAs($this->staff);
    $payload = receiptPayload();

    $first = $this->postJson('/api/v1/receipts', $payload)->assertCreated();
    $retry = $this->postJson('/api/v1/receipts', $payload)->assertOk();

    expect($retry->json('data.receipt_number'))->toBe($first->json('data.receipt_number'))
        ->and(Receipt::count())->toBe(1);
    $this->getJson('/api/v1/receipts/next-number')->assertJsonPath('data.receipt_number', 'ChiOuy-20261208-2');
});

it('keeps the number printed on a receipt made offline', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', receiptPayload(['client_number' => 'ChiOuy-20261207-4', 'issued_on' => '2026-12-07']))
        ->assertCreated()
        ->assertJsonPath('data.receipt_number', 'ChiOuy-20261207-4')
        ->assertJsonPath('data.issued_on', '2026-12-07')
        ->assertJsonPath('data.origin', 'offline');

    // Offline receipts don't use up today's numbers.
    $this->getJson('/api/v1/receipts/next-number')->assertJsonPath('data.receipt_number', 'ChiOuy-20261208');
});

it('accepts what the receipt page accepts and rejects the rest', function (Closure $change, string $field) {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', $change(receiptPayload()))
        ->assertUnprocessable()
        ->assertJsonValidationErrors([$field]);
})->with([
    'missing phone' => [fn ($p) => [...$p, 'phone' => ''], 'phone'],
    'missing address' => [fn ($p) => [...$p, 'delivery_address' => '  '], 'delivery_address'],
    'negative delivery fee' => [fn ($p) => [...$p, 'delivery_fee' => -1], 'delivery_fee'],
    'negative discount' => [fn ($p) => [...$p, 'discount' => -1], 'discount'],
    'no products' => [fn ($p) => [...$p, 'items' => []], 'items'],
    'product without a name' => [fn ($p) => array_replace_recursive($p, ['items' => [0 => ['name' => '']]]), 'items.0.name'],
    'zero quantity' => [fn ($p) => array_replace_recursive($p, ['items' => [0 => ['quantity' => 0]]]), 'items.0.quantity'],
    'negative price' => [fn ($p) => array_replace_recursive($p, ['items' => [1 => ['unit_price' => -5]]]), 'items.1.unit_price'],
    'not a uuid' => [fn ($p) => [...$p, 'id' => 'abc'], 'id'],
    'unknown template' => [fn ($p) => [...$p, 'template_type' => 'fancy'], 'template_type'],
    'offline without a date' => [fn ($p) => [...$p, 'client_number' => 'X-1'], 'issued_on'],
]);

it('allows a zero price and an empty customer name', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', receiptPayload(['customer_name' => '', 'items' => [0 => ['unit_price' => 0]]]))
        ->assertCreated()
        ->assertJsonPath('data.customer_name', '');
});

it('lists receipts newest first, 20 at a time, for everyone signed in', function () {
    foreach (range(1, 25) as $i) {
        Receipt::factory()->create(['receipt_number' => "R-{$i}", 'created_at' => now()->subMinutes(30 - $i)]);
    }

    $first = $this->actingAs($this->staff)->getJson('/api/v1/receipts')->assertOk();
    expect($first->json('data'))->toHaveCount(20)
        ->and($first->json('data.0.receipt_number'))->toBe('R-25')
        ->and($first->json('data.0.items.0.name'))->toBe('Phone case');

    $second = $this->getJson('/api/v1/receipts?cursor='.$first->json('meta.next_cursor'))->assertOk();
    expect($second->json('data'))->toHaveCount(5)
        ->and($second->json('data.4.receipt_number'))->toBe('R-1')
        ->and($second->json('meta.next_cursor'))->toBeNull();
});

it('searches by number, customer or phone, case-insensitively', function () {
    Receipt::factory()->create(['receipt_number' => 'ChiOuy-20261201', 'customer_name' => 'Sokha Lim', 'phone' => '012 111 222']);
    Receipt::factory()->create(['receipt_number' => 'ChiOuy-20261202', 'customer_name' => 'Dara', 'phone' => '099 888 777']);
    Receipt::factory()->create(['receipt_number' => 'ChiOuy-20261203', 'customer_name' => '100% Mobile', 'phone' => '010']);

    $this->actingAs($this->staff);
    $numbers = fn (string $q) => collect($this->getJson('/api/v1/receipts?search='.urlencode($q))->json('data'))->pluck('receipt_number')->all();

    expect($numbers('sokha'))->toBe(['ChiOuy-20261201'])
        ->and($numbers('888'))->toBe(['ChiOuy-20261202'])
        ->and($numbers('20261203'))->toBe(['ChiOuy-20261203'])
        ->and($numbers('100%'))->toBe(['ChiOuy-20261203'])
        ->and($numbers('nobody'))->toBe([]);
});

it('shows one receipt and 404s for unknown or malformed ids', function () {
    $receipt = Receipt::factory()->create();
    $this->actingAs($this->staff);

    $this->getJson("/api/v1/receipts/{$receipt->id}")->assertOk()->assertJsonPath('data.id', $receipt->id);
    $this->getJson('/api/v1/receipts/'.Str::uuid())->assertNotFound();
    $this->getJson('/api/v1/receipts/not-a-uuid')->assertNotFound();
});

it('lets only the owner delete, and restore for Undo', function () {
    $receipt = Receipt::factory()->create();

    $this->actingAs($this->staff)->deleteJson("/api/v1/receipts/{$receipt->id}")->assertForbidden();

    $owner = User::factory()->owner()->create();
    $this->actingAs($owner)->deleteJson("/api/v1/receipts/{$receipt->id}")->assertNoContent();
    expect($receipt->fresh()->trashed())->toBeTrue();
    $this->getJson('/api/v1/receipts')->assertJsonCount(0, 'data');

    $this->actingAs($this->staff)->postJson("/api/v1/receipts/{$receipt->id}/restore")->assertForbidden();
    $this->actingAs($owner)->postJson("/api/v1/receipts/{$receipt->id}/restore")->assertOk()->assertJsonPath('data.deleted_at', null);
    $this->getJson('/api/v1/receipts')->assertJsonCount(1, 'data');
});

it('suggests product names from past receipts, most recent first, without deleted ones', function () {
    $this->actingAs($this->staff);
    $this->postJson('/api/v1/receipts', receiptPayload(['items' => [['name' => 'Charger', 'quantity' => 1, 'unit_price' => 5]]]));
    Carbon::setTestNow(now()->addMinute());
    $this->postJson('/api/v1/receipts', receiptPayload())->assertCreated();

    $deleted = Receipt::factory()->create();
    $deleted->items()->update(['name' => 'Gone']);
    $deleted->delete();

    expect($this->getJson('/api/v1/receipts/product-names')->json('data'))->toBe(['Case', 'iPhone 17 Pro Max', 'Charger'])
        ->and($this->getJson('/api/v1/receipts/product-names?q=cha')->json('data'))->toBe(['Charger']);
});

it('requires sign-in', function (string $method, string $uri) {
    $this->json($method, $uri)->assertUnauthorized();
})->with([
    ['GET', '/api/v1/receipts'],
    ['POST', '/api/v1/receipts'],
    ['GET', '/api/v1/receipts/next-number'],
    ['GET', '/api/v1/receipts/product-names'],
    ['POST', '/api/v1/import/receipts'],
]);
