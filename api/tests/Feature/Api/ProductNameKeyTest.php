<?php

use App\Models\Product;
use App\Models\Receipt;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

// Product names (plan P6): Khmer names match however their words are separated. A Khmer keyboard's
// space bar types a zero-width space (U+200B), phones type a space, and many write none.

const ZW_CASE = "ស្រោម\u{200B}ទូរស័ព្ទ";

beforeEach(function () {
    Storage::fake(Product::PHOTO_DISK);
    $this->staff = User::factory()->create();
});

it('keys Khmer names without the gaps between Khmer words, and keeps Latin words apart', function () {
    expect(Product::nameKey(ZW_CASE))->toBe('ស្រោមទូរស័ព្ទ')
        ->and(Product::nameKey('ស្រោម  ទូរស័ព្ទ'))->toBe('ស្រោមទូរស័ព្ទ')
        ->and(Product::nameKey('ស្រោមទូរស័ព្ទ កៅស៊ូ'))->toBe('ស្រោមទូរស័ព្ទកៅស៊ូ')
        ->and(Product::nameKey('iPhone 15 ស្រោម'))->toBe('iphone 15 ស្រោម')
        ->and(Product::nameKey("Car\u{200B}phone"))->toBe('car phone')
        ->and(Product::nameKey('Carphone'))->toBe('carphone');
});

it('treats a Khmer name typed another way as the same product, and links its lines', function () {
    $this->actingAs($this->staff)
        ->post('/api/v1/products', ['name' => 'ស្រោម ទូរស័ព្ទ', 'price_cents' => 500, 'photo' => UploadedFile::fake()->image('c.jpg')], ['Accept' => 'application/json'])
        ->assertCreated();
    $product = Product::firstOrFail();
    expect($product->name)->toBe('ស្រោម ទូរស័ព្ទ');

    $this->actingAs($this->staff)
        ->post('/api/v1/products', ['name' => ZW_CASE, 'price_cents' => 500, 'photo' => UploadedFile::fake()->image('c.jpg')], ['Accept' => 'application/json'])
        ->assertStatus(409)
        ->assertJsonPath('product.id', $product->id);

    $receipt = Receipt::factory()->create();
    $receipt->items()->delete();
    $line = $receipt->items()->create(['position' => 0, 'name' => 'ស្រោមទូរស័ព្ទ', 'quantity' => '1.000', 'unit_price_cents' => 500]);
    $product->linkSales();

    expect($line->fresh()->product_id)->toBe($product->id);
});

it('gives saved names their new keys, links the lines that now match, and keeps clashing products apart', function () {
    // As saved before: keys kept the gaps.
    $insert = fn (string $name, string $oldKey) => DB::table('products')->insertGetId([
        'id' => $id = (string) Str::uuid(), 'name' => $name, 'name_key' => $oldKey, 'price_cents' => 500,
        'created_at' => now(), 'updated_at' => now(),
    ], 'id') ?: $id;
    $case = $insert('ស្រោម ទូរស័ព្ទ', 'ស្រោម ទូរស័ព្ទ');
    $twin = $insert('ស្រោមទូរស័ព្ទ', 'ស្រោមទូរស័ព្ទ');
    $glass = $insert('Tempered glass', 'tempered glass');

    $receipt = Receipt::factory()->create();
    $receipt->items()->delete();
    foreach (['ស្រោម ទូរស័ព្ទ', ZW_CASE, 'Tempered glass'] as $position => $name) {
        DB::table('receipt_items')->insert([
            'receipt_id' => $receipt->id, 'position' => $position, 'name' => $name,
            'name_key' => mb_strtolower(str_replace("\u{200B}", '', $name)), 'quantity' => '1.000', 'unit_price_cents' => 500,
        ]);
    }

    (require database_path('migrations/2026_12_22_120000_recompute_product_name_keys.php'))->up();

    expect(DB::table('products')->orderBy('name')->pluck('name_key', 'id')->all())->toEqual([
        $glass => 'tempered glass',
        // The second already has the new key, so the first keeps its old one: they stay apart.
        $case => 'ស្រោម ទូរស័ព្ទ',
        $twin => 'ស្រោមទូរស័ព្ទ',
    ])
        ->and(DB::table('receipt_items')->orderBy('position')->pluck('name_key')->all())->toBe(['ស្រោមទូរស័ព្ទ', 'ស្រោមទូរស័ព្ទ', 'tempered glass'])
        ->and(DB::table('receipt_items')->orderBy('position')->pluck('product_id')->all())->toBe([$twin, $twin, null]);

    // The one left behind still hides and comes back; saving it under its name asks for another.
    $owner = User::factory()->owner()->create();
    $this->actingAs($owner)->postJson("/api/v1/products/{$case}/hide")->assertOk();
    $this->actingAs($owner)->postJson("/api/v1/products/{$case}/restore")->assertOk();
    $this->actingAs($owner)
        ->post("/api/v1/products/{$case}", ['_method' => 'PUT', 'name' => 'ស្រោម ទូរស័ព្ទ', 'price_cents' => 600], ['Accept' => 'application/json'])
        ->assertStatus(409)
        ->assertJsonPath('product.id', $twin);
});
