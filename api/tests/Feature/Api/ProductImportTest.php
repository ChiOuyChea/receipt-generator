<?php

use App\Models\Product;
use App\Models\Receipt;
use App\Models\ReceiptItem;
use App\Models\User;
use App\Support\Warranty;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

// "Import from past receipts" (plan P4): GET /products/past-sales lists the names typed on past
// receipts; POST /products/import turns the ticked ones into products without a photo.

beforeEach(function () {
    Storage::fake(Product::PHOTO_DISK);
    $this->travelTo('2026-12-22 10:00:00');
    $this->staff = User::factory()->create();
});

/** A receipt whose lines are [name, quantity, price in cents, warranty [value, unit] or null, product]. */
function pastReceipt(array $lines, string $issuedOn = '2026-12-22', ?string $createdAt = null): Receipt
{
    $receipt = Receipt::factory()->create(['issued_on' => $issuedOn, 'created_at' => $createdAt ?? now()]);
    $receipt->items()->delete();
    $receipt->items()->createMany(collect($lines)->values()->map(fn (array $line, int $index) => [
        'position' => $index,
        'product_id' => ($line[4] ?? null)?->id,
        'name' => $line[0],
        'quantity' => $line[1] ?? 1,
        'unit_price_cents' => $line[2] ?? 1000,
        ...Warranty::columns($line[3][0] ?? null, $line[3][1] ?? null, $issuedOn),
    ])->all());

    return $receipt;
}

describe('past sales', function () {
    it('lists each name as typed, most sold first (then A to Z), with its latest price and warranty', function () {
        pastReceipt([['Tempered glass', 3, 800], ['iPhone 15 128GB', 1, 72900, [1, 'year']]], '2026-12-01');
        pastReceipt([['tempered glass', 1, 700], ['iPhone 15 128GB', 1, 69900]], '2026-12-20');
        // Made later but dated earlier (offline): the latest sale is the latest receipt date.
        pastReceipt([['iPhone 15 128GB', 1, 75000, [2, 'year']]], '2026-11-30', '2026-12-21 09:00:00');

        $this->actingAs($this->staff)->getJson('/api/v1/products/past-sales')
            ->assertOk()
            ->assertExactJson(['data' => [
                ['name' => 'iPhone 15 128GB', 'quantity' => 3, 'lines' => 3, 'last_sold_on' => '2026-12-20', 'price_cents' => 69900, 'warranty_value' => null, 'warranty_unit' => null],
                ['name' => 'Tempered glass', 'quantity' => 3, 'lines' => 1, 'last_sold_on' => '2026-12-01', 'price_cents' => 800, 'warranty_value' => null, 'warranty_unit' => null],
                ['name' => 'tempered glass', 'quantity' => 1, 'lines' => 1, 'last_sold_on' => '2026-12-20', 'price_cents' => 700, 'warranty_value' => null, 'warranty_unit' => null],
            ]]);
    });

    it('leaves out lines already linked to a product and receipts in the Trash', function () {
        $case = Product::factory()->create(['name' => 'Clear case']);
        pastReceipt([['Clear case', 2, 2900, null, $case], ['Car holder', 1, 1200]]);
        pastReceipt([['Power bank', 1, 3200]])->delete();

        $this->actingAs($this->staff)->getJson('/api/v1/products/past-sales')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.name', 'Car holder');
    });

    it('lists nothing when there are no receipts', function () {
        $this->actingAs($this->staff)->getJson('/api/v1/products/past-sales')->assertOk()->assertExactJson(['data' => []]);
    });

    it('needs a signed-in user', function () {
        $this->getJson('/api/v1/products/past-sales')->assertUnauthorized();
        $this->postJson('/api/v1/products/import', ['products' => []])->assertUnauthorized();
    });
});

