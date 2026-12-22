<?php

use App\Models\Product;
use App\Models\Receipt;
use App\Models\User;

// Products in the owner's export (plan P5): the JSON backup lists them and says which product each
// receipt line was sold as; products.csv lists them with their sales.

beforeEach(function () {
    $this->travelTo('2026-12-22 10:00:00');
    $this->owner = User::factory()->owner()->create();
    $this->case = Product::factory()->create(['name' => 'Clear MagSafe case', 'category' => 'Cases', 'price_cents' => 2900, 'warranty_value' => 6, 'warranty_unit' => 'month', 'photo_path' => 'products/case.jpg']);
    $this->old = Product::factory()->hidden()->create(['name' => '=Old charger', 'price_cents' => 1500]);

    $receipt = Receipt::factory()->create(['issued_on' => '2026-12-20']);
    $receipt->items()->delete();
    $receipt->items()->createMany([
        ['position' => 0, 'name' => 'Clear MagSafe case', 'quantity' => '2.000', 'unit_price_cents' => 2900, 'product_id' => $this->case->id],
        ['position' => 1, 'name' => 'Screen fitting', 'quantity' => '1.000', 'unit_price_cents' => 200],
    ]);
    // In the Trash: not exported, and its sale doesn't count.
    $trashed = Receipt::factory()->create(['issued_on' => '2026-12-21']);
    $trashed->items()->update(['product_id' => $this->case->id]);
    $trashed->delete();
});

it('puts the products, hidden ones too, in the JSON backup, and each line\'s product', function () {
    $json = json_decode($this->actingAs($this->owner)->get('/api/v1/export')->assertOk()->streamedContent(), true);

    expect($json['receipts'])->toHaveCount(1)
        ->and(collect($json['receipts'][0]['items'])->pluck('product_id')->all())->toBe([$this->case->id, null])
        ->and($json['products'])->toHaveCount(2)
        ->and($json['products'][1])->toMatchArray([
            'id' => $this->case->id, 'name' => 'Clear MagSafe case', 'category' => 'Cases', 'price_cents' => 2900,
            'warranty_value' => 6, 'warranty_unit' => 'month', 'hidden' => false, 'has_photo' => true,
        ])
        ->and($json['products'][0])->toMatchArray(['name' => '=Old charger', 'hidden' => true, 'has_photo' => false])
        ->and($json['products'][0])->not->toHaveKey('photo_path');
});

it('exports the product list as CSV, with sales and no formulas', function () {
    $csv = $this->actingAs($this->owner)->get('/api/v1/export/products.csv')
        ->assertOk()
        ->assertHeader('content-type', 'text/csv; charset=utf-8')
        ->assertDownload('products-2026-12-22.csv')
        ->streamedContent();

    $rows = array_map('str_getcsv', explode("\n", trim(substr($csv, 3))));
    expect($rows[0])->toBe(['name', 'category', 'price', 'warranty_value', 'warranty_unit', 'hidden', 'has_photo', 'sold', 'sold_last_90_days', 'last_sold_on', 'added_on'])
        ->and($rows[1])->toBe(["'=Old charger", '', '15.00', '', '', 'yes', 'no', '0', '0', '', '2026-12-22'])
        ->and($rows[2])->toBe(['Clear MagSafe case', 'Cases', '29.00', '6', 'month', 'no', 'yes', '2', '2', '2026-12-20', '2026-12-22']);
});

it('keeps the export to the owner', function () {
    $this->actingAs(User::factory()->create())->get('/api/v1/export/products.csv')->assertForbidden();
});
