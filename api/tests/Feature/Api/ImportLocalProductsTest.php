<?php

use App\Models\Product;
use App\Models\Receipt;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

// Moving a browser's product list to the server (plan P5): POST /import/products, multipart, a
// batch at a time, before the receipts of the same move (POST /import/receipts).

beforeEach(function () {
    Storage::fake(Product::PHOTO_DISK);
    $this->travelTo('2026-12-22 10:00:00');
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
});

const LOCAL_CASE_ID = '5b0c8f63-2f0e-4a51-9c3e-7a1d2b4c6e80';
const LOCAL_GLASS_ID = '9d4e2a17-6c3b-4f8a-8e21-0b5c7d9f1a23';

/** One product as the app sends it from this browser's list (multipart: everything is text). */
function localProduct(array $overrides = []): array
{
    return [
        'id' => LOCAL_CASE_ID,
        'name' => 'Clear MagSafe case',
        'price_cents' => '2900',
        'category' => 'Cases',
        'warranty_value' => '6',
        'warranty_unit' => 'month',
        'hidden' => '0',
        'created_at' => '2026-12-01T03:00:00.000Z',
        'photo' => UploadedFile::fake()->image('case.jpg', 800, 800),
        ...$overrides,
    ];
}

function moveProducts($test, User $user, array $products)
{
    return $test->actingAs($user)->post('/api/v1/import/products', ['products' => $products], ['Accept' => 'application/json']);
}

it('moves products with their id, photo, category, warranty and the day they were added', function () {
    Product::factory()->create(['name' => 'Leather case', 'category' => 'cases']);

    moveProducts($this, $this->staff, [
        localProduct(['category' => 'CASES']),
        localProduct(['id' => LOCAL_GLASS_ID, 'name' => '  Tempered   glass ', 'price_cents' => '800', 'category' => '', 'warranty_value' => '', 'warranty_unit' => '', 'photo' => null]),
    ])
        ->assertOk()
        ->assertExactJson(['data' => ['created' => 2, 'matched' => 0, 'skipped' => 0, 'failed' => [], 'ids' => [LOCAL_CASE_ID => LOCAL_CASE_ID, LOCAL_GLASS_ID => LOCAL_GLASS_ID]]]);

    $case = Product::findOrFail(LOCAL_CASE_ID);
    expect($case->only(['name', 'price_cents', 'category', 'warranty_value', 'warranty_unit']))
        ->toBe(['name' => 'Clear MagSafe case', 'price_cents' => 2900, 'category' => 'cases', 'warranty_value' => 6, 'warranty_unit' => 'month'])
        ->and($case->created_at->toIso8601String())->toBe('2026-12-01T10:00:00+07:00')
        ->and($case->created_by)->toBe($this->staff->id)
        ->and($case->isHidden())->toBeFalse();
    Storage::disk(Product::PHOTO_DISK)->assertExists($case->photo_path);

    // Without a photo it shows as "Needs photo".
    $glass = Product::findOrFail(LOCAL_GLASS_ID);
    expect($glass->name)->toBe('Tempered glass')
        ->and($glass->photo_path)->toBeNull()
        ->and($glass->category)->toBeNull()
        ->and($glass->warranty_value)->toBeNull();
});

it('keeps a product hidden, whoever moves it', function () {
    moveProducts($this, $this->staff, [localProduct(['hidden' => '1'])])->assertOk()->assertJsonPath('data.created', 1);

    expect(Product::findOrFail(LOCAL_CASE_ID)->isHidden())->toBeTrue();
});

it('is safe to run twice, and matches a product of the same name instead of making another', function () {
    moveProducts($this, $this->staff, [localProduct()])->assertOk();
    $existing = Product::factory()->create(['name' => 'Tempered glass', 'photo_path' => 'products/glass.jpg']);

    moveProducts($this, $this->staff, [
        localProduct(),
        localProduct(['id' => LOCAL_GLASS_ID, 'name' => 'TEMPERED  glass', 'price_cents' => '800']),
    ])
        ->assertOk()
        ->assertJsonPath('data.created', 0)
        ->assertJsonPath('data.skipped', 1)
        ->assertJsonPath('data.matched', 1)
        ->assertJsonPath('data.ids', [LOCAL_CASE_ID => LOCAL_CASE_ID, LOCAL_GLASS_ID => $existing->id]);

    expect(Product::count())->toBe(2)
        ->and(Storage::disk(Product::PHOTO_DISK)->allFiles('products'))->toHaveCount(1);
});