describe('import', function () {
    it('adds the products without a photo and counts the past sales of every spelling', function () {
        Product::factory()->create(['name' => 'Clear case', 'category' => 'Cases']);
        pastReceipt([['Tempered glass', 3, 800], ['tempered  GLASS', 1, 700], ['iPhone15 128', 1, 72900], ['iPhone 15 128GB', 2, 72900]], '2026-12-20');

        $response = $this->actingAs($this->staff)->postJson('/api/v1/products/import', ['products' => [
            ['name' => 'Tempered glass', 'price_cents' => 700, 'category' => 'cases', 'names' => ['tempered  GLASS']],
            ['name' => 'iPhone 15 128GB', 'price_cents' => 72900, 'warranty_value' => 1, 'warranty_unit' => 'year', 'names' => ['iPhone15 128']],
        ]])
            ->assertOk()
            ->assertJsonPath('created', 2)
            ->assertJsonPath('linked', 4)
            ->assertJsonCount(3, 'data');

        $glass = collect($response->json('data'))->firstWhere('name', 'Tempered glass');
        $phone = collect($response->json('data'))->firstWhere('name', 'iPhone 15 128GB');
        expect($glass)->toMatchArray(['has_photo' => false, 'photo_url' => null, 'category' => 'Cases', 'price_cents' => 700, 'sold' => 4, 'last_sold_on' => '2026-12-20'])
            ->and($phone)->toMatchArray(['warranty_value' => 1, 'warranty_unit' => 'year', 'sold' => 3]);
        expect(Product::query()->where('name', 'Tempered glass')->value('created_by'))->toBe($this->staff->id)
            ->and(ReceiptItem::query()->whereNull('product_id')->count())->toBe(0);
    });

    it('adds a name already in the list only once, and counts its spellings there', function () {
        $case = Product::factory()->create(['name' => 'Clear case', 'price_cents' => 2900]);
        pastReceipt([['Clear case', 1], ['Clear cse', 2]]);

        $this->actingAs($this->staff)->postJson('/api/v1/products/import', ['products' => [
            ['name' => 'clear CASE', 'price_cents' => 100, 'names' => ['Clear cse']],
            ['name' => 'Car holder', 'price_cents' => 1200],
            ['name' => 'car  holder', 'price_cents' => 1300],
        ]])
            ->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('linked', 2);

        expect(Product::query()->count())->toBe(2)
            ->and($case->fresh()->price_cents)->toBe(2900)
            ->and(Product::query()->where('name', 'Car holder')->value('price_cents'))->toBe(1200);
    });

    it('counts other spellings toward a product already in the list', function () {
        $phone = Product::factory()->create(['name' => 'iPhone 15 128GB']);
        pastReceipt([['iPhone15 128', 3], ['iphone 15 (128)', 1], ['Case', 1]]);

        $this->actingAs($this->staff)->postJson('/api/v1/products/import', [
            'products' => [],
            'links' => [['product_id' => $phone->id, 'names' => ['iPhone15 128', 'iphone 15 (128)']]],
        ])
            ->assertOk()
            ->assertJsonPath('created', 0)
            ->assertJsonPath('linked', 2)
            ->assertJsonPath('data.0.sold', 4);
    });

    it('lets an imported product get its photo later', function () {
        $id = $this->actingAs($this->staff)->postJson('/api/v1/products/import', ['products' => [['name' => 'Car holder', 'price_cents' => 1200]]])
            ->assertOk()
            ->json('data.0.id');

        $this->get("/api/v1/products/{$id}/photo")->assertNotFound();
        $this->putJson("/api/v1/products/{$id}", ['name' => 'Car holder', 'price_cents' => 1300])->assertOk()->assertJsonPath('data.has_photo', false);
        $this->post("/api/v1/products/{$id}", ['_method' => 'PUT', 'name' => 'Car holder', 'price_cents' => 1300, 'photo' => UploadedFile::fake()->image('holder.jpg')], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('data.has_photo', true);
    });

    it('checks every product and link', function () {
        $this->actingAs($this->staff)->postJson('/api/v1/products/import', [
            'products' => [
                ['name' => '', 'price_cents' => -1],
                ['name' => 'Case', 'price_cents' => 100, 'warranty_value' => 13, 'warranty_unit' => 'year'],
                ['name' => 'Glass', 'price_cents' => 100, 'warranty_value' => 6],
                ['name' => 'Holder', 'price_cents' => 100, 'names' => 'Holdr'],
            ],
            'links' => [['product_id' => '0198f2a4-0000-7000-8000-000000000000', 'names' => []]],
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors([
                'products.0.name', 'products.0.price_cents', 'products.1.warranty_value', 'products.2.warranty_unit', 'products.3.names',
                'links.0.product_id', 'links.0.names',
            ]);

        $this->postJson('/api/v1/products/import', [])->assertUnprocessable()->assertJsonValidationErrors(['products']);
        expect(Product::query()->count())->toBe(0);
    });
});
