<?php

use App\Models\Receipt;
use App\Models\ReceiptItem;
use App\Models\ShopSetting;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

// Product warranties on receipts (plan-warranty.md W2).

function warrantyReceipt(array $overrides = []): array
{
    return array_replace([
        'id' => (string) Str::uuid(),
        'template_type' => 'standard',
        'customer_name' => 'សុខា',
        'phone' => '012 345 678',
        'delivery_address' => 'Phnom Penh',
        'delivery_fee' => 0,
        'items' => [
            ['name' => 'iPhone 13', 'quantity' => 1, 'unit_price' => 450, 'warranty_value' => 6, 'warranty_unit' => 'month'],
            ['name' => 'Case', 'quantity' => 2, 'unit_price' => 5],
        ],
    ], $overrides);
}

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-13 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
});

afterEach(fn () => Carbon::setTestNow());

it('saves each product\'s warranty with its end date, counted from the receipt date', function () {
    $response = $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt(['warranty_terms' => "  Screen damage not covered.\nKeep this receipt.  "]))
        ->assertCreated()
        ->assertJsonPath('data.issued_on', '2026-12-13')
        ->assertJsonPath('data.warranty_terms', "Screen damage not covered.\nKeep this receipt.");

    expect($response->json('data.items'))->toBe([
        ['product_id' => null, 'name' => 'iPhone 13', 'quantity' => 1, 'unit_price_cents' => 45000, 'warranty_value' => 6, 'warranty_unit' => 'month', 'warranty_ends_on' => '2027-06-13'],
        ['product_id' => null, 'name' => 'Case', 'quantity' => 2, 'unit_price_cents' => 500, 'warranty_value' => null, 'warranty_unit' => null, 'warranty_ends_on' => null],
    ]);

    $item = ReceiptItem::query()->where('name', 'iPhone 13')->sole();
    expect($item->warranty_ends_on->toDateString())->toBe('2027-06-13');

    // Shown the same way afterwards.
    $this->getJson('/api/v1/receipts/'.$response->json('data.id'))
        ->assertOk()
        ->assertJsonPath('data.items.0.warranty_ends_on', '2027-06-13')
        ->assertJsonPath('data.warranty_terms', "Screen damage not covered.\nKeep this receipt.");
});

it('accepts the count as text, as the receipt page keeps it', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt(['items' => [
            ['name' => 'AirPods', 'quantity' => 1, 'unit_price' => 189, 'warranty_value' => '1', 'warranty_unit' => 'year'],
        ]]))
        ->assertCreated()
        ->assertJsonPath('data.items.0.warranty_value', 1)
        ->assertJsonPath('data.items.0.warranty_ends_on', '2027-12-13');
});

it('uses the shop\'s day for the end date, not UTC', function () {
    // 00:30 on the 14th in Phnom Penh is still the 13th in UTC.
    Carbon::setTestNow(Carbon::parse('2026-12-14 00:30', 'Asia/Phnom_Penh'));

    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt())
        ->assertCreated()
        ->assertJsonPath('data.issued_on', '2026-12-14')
        ->assertJsonPath('data.items.0.warranty_ends_on', '2027-06-14');
});

it('counts a receipt made offline from the date printed on it', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt([
            'client_number' => 'ChiOuy-20270131',
            'issued_on' => '2027-01-31',
            'items' => [['name' => 'iPhone 13', 'quantity' => 1, 'unit_price' => 450, 'warranty_value' => 1, 'warranty_unit' => 'month']],
        ]))
        ->assertCreated()
        ->assertJsonPath('data.receipt_number', 'ChiOuy-20270131')
        ->assertJsonPath('data.items.0.warranty_ends_on', '2027-02-28');
});

it('saves a retried request once, keeping the first warranty', function () {
    $this->actingAs($this->staff);
    $payload = warrantyReceipt();

    $first = $this->postJson('/api/v1/receipts', $payload)->assertCreated();
    $payload['items'][0]['warranty_value'] = 3;
    $this->postJson('/api/v1/receipts', $payload)
        ->assertOk()
        ->assertJsonPath('data.receipt_number', $first->json('data.receipt_number'))
        ->assertJsonPath('data.items.0.warranty_value', 6);

    expect(Receipt::query()->count())->toBe(1)
        ->and(ReceiptItem::query()->count())->toBe(2);
});

