<?php

use App\Models\Product;
use App\Models\Receipt;
use App\Models\ReceiptItem;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

// Product sales (plan P4): the lines linked to a product, on receipts not in the Trash. A typed line
// named like a product is linked as it's saved, and past lines when a product gets that name.

beforeEach(function () {
    Storage::fake(Product::PHOTO_DISK);
    $this->travelTo('2026-12-22 10:00:00');
    $this->staff = User::factory()->create();
});

/**
 * A saved receipt with these lines: [name, quantity, price in cents, product or null].
 *
 * @param  list<array{0: string, 1?: int|float|string, 2?: int, 3?: Product|null}>  $lines
 */
function salesReceipt(array $lines, string $issuedOn = '2026-12-22', array $attributes = []): Receipt
{
    $receipt = Receipt::factory()->create(['issued_on' => $issuedOn, ...$attributes]);
    // Only these lines: not the factory's own.
    $receipt->items()->delete();
    $receipt->items()->createMany(collect($lines)->values()->map(fn (array $line, int $index) => [
        'position' => $index,
        'product_id' => ($line[3] ?? null)?->id,
        'name' => $line[0],
        'quantity' => $line[1] ?? 1,
        'unit_price_cents' => $line[2] ?? 1000,
    ])->all());

    return $receipt;
}

function salesOf($test, Product $product): array
{
    $row = collect($test->actingAs($test->staff)->getJson('/api/v1/products')->assertOk()->json('data'))->firstWhere('id', $product->id);

    return [$row['sold'], $row['sold_recent'], $row['last_sold_on']];
}

it('gives every line its name key as it is saved', function () {
    $receipt = salesReceipt([['  Clear   MagSafe CASE ']]);

    expect(ReceiptItem::query()->where('receipt_id', $receipt->id)->value('name_key'))->toBe('clear magsafe case');
});

describe('sales on the product list', function () {
    it('counts the quantity sold, the last 90 days apart, and the latest receipt date', function () {
        $case = Product::factory()->create(['name' => 'Clear case']);
        salesReceipt([['Clear case', 2, 2900, $case]], '2026-12-20');
        salesReceipt([['Clear case', 1.5, 2900, $case]], '2026-09-24'); // the 90th day back
        salesReceipt([['Clear case', 4, 2900, $case]], '2026-09-23'); // a day too old for "recent"

        expect(salesOf($this, $case))->toBe([7.5, 3.5, '2026-12-20']);
    });

    it('leaves out receipts in the Trash, and gives a product without sales none', function () {
        $case = Product::factory()->create(['name' => 'Clear case']);
        $glass = Product::factory()->create(['name' => 'Tempered glass']);
        salesReceipt([['Clear case', 3, 2900, $case]])->delete();

        expect(salesOf($this, $case))->toBe([0, 0, null])
            ->and(salesOf($this, $glass))->toBe([0, 0, null]);
    });

    it('answers a save, an edit, hide and restore with the product\'s sales', function () {
        $owner = User::factory()->owner()->create();
        $case = Product::factory()->create(['name' => 'Clear case']);
        salesReceipt([['Clear case', 2, 2900, $case]]);

        $this->actingAs($this->staff)->putJson("/api/v1/products/{$case->id}", ['name' => 'Clear case', 'price_cents' => 3100])
            ->assertOk()->assertJsonPath('data.sold', 2)->assertJsonPath('data.last_sold_on', '2026-12-22')
            ->assertJsonPath('data.last_sold_at', now()->toIso8601String());
        $this->actingAs($owner)->postJson("/api/v1/products/{$case->id}/hide")->assertOk()->assertJsonPath('data.sold', 2);
        $this->actingAs($owner)->postJson("/api/v1/products/{$case->id}/restore")->assertOk()->assertJsonPath('data.sold', 2);
    });
});

function typedReceipt(array $items): array
{
    return ['id' => (string) Str::uuid(), 'template_type' => 'standard', 'phone' => '012 345 678', 'delivery_address' => 'Phnom Penh', 'delivery_fee' => 0, 'items' => $items];
}

