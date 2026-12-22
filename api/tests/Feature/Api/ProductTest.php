<?php

use App\Models\Product;
use App\Models\Receipt;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    Storage::fake(Product::PHOTO_DISK);
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
});

function productForm(array $overrides = []): array
{
    return [
        'name' => 'Clear MagSafe case',
        'price_cents' => 2900,
        'category' => 'Cases',
        'warranty_value' => 6,
        'warranty_unit' => 'month',
        'photo' => UploadedFile::fake()->image('case.jpg', 800, 600),
        ...$overrides,
    ];
}

/** POST /products/{id} as the app sends an edit with a photo: multipart with `_method=PUT`. */
function editProduct($test, Product $product, array $fields)
{
    return $test->post("/api/v1/products/{$product->id}", ['_method' => 'PUT', ...$fields], ['Accept' => 'application/json']);
}

it('lets staff add a product with its photo, category and default warranty', function () {
    $response = $this->actingAs($this->staff)
        ->post('/api/v1/products', productForm(['name' => '  Clear   MagSafe case ']), ['Accept' => 'application/json'])
        ->assertCreated()
        ->assertJsonPath('data.name', 'Clear MagSafe case')
        ->assertJsonPath('data.price_cents', 2900)
        ->assertJsonPath('data.category', 'Cases')
        ->assertJsonPath('data.warranty_value', 6)
        ->assertJsonPath('data.warranty_unit', 'month')
        ->assertJsonPath('data.has_photo', true)
        ->assertJsonPath('data.hidden', false);

    $product = Product::findOrFail($response->json('data.id'));
    expect($product->created_by)->toBe($this->staff->id)
        ->and($product->name_key)->toBe('clear magsafe case');
    Storage::disk(Product::PHOTO_DISK)->assertExists($product->photo_path);
    expect($response->json('data.photo_url'))->toStartWith("/api/v1/products/{$product->id}/photo?v=");
});