it('keeps the conditions only when a product has a warranty', function (array $items, mixed $terms, string $saved) {
    $response = $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt(['items' => $items, 'warranty_terms' => $terms]))
        ->assertCreated()
        ->assertJsonPath('data.warranty_terms', $saved);

    expect(Receipt::query()->find($response->json('data.id'))->warranty_terms)->toBe($saved === '' ? null : $saved);
})->with([
    'no warranty' => [[['name' => 'Case', 'quantity' => 1, 'unit_price' => 5]], 'Keep this receipt.', ''],
    'blank' => [[['name' => 'iPhone', 'quantity' => 1, 'unit_price' => 5, 'warranty_value' => 7, 'warranty_unit' => 'day']], "  \n ", ''],
    'none sent' => [[['name' => 'iPhone', 'quantity' => 1, 'unit_price' => 5, 'warranty_value' => 7, 'warranty_unit' => 'day']], null, ''],
    'with a warranty' => [[['name' => 'iPhone', 'quantity' => 1, 'unit_price' => 5, 'warranty_value' => 7, 'warranty_unit' => 'day']], 'Keep this receipt.', 'Keep this receipt.'],
]);

it('accepts what the receipt page accepts and rejects the rest', function (array $warranty, ?string $field) {
    $payload = warrantyReceipt(['items' => [['name' => 'iPhone', 'quantity' => 1, 'unit_price' => 450, ...$warranty]]]);
    $response = $this->actingAs($this->staff)->postJson('/api/v1/receipts', $payload);

    $field === null ? $response->assertCreated() : $response->assertUnprocessable()->assertJsonValidationErrors([$field]);
})->with([
    'none' => [[], null],
    'both null' => [['warranty_value' => null, 'warranty_unit' => null], null],
    '365 days' => [['warranty_value' => 365, 'warranty_unit' => 'day'], null],
    '60 months' => [['warranty_value' => 60, 'warranty_unit' => 'month'], null],
    '10 years' => [['warranty_value' => 10, 'warranty_unit' => 'year'], null],
    '366 days' => [['warranty_value' => 366, 'warranty_unit' => 'day'], 'items.0.warranty_value'],
    '61 months' => [['warranty_value' => 61, 'warranty_unit' => 'month'], 'items.0.warranty_value'],
    '11 years' => [['warranty_value' => 11, 'warranty_unit' => 'year'], 'items.0.warranty_value'],
    'zero' => [['warranty_value' => 0, 'warranty_unit' => 'month'], 'items.0.warranty_value'],
    'a fraction' => [['warranty_value' => 1.5, 'warranty_unit' => 'month'], 'items.0.warranty_value'],
    'text' => [['warranty_value' => 'six', 'warranty_unit' => 'month'], 'items.0.warranty_value'],
    'weeks' => [['warranty_value' => 2, 'warranty_unit' => 'week'], 'items.0.warranty_unit'],
    'a count with no unit' => [['warranty_value' => 6], 'items.0.warranty_unit'],
    'a unit with no count' => [['warranty_unit' => 'month'], 'items.0.warranty_value'],
    'a null count' => [['warranty_value' => null, 'warranty_unit' => 'month'], 'items.0.warranty_value'],
]);

it('checks each product against its own unit', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt(['items' => [
            ['name' => 'Phone', 'quantity' => 1, 'unit_price' => 450, 'warranty_value' => 300, 'warranty_unit' => 'day'],
            ['name' => 'Case', 'quantity' => 1, 'unit_price' => 5, 'warranty_value' => 300, 'warranty_unit' => 'month'],
        ]]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['items.1.warranty_value'])
        ->assertJsonMissingValidationErrors(['items.0.warranty_value']);
});

it('limits the conditions to 1000 characters', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt(['warranty_terms' => str_repeat('ក', 1001)]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['warranty_terms']);
});

