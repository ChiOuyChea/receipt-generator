<?php

use App\Models\Receipt;
use App\Models\User;
use Illuminate\Support\Carbon;

// Entries exactly as the old app saved them in localStorage ("receipt-pdf-history").
function legacyEntry(array $overrides = []): array
{
    return array_replace_recursive([
        'id' => '7c1d1f0e-5a7b-4c55-9f4e-0d2f6a1b2c3d',
        'receiptNumber' => 'ChiOuy-20261120',
        'receiptDate' => 'Nov 20, 2026',
        'products' => [
            ['id' => 'p1', 'name' => 'iPhone 15', 'quantity' => '1', 'unitPrice' => '799'],
            ['id' => 'p2', 'name' => 'Case', 'quantity' => '2', 'unitPrice' => '12.5'],
        ],
        'customerInfo' => [
            'customerName' => 'Sokha',
            'phoneNumber' => '012 345 678',
            'deliveryAddress' => 'Phnom Penh',
            'deliveryFee' => '2',
            'discount' => '0',
            'fixedTotalPrice' => '',
            'deliveryService' => 'jalat',
            'deliveryServiceCustom' => '',
            'notes' => '',
        ],
        'totals' => ['finalTotal' => 826],
        'templateType' => 'elderly',
        'createdAt' => '2026-11-20T03:15:00.000Z',
    ], $overrides);
}

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    $this->user = User::factory()->owner()->create();
});

afterEach(fn () => Carbon::setTestNow());

it('imports old receipts with their number, date, items and totals', function () {
    $this->actingAs($this->user)
        ->postJson('/api/v1/import/receipts', ['receipts' => [legacyEntry()]])
        ->assertOk()
        ->assertExactJson(['data' => ['imported' => 1, 'skipped' => 0, 'failed' => []]]);

    $receipt = Receipt::query()->with('items')->sole();
    expect($receipt)
        ->receipt_number->toBe('ChiOuy-20261120')
        ->issued_on->toDateString()->toBe('2026-11-20')
        ->template_type->toBe('elderly')
        ->origin->toBe('legacy_import')
        ->legacy_client_id->toBe('7c1d1f0e-5a7b-4c55-9f4e-0d2f6a1b2c3d')
        ->created_by->toBe($this->user->id)
        ->subtotal_cents->toBe(82400)
        ->final_total_cents->toBe(82600)
        ->delivery_service->toBe('jalat')
        ->and($receipt->created_at->toIso8601ZuluString())->toBe('2026-11-20T03:15:00Z')
        ->and($receipt->items->pluck('name')->all())->toBe(['iPhone 15', 'Case']);
});

it('is safe to run twice', function () {
    $this->actingAs($this->user);
    $batch = ['receipts' => [legacyEntry(), legacyEntry(['id' => 'second', 'receiptNumber' => 'ChiOuy-20261121'])]];

    $this->postJson('/api/v1/import/receipts', $batch)->assertJsonPath('data.imported', 2);
    $this->postJson('/api/v1/import/receipts', $batch)
        ->assertJsonPath('data.imported', 0)
        ->assertJsonPath('data.skipped', 2);

    expect(Receipt::count())->toBe(2);
});

it('reports bad entries and still imports the rest', function () {
    $this->actingAs($this->user)
        ->postJson('/api/v1/import/receipts', ['receipts' => [
            legacyEntry(['id' => '']),
            legacyEntry(['id' => 'no-number', 'receiptNumber' => '']),
            legacyEntry(['id' => 'good']),
        ]])
        ->assertJsonPath('data.imported', 1)
        ->assertJsonCount(2, 'data.failed');
});

it('tolerates odd old data', function () {
    $this->actingAs($this->user)->postJson('/api/v1/import/receipts', ['receipts' => [legacyEntry([
        'receiptDate' => 'not a date',
        'templateType' => null,
        'products' => [['name' => 'Odd', 'quantity' => 'abc', 'unitPrice' => '-3']],
        'customerInfo' => ['deliveryFee' => '-2', 'discount' => 'x', 'fixedTotalPrice' => '100'],
    ])]])->assertJsonPath('data.imported', 1);

    $receipt = Receipt::query()->sole();
    expect($receipt)
        ->issued_on->toDateString()->toBe('2026-11-20') // from createdAt, in Phnom Penh time
        ->template_type->toBe('standard')
        ->delivery_fee_cents->toBe(0)
        ->fixed_total_cents->toBe(10000)
        ->final_total_cents->toBe(10000);
});

it('keeps duplicate numbers from old history and does not use up today\'s numbers', function () {
    $this->actingAs($this->user)->postJson('/api/v1/import/receipts', ['receipts' => [
        legacyEntry(['id' => 'a', 'receiptNumber' => 'ChiOuy-20261208']),
        legacyEntry(['id' => 'b', 'receiptNumber' => 'ChiOuy-20261208']),
    ]])->assertJsonPath('data.imported', 2);

    $this->getJson('/api/v1/receipts/next-number')->assertJsonPath('data.receipt_number', 'ChiOuy-20261208');
});

it('lets staff import their own browser history too', function () {
    $this->actingAs(User::factory()->create())
        ->postJson('/api/v1/import/receipts', ['receipts' => [legacyEntry()]])
        ->assertJsonPath('data.imported', 1);
});

it('limits a batch to 200 entries', function () {
    $this->actingAs($this->user)
        ->postJson('/api/v1/import/receipts', ['receipts' => array_fill(0, 201, legacyEntry())])
        ->assertUnprocessable();
});
