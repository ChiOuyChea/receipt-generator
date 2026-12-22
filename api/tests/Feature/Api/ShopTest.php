<?php

use App\Models\ShopSetting;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

it('lets any signed-in user read shop info, with defaults on a fresh install', function () {
    $this->actingAs(User::factory()->create())
        ->getJson('/api/v1/shop')
        ->assertOk()
        ->assertExactJson(['data' => [
            'shop_name' => '',
            'shop_address' => '',
            'shop_phone' => '',
            'logo_url' => null,
            'receipt_number_prefix' => 'ChiOuy',
            'agreement_number_prefix' => 'AGR',
            'default_delivery_days' => 7,
            'default_payment_every' => null,
            'default_payment_unit' => null,
            'khr_rate' => 4100,
            'warranty_terms' => '',
            'updated_at' => ShopSetting::current()->updated_at->toIso8601String(),
        ]]);
});

it('lets only the owner change shop info', function () {
    $payload = ['shop_name' => 'ChiOuy Shop'];

    $this->actingAs(User::factory()->create())->putJson('/api/v1/shop', $payload)->assertForbidden();

    $this->actingAs(User::factory()->owner()->create())
        ->putJson('/api/v1/shop', $payload)
        ->assertOk()
        ->assertJsonPath('data.shop_name', 'ChiOuy Shop');

    expect(ShopSetting::current()->shop_name)->toBe('ChiOuy Shop');
});

it('accepts partial updates and clears fields sent empty', function () {
    $this->actingAs(User::factory()->owner()->create());
    $this->putJson('/api/v1/shop', ['shop_name' => 'A', 'shop_phone' => '012', 'receipt_number_prefix' => 'SHOP'])->assertOk();

    $this->putJson('/api/v1/shop', ['shop_phone' => ''])
        ->assertOk()
        ->assertJsonPath('data.shop_name', 'A')
        ->assertJsonPath('data.shop_phone', '')
        ->assertJsonPath('data.receipt_number_prefix', 'SHOP');
});

it('validates prefixes and default delivery days', function (array $payload, string $field) {
    $this->actingAs(User::factory()->owner()->create())
        ->putJson('/api/v1/shop', $payload)
        ->assertUnprocessable()
        ->assertJsonValidationErrors([$field]);
})->with([
    'space in prefix' => [['receipt_number_prefix' => 'Chi Ouy'], 'receipt_number_prefix'],
    'empty prefix' => [['agreement_number_prefix' => ''], 'agreement_number_prefix'],
    'long prefix' => [['agreement_number_prefix' => str_repeat('A', 21)], 'agreement_number_prefix'],
    '0 days' => [['default_delivery_days' => 0], 'default_delivery_days'],
    '366 days' => [['default_delivery_days' => 366], 'default_delivery_days'],
    'long name' => [['shop_name' => str_repeat('x', 121)], 'shop_name'],
]);

it('stores, serves, replaces and removes the logo', function () {
    Storage::fake('local');
    $this->actingAs(User::factory()->owner()->create());

    $first = $this->post('/api/v1/shop/logo', ['logo' => UploadedFile::fake()->image('logo.png', 200, 200)])
        ->assertOk()
        ->assertJsonPath('data.logo_url', fn (string $url) => str_starts_with($url, '/api/v1/shop/logo?v='));
    $firstPath = ShopSetting::current()->logo_path;
    Storage::disk('local')->assertExists($firstPath);

    // Public, so receipts (and later the buyer page) can show it: signed out, or from anywhere.
    $this->postJson('/api/v1/auth/logout')->assertNoContent();
    $this->get('/api/v1/shop/logo')->assertOk()->assertHeader('Content-Type', 'image/png');
    $this->withHeaders(['Origin' => '', 'Referer' => ''])->get('/api/v1/shop/logo')->assertOk();

    $this->actingAs(User::factory()->owner()->create());
    $this->post('/api/v1/shop/logo', ['logo' => UploadedFile::fake()->image('new.jpg', 100, 100)])->assertOk();
    Storage::disk('local')->assertMissing($firstPath);

    $this->deleteJson('/api/v1/shop/logo')->assertOk()->assertJsonPath('data.logo_url', null);
    expect(Storage::disk('local')->allFiles('shop'))->toBe([]);
    $this->get('/api/v1/shop/logo')->assertNotFound();
});

it('rejects SVG and non-image logos', function (UploadedFile $file) {
    Storage::fake('local');

    $this->actingAs(User::factory()->owner()->create())
        ->postJson('/api/v1/shop/logo', ['logo' => $file])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['logo']);
})->with([
    'svg' => fn () => UploadedFile::fake()->createWithContent('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    'pdf' => fn () => UploadedFile::fake()->create('logo.pdf', 10, 'application/pdf'),
]);

it('lets only the owner change the logo', function () {
    Storage::fake('local');
    $this->actingAs(User::factory()->create());

    $this->postJson('/api/v1/shop/logo', ['logo' => UploadedFile::fake()->image('logo.png')])->assertForbidden();
    $this->deleteJson('/api/v1/shop/logo')->assertForbidden();
});