it('never stores a half-set warranty, even outside the app', function (array $columns) {
    $receipt = Receipt::query()->find(
        $this->actingAs($this->staff)->postJson('/api/v1/receipts', warrantyReceipt())->json('data.id')
    );

    expect(fn () => DB::table('receipt_items')->insert([
        'receipt_id' => $receipt->id, 'position' => 9, 'name' => 'x', 'quantity' => 1, 'unit_price_cents' => 0, ...$columns,
    ]))->toThrow(QueryException::class);
})->with([
    'no end date' => [['warranty_value' => 6, 'warranty_unit' => 'month']],
    'no unit' => [['warranty_value' => 6, 'warranty_ends_on' => '2027-06-13']],
    'out of range' => [['warranty_value' => 61, 'warranty_unit' => 'month', 'warranty_ends_on' => '2031-12-13']],
    'unknown unit' => [['warranty_value' => 2, 'warranty_unit' => 'week', 'warranty_ends_on' => '2026-12-27']],
]);

it('leaves receipts without a warranty as they were', function () {
    $this->actingAs($this->staff)
        ->postJson('/api/v1/receipts', warrantyReceipt(['items' => [['name' => 'Case', 'quantity' => 1, 'unit_price' => 5]]]))
        ->assertCreated()
        ->assertJsonPath('data.warranty_terms', '')
        ->assertJsonPath('data.items.0.warranty_value', null)
        ->assertJsonPath('data.items.0.warranty_unit', null)
        ->assertJsonPath('data.items.0.warranty_ends_on', null);
});

it('exports warranties and the conditions', function () {
    $this->actingAs($this->staff)->postJson('/api/v1/receipts', warrantyReceipt(['warranty_terms' => 'Keep this receipt.']))->assertCreated();

    $json = json_decode($this->actingAs($this->owner)->get('/api/v1/export')->assertOk()->streamedContent(), true);

    expect($json['receipts'][0]['warranty_terms'])->toBe('Keep this receipt.')
        ->and($json['receipts'][0]['items'][0])->toMatchArray(['warranty_value' => 6, 'warranty_unit' => 'month', 'warranty_ends_on' => '2027-06-13'])
        ->and($json['receipts'][0]['items'][1])->toMatchArray(['warranty_value' => null, 'warranty_unit' => null, 'warranty_ends_on' => null])
        ->and($json['shop'])->toHaveKey('warranty_terms');
});

describe('importing browser history', function () {
    function warrantyLegacyEntry(array $overrides = []): array
    {
        return array_replace([
            'id' => 'b7f9a0c2-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
            'receiptNumber' => 'ChiOuy-20261201',
            'receiptDate' => 'Dec 01, 2026',
            'issuedOn' => '2026-12-01',
            'warrantyTerms' => 'Keep this receipt.',
            'products' => [
                ['id' => 'p1', 'name' => 'iPhone 13', 'quantity' => '1', 'unitPrice' => '450', 'warranty' => ['value' => '3', 'unit' => 'month']],
                ['id' => 'p2', 'name' => 'Case', 'quantity' => '1', 'unitPrice' => '5', 'warranty' => null],
            ],
            'customerInfo' => ['customerName' => 'Sokha', 'phoneNumber' => '012 345 678', 'deliveryAddress' => 'Phnom Penh', 'deliveryFee' => '0'],
            'templateType' => 'standard',
            'createdAt' => '2026-12-01T03:15:00.000Z',
        ], $overrides);
    }

    it('keeps warranties, their end dates and the conditions', function () {
        $this->actingAs($this->owner)
            ->postJson('/api/v1/import/receipts', ['receipts' => [warrantyLegacyEntry()]])
            ->assertOk()
            ->assertJsonPath('data.imported', 1);

        $receipt = Receipt::query()->with('items')->sole();
        expect($receipt->issued_on->toDateString())->toBe('2026-12-01')
            ->and($receipt->warranty_terms)->toBe('Keep this receipt.')
            ->and($receipt->items[0]->only(['warranty_value', 'warranty_unit']))->toBe(['warranty_value' => 3, 'warranty_unit' => 'month'])
            ->and($receipt->items[0]->warranty_ends_on->toDateString())->toBe('2027-03-01')
            ->and($receipt->items[1]->warranty_value)->toBeNull();
    });

    it('drops a warranty that isn\'t valid, not the receipt', function (mixed $warranty) {
        $this->actingAs($this->owner)
            ->postJson('/api/v1/import/receipts', ['receipts' => [warrantyLegacyEntry(['products' => [
                ['id' => 'p1', 'name' => 'iPhone 13', 'quantity' => '1', 'unitPrice' => '450', 'warranty' => $warranty],
            ]])]])
            ->assertOk()
            ->assertJsonPath('data.imported', 1);

        $receipt = Receipt::query()->with('items')->sole();
        expect($receipt->items[0]->only(['warranty_value', 'warranty_unit', 'warranty_ends_on']))
            ->toBe(['warranty_value' => null, 'warranty_unit' => null, 'warranty_ends_on' => null])
            // With no warranty left, the conditions were never printed.
            ->and($receipt->warranty_terms)->toBeNull();
    })->with([
        'too long' => [['value' => '99', 'unit' => 'month']],
        'empty count' => [['value' => '', 'unit' => 'month']],
        'unknown unit' => [['value' => '2', 'unit' => 'week']],
        'not an object' => ['6 months'],
    ]);

    it('falls back to the printed date when there is no issuedOn', function () {
        $entry = warrantyLegacyEntry(['receiptDate' => 'Jan 31, 2027']);
        unset($entry['issuedOn']);

        $this->actingAs($this->owner)->postJson('/api/v1/import/receipts', ['receipts' => [$entry]])->assertOk();

        expect(ReceiptItem::query()->where('name', 'iPhone 13')->sole()->warranty_ends_on->toDateString())->toBe('2027-04-30');
    });
});

