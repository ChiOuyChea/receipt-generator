<?php

use App\Support\Warranty;

// The same cases as the app's tests/unit/lib/warranty.test.js, so the two can't drift apart.
function warrantyEndDateCases(): array
{
    $cases = json_decode(file_get_contents(__DIR__.'/../fixtures/warranty-end-dates.json'), true)['cases'];

    return collect($cases)->mapWithKeys(fn (array $case) => [
        "{$case['issued_on']} + {$case['value']} {$case['unit']}" => [$case['issued_on'], $case['value'], $case['unit'], $case['ends_on']],
    ])->all();
}

it('ends on the last covered day, clamping to shorter months', function (string $issuedOn, int $value, string $unit, string $endsOn) {
    expect(Warranty::endsOn($issuedOn, $value, $unit)->toDateString())->toBe($endsOn);
})->with(warrantyEndDateCases());

it('keeps each unit within its range', function (mixed $value, mixed $unit, bool $valid) {
    expect(Warranty::isValid($value, $unit))->toBe($valid);
})->with([
    [1, 'day', true],
    [365, 'day', true],
    [366, 'day', false],
    [60, 'month', true],
    [61, 'month', false],
    [10, 'year', true],
    [11, 'year', false],
    [0, 'month', false],
    [-1, 'month', false],
    ['6', 'month', true],
    [' 6 ', 'month', true],
    [6.0, 'month', true],
    [1.5, 'month', false],
    ['1.5', 'month', false],
    ['', 'month', false],
    [null, 'month', false],
    [6, 'week', false],
    [6, null, false],
    [6, ['month'], false],
]);

it('gives all three columns or none', function () {
    expect(Warranty::columns('6', 'month', '2026-12-13'))
        ->toBe(['warranty_value' => 6, 'warranty_unit' => 'month', 'warranty_ends_on' => '2027-06-13']);

    expect(Warranty::columns(61, 'month', '2026-12-13'))
        ->toBe(['warranty_value' => null, 'warranty_unit' => null, 'warranty_ends_on' => null]);
    expect(Warranty::columns(null, null, '2026-12-13'))
        ->toBe(['warranty_value' => null, 'warranty_unit' => null, 'warranty_ends_on' => null]);
});