describe('typed lines named like a product', function () {
    it('links them as the receipt is saved, capitals and spaces aside, hidden products too', function () {
        $case = Product::factory()->create(['name' => 'Clear case']);
        $old = Product::factory()->create(['name' => 'iPhone 13', 'hidden_at' => now()]);

        $this->actingAs($this->staff)
            ->postJson('/api/v1/receipts', typedReceipt([
                ['name' => 'clear  CASE', 'quantity' => 1, 'unit_price' => 25],
                ['name' => 'iPhone 13', 'quantity' => 1, 'unit_price' => 400],
                ['name' => 'Screen fitting', 'quantity' => 1, 'unit_price' => 2],
            ]))
            ->assertCreated()
            ->assertJsonPath('data.items.0.product_id', $case->id)
            ->assertJsonPath('data.items.0.name', 'clear  CASE')
            ->assertJsonPath('data.items.0.unit_price_cents', 2500)
            ->assertJsonPath('data.items.1.product_id', $old->id)
            ->assertJsonPath('data.items.2.product_id', null);
    });

    it('keeps the product a line was tapped from, even when its name is another product\'s', function () {
        $case = Product::factory()->create(['name' => 'Clear case']);
        $glass = Product::factory()->create(['name' => 'Tempered glass']);

        $this->actingAs($this->staff)
            ->postJson('/api/v1/receipts', typedReceipt([['product_id' => $case->id, 'name' => 'Tempered glass', 'quantity' => 1, 'unit_price' => 25]]))
            ->assertCreated()
            ->assertJsonPath('data.items.0.product_id', $case->id);
        expect(salesOf($this, $glass)[0])->toBe(0);
    });

    it('links them when old receipts are imported from the browser', function () {
        $case = Product::factory()->create(['name' => 'Case']);

        $this->actingAs($this->staff)->postJson('/api/v1/import/receipts', ['receipts' => [[
            'id' => '7c1d1f0e-5a7b-4c55-9f4e-0d2f6a1b2c3d',
            'receiptNumber' => 'ChiOuy-20261120',
            'receiptDate' => 'Nov 20, 2026',
            'products' => [['name' => 'case', 'quantity' => '2', 'unitPrice' => '12.5'], ['name' => 'iPhone 15', 'quantity' => '1', 'unitPrice' => '799']],
            'customerInfo' => ['phoneNumber' => '012 345 678', 'deliveryAddress' => 'Phnom Penh', 'deliveryFee' => '0'],
            'createdAt' => '2026-11-20T03:00:00.000Z',
        ]]])->assertOk()->assertJsonPath('data.imported', 1);

        expect(ReceiptItem::query()->orderBy('position')->pluck('product_id')->all())->toBe([$case->id, null])
            ->and(salesOf($this, $case))->toBe([2, 2, '2026-11-20']);
    });
});

describe('a product that gets a name takes its past sales', function () {
    it('links the past lines of a new product\'s name', function () {
        salesReceipt([['Clear case', 2], ['tempered glass', 1]], '2026-12-01');
        salesReceipt([['clear CASE', 1]], '2026-12-10');
        salesReceipt([['Clear case', 5]], '2026-12-11')->delete();

        $id = $this->actingAs($this->staff)
            ->post('/api/v1/products', [
                'name' => 'Clear case', 'price_cents' => 2900, 'photo' => UploadedFile::fake()->image('case.jpg', 400, 400),
            ], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('data.sold', 3)
            ->assertJsonPath('data.last_sold_on', '2026-12-10')
            ->json('data.id');

        // The receipt in the Trash is linked too: it counts again if it's restored.
        expect(ReceiptItem::query()->where('product_id', $id)->count())->toBe(3)
            ->and(ReceiptItem::query()->where('name', 'tempered glass')->value('product_id'))->toBeNull();
    });

    it('links the past lines of a new name, and keeps the lines already linked', function () {
        $case = Product::factory()->create(['name' => 'Case']);
        salesReceipt([['Case', 2, 1000, $case]]);
        salesReceipt([['Clear case', 3]]);

        $this->actingAs($this->staff)->putJson("/api/v1/products/{$case->id}", ['name' => 'Clear case', 'price_cents' => 2900])
            ->assertOk()
            ->assertJsonPath('data.sold', 5);
    });

    it('leaves lines linked to another product where they are', function () {
        $first = Product::factory()->create(['name' => 'Case']);
        salesReceipt([['Clear case', 2, 1000, $first]]);

        $this->actingAs($this->staff)
            ->post('/api/v1/products', ['name' => 'Clear case', 'price_cents' => 2900, 'photo' => UploadedFile::fake()->image('case.jpg')], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('data.sold', 0);
        expect(salesOf($this, $first)[0])->toBe(2);
    });
});