describe('the shop\'s warranty conditions', function () {
    it('lets only the owner set them, keeping line breaks', function () {
        $terms = "Covers factory defects only.\nNot water, drop or screen damage.";

        $this->actingAs($this->staff)->putJson('/api/v1/shop', ['warranty_terms' => $terms])->assertForbidden();

        $this->actingAs($this->owner)
            ->putJson('/api/v1/shop', ['warranty_terms' => "  {$terms}  "])
            ->assertOk()
            ->assertJsonPath('data.warranty_terms', $terms);

        $this->actingAs($this->staff)->getJson('/api/v1/shop')->assertOk()->assertJsonPath('data.warranty_terms', $terms);
    });

    it('keeps them when other shop info changes, and clears them when sent empty', function () {
        $this->actingAs($this->owner)->putJson('/api/v1/shop', ['warranty_terms' => 'Keep this receipt.'])->assertOk();

        $this->putJson('/api/v1/shop', ['shop_name' => 'ChiOuy'])->assertOk()->assertJsonPath('data.warranty_terms', 'Keep this receipt.');
        $this->putJson('/api/v1/shop', ['warranty_terms' => ''])->assertOk()->assertJsonPath('data.warranty_terms', '');

        expect(ShopSetting::current()->warranty_terms)->toBeNull();
    });

    it('limits them to 1000 characters', function () {
        $this->actingAs($this->owner)
            ->putJson('/api/v1/shop', ['warranty_terms' => str_repeat('ក', 1001)])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['warranty_terms']);

        $this->putJson('/api/v1/shop', ['warranty_terms' => str_repeat('ក', 1000)])->assertOk();
    });

    it('leaves each saved receipt with the conditions it was sold with', function () {
        $this->actingAs($this->owner)->putJson('/api/v1/shop', ['warranty_terms' => 'Old conditions.'])->assertOk();
        $id = $this->postJson('/api/v1/receipts', warrantyReceipt(['warranty_terms' => 'Old conditions.']))->assertCreated()->json('data.id');

        $this->putJson('/api/v1/shop', ['warranty_terms' => 'New conditions.'])->assertOk();

        $this->getJson("/api/v1/receipts/{$id}")->assertOk()->assertJsonPath('data.warranty_terms', 'Old conditions.');
    });
});

// W4: auto-fill by product name, and the customer page.

// A receipt sold at a given time (as the signed-in user). Returns its id.
function sellAt(string $at, array $items): string
{
    Carbon::setTestNow(Carbon::parse($at, 'Asia/Phnom_Penh'));

    return test()->postJson('/api/v1/receipts', warrantyReceipt(['items' => $items]))->assertCreated()->json('data.id');
}