it('fills in the photo of a matched product that has none, and leaves one it has', function () {
    $without = Product::factory()->create(['name' => 'Tempered glass']);
    $with = Product::factory()->create(['name' => 'Clear MagSafe case', 'photo_path' => 'products/kept.jpg']);

    moveProducts($this, $this->staff, [
        localProduct(['id' => LOCAL_GLASS_ID, 'name' => 'Tempered glass']),
        localProduct(),
    ])->assertOk()->assertJsonPath('data.matched', 2);

    expect($without->fresh()->photo_path)->not->toBeNull()
        ->and($without->fresh()->updated_by)->toBe($this->staff->id)
        ->and($with->fresh()->photo_path)->toBe('products/kept.jpg')
        ->and(Storage::disk(Product::PHOTO_DISK)->allFiles('products'))->toHaveCount(1);
});

it('counts the past lines of its name as its sales', function () {
    $receipt = Receipt::factory()->create(['issued_on' => '2026-12-20']);
    $receipt->items()->delete();
    $receipt->items()->create(['position' => 0, 'name' => 'clear magsafe CASE', 'quantity' => '2.000', 'unit_price_cents' => 2900]);

    moveProducts($this, $this->staff, [localProduct()])->assertOk();

    expect($receipt->items()->first()->product_id)->toBe(LOCAL_CASE_ID);
    $this->actingAs($this->staff)->getJson('/api/v1/products')->assertOk()->assertJsonPath('data.0.sold', 2);
});

it('lets the receipts moved next keep the product each line was tapped from', function () {
    moveProducts($this, $this->staff, [localProduct()])->assertOk();

    // A receipt as the browser kept it (see ImportReceiptsTest).
    $this->actingAs($this->staff)->postJson('/api/v1/import/receipts', ['receipts' => [[
        'id' => '7c1d1f0e-5a7b-4c55-9f4e-0d2f6a1b2c3d',
        'receiptNumber' => 'ChiOuy-20261220',
        'issuedOn' => '2026-12-20',
        'createdAt' => '2026-12-20T03:15:00.000Z',
        'customerInfo' => ['phoneNumber' => '012 345 678', 'deliveryAddress' => 'Phnom Penh', 'deliveryFee' => '0', 'discount' => '0', 'fixedTotalPrice' => ''],
        'products' => [
            // Renamed in the browser after the sale: the id still links it.
            ['id' => 'p1', 'name' => 'Clear case (old name)', 'quantity' => '1', 'unitPrice' => '29', 'productId' => LOCAL_CASE_ID],
            // An id the server doesn't know, and one that isn't an id at all: typed items.
            ['id' => 'p2', 'name' => 'Screen fitting', 'quantity' => '1', 'unitPrice' => '2', 'productId' => '0a5c6a0e-1111-4222-8333-944455556666'],
            ['id' => 'p3', 'name' => 'Sticker', 'quantity' => '1', 'unitPrice' => '1', 'productId' => 'not-an-id'],
        ],
    ]]])->assertOk()->assertJsonPath('data.imported', 1);

    expect(Receipt::firstOrFail()->items()->orderBy('position')->pluck('product_id')->all())->toBe([LOCAL_CASE_ID, null, null]);
});

it('refuses a batch it cannot read, naming the field', function (array $product, string $field) {
    moveProducts($this, $this->staff, [localProduct($product)])->assertUnprocessable()->assertJsonValidationErrors([$field]);
})->with([
    'no id' => [['id' => ''], 'products.0.id'],
    'an id that is not one' => [['id' => 'p-1'], 'products.0.id'],
    'no name' => [['name' => '  '], 'products.0.name'],
    'a negative price' => [['price_cents' => '-1'], 'products.0.price_cents'],
    'a warranty too long for its unit' => [['warranty_value' => '40', 'warranty_unit' => 'year'], 'products.0.warranty_value'],
    'a photo that is not an image' => [['photo' => UploadedFile::fake()->create('notes.pdf', 10, 'application/pdf')], 'products.0.photo'],
]);

it('takes at most 20 products at a time', function () {
    $many = collect(range(1, 21))->map(fn (int $n) => localProduct(['id' => sprintf('00000000-0000-4000-8000-%012d', $n), 'name' => "Product {$n}", 'photo' => null]))->all();
    moveProducts($this, $this->staff, $many)->assertUnprocessable()->assertJsonValidationErrors(['products']);
    expect(Product::count())->toBe(0);
});

it('needs a sign-in', function () {
    $this->post('/api/v1/import/products', ['products' => [localProduct()]], ['Accept' => 'application/json'])->assertUnauthorized();
    expect(Product::count())->toBe(0);
});
