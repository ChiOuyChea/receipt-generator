<?php

use App\Support\Money;
use App\Support\ReceiptTotals;

it('converts amounts to cents, rounding half up', function (mixed $value, int $cents) {
    expect(Money::toCents($value))->toBe($cents);
})->with([
    ['12.5', 1250],
    [12.5, 1250],
    ['0.1', 10],
    ['12.555', 1256],
    ['12.554', 1255],
    [1199, 119900],
    ['', 0],
    [null, 0],
    ['abc', 0],
    ['1e3', 0],
    ['-2.5', -250],
]);

it('normalises decimals', function () {
    expect(Money::decimal('1.5'))->toBe('1.500')
        ->and(Money::decimal(0.1 + 0.2))->toBe('0.300')
        ->and(Money::decimal(' 2 '))->toBe('2.000');
});

it('adds up a receipt like the receipt page does', function () {
    $items = [['quantity' => '3.000', 'unit_price_cents' => 10], ['quantity' => '1.500', 'unit_price_cents' => 20]];

    expect(ReceiptTotals::calculate($items, 200, 50, null))
        ->toBe(['subtotal_cents' => 60, 'total_quantity' => '4.500', 'final_total_cents' => 210])
        ->and(ReceiptTotals::calculate($items, 200, 50, 999)['final_total_cents'])->toBe(999);
});