describe('the latest warranty for each product name', function () {
    it('lists the warranty of each name\'s latest sale, next to the plain list of names', function () {
        $this->actingAs($this->staff);
        sellAt('2026-12-01 09:00', [
            ['name' => 'iPhone 13', 'quantity' => 1, 'unit_price' => 450, 'warranty_value' => 3, 'warranty_unit' => 'month'],
            ['name' => 'Charger', 'quantity' => 1, 'unit_price' => 10, 'warranty_value' => 7, 'warranty_unit' => 'day'],
        ]);
        sellAt('2026-12-05 09:00', [
            ['name' => 'iPhone 13', 'quantity' => 1, 'unit_price' => 450, 'warranty_value' => 1, 'warranty_unit' => 'year'],
            // Sold again without one: the latest sale decides, so it has none now.
            ['name' => 'Charger', 'quantity' => 1, 'unit_price' => 10],
            ['name' => 'Case', 'quantity' => 1, 'unit_price' => 5],
        ]);

        $response = $this->getJson('/api/v1/receipts/product-names')->assertOk();

        expect($response->json('data'))->toBe(['Case', 'Charger', 'iPhone 13'])
            ->and($response->json('warranties'))->toBe(['iPhone 13' => ['value' => 1, 'unit' => 'year']]);
        // Narrowed with the names.
        expect($this->getJson('/api/v1/receipts/product-names?q=cha')->json('warranties'))->toBe([]);
    });

    it('leaves out receipts in Trash, and sends an empty map as {}', function () {
        $this->actingAs($this->owner);
        sellAt('2026-12-01 09:00', [['name' => 'iPhone 13', 'quantity' => 1, 'unit_price' => 450, 'warranty_value' => 3, 'warranty_unit' => 'month']]);
        $latest = sellAt('2026-12-05 09:00', [['name' => 'iPhone 13', 'quantity' => 1, 'unit_price' => 450, 'warranty_value' => 1, 'warranty_unit' => 'year']]);

        $this->deleteJson("/api/v1/receipts/{$latest}")->assertNoContent();
        expect($this->getJson('/api/v1/receipts/product-names')->json('warranties'))->toBe(['iPhone 13' => ['value' => 3, 'unit' => 'month']]);

        Receipt::query()->delete();
        expect($this->getJson('/api/v1/receipts/product-names')->getContent())->toBe('{"data":[],"warranties":{}}');
    });
});

describe('the customer page', function () {
    it('lists the products sold to the customer with a warranty, latest end first', function () {
        $this->actingAs($this->staff);
        Carbon::setTestNow(Carbon::parse('2026-01-05 10:00', 'Asia/Phnom_Penh'));
        $old = $this->postJson('/api/v1/receipts', warrantyReceipt([
            'items' => [['name' => 'AirPods Pro', 'quantity' => 1, 'unit_price' => 189, 'warranty_value' => 1, 'warranty_unit' => 'month']],
        ]))->assertCreated()->json('data');
        Carbon::setTestNow(Carbon::parse('2026-12-13 10:00', 'Asia/Phnom_Penh'));
        $new = $this->postJson('/api/v1/receipts', warrantyReceipt(['phone' => '012345678']))->assertCreated()->json('data');
        // Someone else's, and one in Trash: not listed.
        $this->postJson('/api/v1/receipts', warrantyReceipt(['phone' => '099 999 999']))->assertCreated();
        $trashed = $this->postJson('/api/v1/receipts', warrantyReceipt())->assertCreated()->json('data.id');
        Receipt::query()->whereKey($trashed)->first()->delete();

        $warranties = $this->getJson('/api/v1/customers/012345678')->assertOk()->json('data.warranties');

        expect($warranties)->toBe([
            [
                'receipt_id' => $new['id'], 'receipt_number' => $new['receipt_number'], 'issued_on' => '2026-12-13',
                'name' => 'iPhone 13', 'quantity' => 1, 'warranty_value' => 6, 'warranty_unit' => 'month', 'warranty_ends_on' => '2027-06-13',
            ],
            [
                'receipt_id' => $old['id'], 'receipt_number' => $old['receipt_number'], 'issued_on' => '2026-01-05',
                'name' => 'AirPods Pro', 'quantity' => 1, 'warranty_value' => 1, 'warranty_unit' => 'month', 'warranty_ends_on' => '2026-02-05',
            ],
        ]);
    });

    it('sends an empty list for a customer without warranties', function () {
        $this->actingAs($this->staff)->postJson('/api/v1/receipts', warrantyReceipt([
            'items' => [['name' => 'Case', 'quantity' => 1, 'unit_price' => 5]],
        ]))->assertCreated();

        $this->getJson('/api/v1/customers/012345678')->assertOk()->assertJsonPath('data.warranties', []);
    });
});