it('needs a photo, a name and a price for a new product', function () {
    $this->actingAs($this->staff)
        ->post('/api/v1/products', ['category' => 'Cases'], ['Accept' => 'application/json'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['photo', 'name', 'price_cents']);

    expect(Product::count())->toBe(0);
});

it('validates a product', function (array $overrides, string $field) {
    $this->actingAs($this->staff)
        ->post('/api/v1/products', productForm($overrides), ['Accept' => 'application/json'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors([$field]);
})->with([
    'blank name' => [['name' => '   '], 'name'],
    'long name' => [['name' => str_repeat('a', 256)], 'name'],
    'negative price' => [['price_cents' => -1], 'price_cents'],
    'price in dollars' => [['price_cents' => '29.50'], 'price_cents'],
    'too high price' => [['price_cents' => Product::PRICE_MAX_CENTS + 1], 'price_cents'],
    'long category' => [['category' => str_repeat('c', 41)], 'category'],
    'warranty without unit' => [['warranty_unit' => null], 'warranty_unit'],
    'unit without count' => [['warranty_value' => null], 'warranty_value'],
    '13 years' => [['warranty_value' => 13, 'warranty_unit' => 'year'], 'warranty_value'],
    'unknown unit' => [['warranty_unit' => 'week'], 'warranty_unit'],
    'a PDF for a photo' => [['photo' => UploadedFile::fake()->create('invoice.pdf', 10, 'application/pdf')], 'photo'],
    'an SVG for a photo' => [['photo' => UploadedFile::fake()->create('logo.svg', 1, 'image/svg+xml')], 'photo'],
    'a huge photo' => [['photo' => UploadedFile::fake()->image('big.jpg')->size(5000)], 'photo'],
]);

it('refuses a name that is taken in other capitals or spaces, hidden products too', function () {
    $visible = Product::factory()->create(['name' => 'iPhone 15 128GB']);
    $hidden = Product::factory()->hidden()->create(['name' => 'Old case']);
    $this->actingAs($this->staff);

    $this->post('/api/v1/products', productForm(['name' => 'IPHONE  15 128gb']), ['Accept' => 'application/json'])
        ->assertStatus(409)
        ->assertJsonPath('code', 'duplicate-name')
        ->assertJsonPath('product.id', $visible->id);

    $this->post('/api/v1/products', productForm(['name' => 'old case']), ['Accept' => 'application/json'])
        ->assertStatus(409)
        ->assertJsonPath('product.id', $hidden->id)
        ->assertJsonPath('product.hidden', true);

    expect(Product::count())->toBe(2)
        ->and(Storage::disk(Product::PHOTO_DISK)->allFiles())->toBe([]);
});

it('files a product under an existing category spelled differently', function () {
    Product::factory()->create(['category' => 'Power banks']);

    $this->actingAs($this->staff)
        ->post('/api/v1/products', productForm(['category' => ' power  BANKS ']), ['Accept' => 'application/json'])
        ->assertCreated()
        ->assertJsonPath('data.category', 'Power banks');
});

it('lists every product A to Z, hidden ones marked', function () {
    Product::factory()->create(['name' => 'Leather case']);
    Product::factory()->hidden()->create(['name' => 'charger']);
    Product::factory()->create(['name' => 'Battery']);

    $this->actingAs($this->staff)
        ->getJson('/api/v1/products')
        ->assertOk()
        ->assertJsonPath('data.*.name', ['Battery', 'charger', 'Leather case'])
        ->assertJsonPath('data.*.hidden', [false, true, false])
        ->assertJsonPath('data.0.photo_url', null)
        ->assertJsonPath('data.0.has_photo', false);
});

it('lets staff edit a product, keeping its photo when no new one comes', function () {
    $this->actingAs($this->staff);
    $id = $this->post('/api/v1/products', productForm(), ['Accept' => 'application/json'])->json('data.id');
    $product = Product::findOrFail($id);
    $photo = $product->photo_path;

    $this->putJson("/api/v1/products/{$id}", ['name' => 'Clear case', 'price_cents' => 3100, 'category' => '', 'warranty_value' => null, 'warranty_unit' => null])
        ->assertOk()
        ->assertJsonPath('data.name', 'Clear case')
        ->assertJsonPath('data.price_cents', 3100)
        ->assertJsonPath('data.category', '')
        ->assertJsonPath('data.warranty_value', null)
        ->assertJsonPath('data.has_photo', true);

    expect($product->fresh()->photo_path)->toBe($photo);
    Storage::disk(Product::PHOTO_DISK)->assertExists($photo);
});

it('replaces the photo on an edit and deletes the old file', function () {
    $this->actingAs($this->staff);
    $created = $this->post('/api/v1/products', productForm(), ['Accept' => 'application/json']);
    $product = Product::findOrFail($created->json('data.id'));
    $oldPath = $product->photo_path;

    $edited = editProduct($this, $product, productForm(['photo' => UploadedFile::fake()->image('new.png', 600, 600)]))->assertOk();

    $newPath = $product->fresh()->photo_path;
    expect($newPath)->not->toBe($oldPath)
        ->and($edited->json('data.photo_url'))->not->toBe($created->json('data.photo_url'));
    Storage::disk(Product::PHOTO_DISK)->assertMissing($oldPath);
    Storage::disk(Product::PHOTO_DISK)->assertExists($newPath);
});

it('gives an imported product without a photo its first photo on an edit', function () {
    $product = Product::factory()->create(['name' => 'Car phone holder']);

    editProduct($this->actingAs($this->staff), $product, productForm(['name' => 'Car phone holder']))
        ->assertOk()
        ->assertJsonPath('data.has_photo', true);
});

it('refuses to rename a product to another one\'s name, but allows its own in new capitals', function () {
    $case = Product::factory()->create(['name' => 'Clear case']);
    Product::factory()->create(['name' => 'Leather case']);
    $this->actingAs($this->staff);
    $fields = ['price_cents' => 100, 'category' => null, 'warranty_value' => null, 'warranty_unit' => null];

    $this->putJson("/api/v1/products/{$case->id}", ['name' => 'leather CASE', ...$fields])
        ->assertStatus(409)
        ->assertJsonPath('code', 'duplicate-name');

    $this->putJson("/api/v1/products/{$case->id}", ['name' => 'CLEAR case', ...$fields])
        ->assertOk()
        ->assertJsonPath('data.name', 'CLEAR case');
});

it('lets only the owner hide and restore a product', function () {
    $product = Product::factory()->create();

    $this->actingAs($this->staff)->postJson("/api/v1/products/{$product->id}/hide")->assertForbidden();
    expect($product->fresh()->hidden_at)->toBeNull();

    $this->actingAs($this->owner)->postJson("/api/v1/products/{$product->id}/hide")
        ->assertOk()
        ->assertJsonPath('data.hidden', true);

    $this->actingAs($this->staff)->postJson("/api/v1/products/{$product->id}/restore")->assertForbidden();

    $this->actingAs($this->owner)->postJson("/api/v1/products/{$product->id}/restore")
        ->assertOk()
        ->assertJsonPath('data.hidden', false);
    expect($product->fresh()->updated_by)->toBe($this->owner->id);
});

it('lets staff edit a hidden product without bringing it back', function () {
    $product = Product::factory()->hidden()->create(['name' => 'Old case']);

    $this->actingAs($this->staff)
        ->putJson("/api/v1/products/{$product->id}", ['name' => 'Old case', 'price_cents' => 500])
        ->assertOk()
        ->assertJsonPath('data.hidden', true);
});

it('shows a photo to signed-in users only', function () {
    Storage::disk(Product::PHOTO_DISK)->put('products/case.jpg', UploadedFile::fake()->image('case.jpg')->getContent());
    $product = Product::factory()->create(['photo_path' => 'products/case.jpg']);

    $this->getJson($product->photoUrl())->assertUnauthorized();

    $this->actingAs($this->staff)
        ->get($product->photoUrl())
        ->assertOk()
        ->assertHeader('X-Content-Type-Options', 'nosniff')
        ->assertHeader('Cache-Control', 'max-age=86400, private');
});

it('answers 404 for a product without a photo, or one that does not exist', function () {
    $product = Product::factory()->create();
    $this->actingAs($this->staff);

    $this->get("/api/v1/products/{$product->id}/photo")->assertNotFound();
    $this->getJson('/api/v1/products/'.Str::uuid().'/photo')->assertNotFound();
    $this->getJson('/api/v1/products/not-a-uuid')->assertNotFound();
});

it('needs a sign-in for every product route', function (string $method, string $path) {
    $product = Product::factory()->create();

    $this->json($method, str_replace('{id}', $product->id, $path))->assertUnauthorized();
})->with([
    ['GET', '/api/v1/products'],
    ['POST', '/api/v1/products'],
    ['PUT', '/api/v1/products/{id}'],
    ['POST', '/api/v1/products/{id}/hide'],
    ['POST', '/api/v1/products/{id}/restore'],
]);

function receiptWithItems(array $items): array
{
    return [
        'id' => (string) Str::uuid(),
        'template_type' => 'standard',
        'phone' => '012 345 678',
        'delivery_address' => 'Phnom Penh',
        'delivery_fee' => 0,
        'items' => $items,
    ];
}

describe('receipt lines from the product list', function () {
    it('keeps the product a line was tapped from, and leaves typed lines without one', function () {
        $product = Product::factory()->create(['name' => 'Clear case']);

        $response = $this->actingAs($this->staff)
            ->postJson('/api/v1/receipts', receiptWithItems([
                ['product_id' => $product->id, 'name' => 'Clear case', 'quantity' => 1, 'unit_price' => 29],
                ['name' => 'Screen fitting', 'quantity' => 1, 'unit_price' => 2],
            ]))
            ->assertCreated()
            ->assertJsonPath('data.items.0.product_id', $product->id)
            ->assertJsonPath('data.items.1.product_id', null);

        expect(Receipt::findOrFail($response->json('data.id'))->items->pluck('product_id')->all())->toBe([$product->id, null]);
    });

    it('still saves a line whose product is unknown, without the link', function () {
        $this->actingAs($this->staff)
            ->postJson('/api/v1/receipts', receiptWithItems([
                ['product_id' => (string) Str::uuid(), 'name' => 'Made offline', 'quantity' => 1, 'unit_price' => 5],
            ]))
            ->assertCreated()
            ->assertJsonPath('data.items.0.product_id', null)
            ->assertJsonPath('data.items.0.name', 'Made offline');
    });

    it('keeps the receipt\'s own name and price when the product changes', function () {
        $product = Product::factory()->create(['name' => 'Clear case', 'price_cents' => 2900]);
        $id = $this->actingAs($this->staff)
            ->postJson('/api/v1/receipts', receiptWithItems([
                ['product_id' => $product->id, 'name' => 'Clear case', 'quantity' => 1, 'unit_price' => 25],
            ]))
            ->json('data.id');

        $this->putJson("/api/v1/products/{$product->id}", ['name' => 'Clear MagSafe case', 'price_cents' => 3500])->assertOk();

        $this->getJson("/api/v1/receipts/{$id}")
            ->assertJsonPath('data.items.0.name', 'Clear case')
            ->assertJsonPath('data.items.0.unit_price_cents', 2500)
            ->assertJsonPath('data.items.0.product_id', $product->id);
    });

    it('refuses a product id that is not an id', function () {
        $this->actingAs($this->staff)
            ->postJson('/api/v1/receipts', receiptWithItems([
                ['product_id' => 'case', 'name' => 'Case', 'quantity' => 1, 'unit_price' => 5],
            ]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['items.0.product_id']);
    });
});
