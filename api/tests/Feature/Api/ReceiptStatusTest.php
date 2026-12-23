<?php

use App\Models\Agreement;
use App\Models\Product;
use App\Models\Receipt;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

// Order Histories (plan-order-histories.md O1): self pickup, order status, filters and totals.

function orderPayload(array $overrides = []): array
{
    return [
        'id' => (string) Str::uuid(),
        'template_type' => 'standard',
        'customer_name' => 'Sokha',
        'phone' => '012 345 678',
        'delivery_address' => 'Phnom Penh',
        'delivery_service' => 'jalat',
        'delivery_fee' => 2,
        'items' => [['name' => 'Case', 'quantity' => 2, 'unit_price' => 12.5]],
        ...$overrides,
    ];
}

function pickupPayload(array $overrides = []): array
{
    return orderPayload(['delivery_service' => 'pickup', 'phone' => '', 'delivery_address' => '', 'delivery_fee' => null, ...$overrides]);
}

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-23 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create(['name' => 'Dara']);
    $this->actingAs($this->staff);
});

afterEach(fn () => Carbon::setTestNow());

describe('self pickup', function () {
    it('saves without a phone, address or fee, already completed', function () {
        $this->postJson('/api/v1/receipts', pickupPayload())
            ->assertCreated()
            ->assertJsonPath('data.delivery_service', 'pickup')
            ->assertJsonPath('data.phone', '')
            ->assertJsonPath('data.delivery_address', '')
            ->assertJsonPath('data.delivery_fee_cents', 0)
            ->assertJsonPath('data.final_total_cents', 2500)
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.status_changed_by', null);
    });

    it('keeps the phone, and drops an address and fee sent anyway', function () {
        $this->postJson('/api/v1/receipts', pickupPayload(['phone' => '012 345 678', 'delivery_address' => 'Old address', 'delivery_fee' => 5, 'discount' => 1]))
            ->assertCreated()
            ->assertJsonPath('data.phone', '012 345 678')
            ->assertJsonPath('data.delivery_address', '')
            ->assertJsonPath('data.delivery_fee_cents', 0)
            ->assertJsonPath('data.final_total_cents', 2400);
    });

    it('still checks what is sent', function () {
        $this->postJson('/api/v1/receipts', pickupPayload(['phone' => str_repeat('1', 61), 'delivery_fee' => -1]))
            ->assertJsonValidationErrors(['phone', 'delivery_fee']);
    });

    it('still requires phone, address and fee for any other service', function (?string $service) {
        $this->postJson('/api/v1/receipts', pickupPayload(['delivery_service' => $service]))
            ->assertJsonValidationErrors(['phone', 'delivery_address', 'delivery_fee']);
    })->with(['vireakbutham', 'other', null]);
});

describe('status', function () {
    it('starts a delivery order open, online or queued offline by an older app', function (array $extra) {
        $this->postJson('/api/v1/receipts', orderPayload($extra))->assertCreated()->assertJsonPath('data.status', 'open');
    })->with([
        'online' => [[]],
        'offline' => [['client_number' => 'ChiOuy-20261222-3', 'issued_on' => '2026-12-22']],
        'a status sent by the app is not used' => [['status' => 'cancelled']],
    ]);

    it('is changed by staff to any other, recording who and when', function () {
        $id = $this->postJson('/api/v1/receipts', orderPayload())->json('data.id');

        foreach (['completed', 'cancelled', 'open', 'cancelled', 'completed'] as $status) {
            $this->putJson("/api/v1/receipts/{$id}/status", ['status' => $status])
                ->assertOk()
                ->assertJsonPath('data.status', $status)
                ->assertJsonPath('data.status_changed_by.name', 'Dara')
                ->assertJsonPath('data.items.0.name', 'Case');
        }
        expect($this->getJson("/api/v1/receipts/{$id}")->json('data.status_changed_at'))->toStartWith('2026-12-23T');
    });

    it('changes nothing when it has that status already', function () {
        $receipt = Receipt::factory()->create();

        $this->putJson("/api/v1/receipts/{$receipt->id}/status", ['status' => 'completed'])
            ->assertOk()->assertJsonPath('data.status_changed_at', null);
    });

    it('refuses an unknown status, a missing receipt and one in Trash', function () {
        $receipt = Receipt::factory()->create();
        $this->putJson("/api/v1/receipts/{$receipt->id}/status", ['status' => 'lost'])->assertJsonValidationErrors(['status']);
        $this->putJson("/api/v1/receipts/{$receipt->id}/status", [])->assertJsonValidationErrors(['status']);
        $this->putJson('/api/v1/receipts/'.Str::uuid().'/status', ['status' => 'open'])->assertNotFound();
        $receipt->delete();
        $this->putJson("/api/v1/receipts/{$receipt->id}/status", ['status' => 'open'])->assertNotFound();
    });

    it('needs sign-in', function () {
        $receipt = Receipt::factory()->create();
        auth()->forgetGuards();
        $this->app['auth']->guard('web')->logout();
        $this->putJson("/api/v1/receipts/{$receipt->id}/status", ['status' => 'open'])->assertUnauthorized();
    });

    it('is completed for receipts saved before it existed', function () {
        $receipt = Receipt::factory()->create();
        DB::statement('INSERT INTO receipts (id, receipt_number, issued_on) VALUES (?, ?, ?)', [$old = (string) Str::uuid(), 'OLD-1', '2026-11-01']);

        expect(Receipt::query()->find($old)->status)->toBe('completed')->and($receipt->fresh()->status)->toBe('completed');
    });
});

describe('a receipt made at hand-over', function () {
    it('starts completed, and is replaced on the agreement only once cancelled', function () {
        $agreement = Agreement::factory()->create();
        $make = fn () => $this->postJson('/api/v1/receipts', orderPayload(['agreement_id' => $agreement->id]))->assertCreated()->assertJsonPath('data.status', 'completed')->json('data.id');

        $first = $make();
        $make();
        expect($agreement->fresh()->receipt_id)->toBe($first);

        $this->putJson("/api/v1/receipts/{$first}/status", ['status' => 'cancelled'])->assertOk();
        $this->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.receipt.status', 'cancelled');

        $third = $make();
        $this->getJson("/api/v1/agreements/{$agreement->id}")
            ->assertJsonPath('data.receipt.id', $third)
            ->assertJsonPath('data.receipt.status', 'completed');
    });
});

describe('Order Histories list', function () {
    beforeEach(function () {
        $make = fn (string $number, string $status, ?string $service, string $day, int $cents, array $extra = []) => Receipt::factory()->create([
            'receipt_number' => $number, 'status' => $status, 'delivery_service' => $service, 'issued_on' => $day, 'final_total_cents' => $cents,
            'created_at' => Carbon::parse($day.' 09:00', 'Asia/Phnom_Penh'), 'customer_name' => 'Someone', 'phone' => '099 000 000', ...$extra,
        ]);
        $make('A', 'open', 'jalat', '2026-12-23', 1000, ['customer_name' => 'Sokha', 'phone' => '012 345 678']);
        $make('B', 'open', 'pickup', '2026-12-22', 2000);
        $make('C', 'open', null, '2026-12-21', 4000);
        $make('D', 'completed', 'pickup', '2026-12-20', 8000);
        $make('E', 'cancelled', 'jalat', '2026-12-19', 16000);
        $make('F', 'completed', 'd2d', '2026-12-18', 32000)->delete();
        $this->orders = fn (string $query) => $this->getJson('/api/v1/receipts?page=1&'.$query)->assertOk();
        $this->numbers = fn (string $query) => implode('', array_column(($this->orders)($query)->json('data'), 'receipt_number'));
    });

    it('filters by status, delivery service and date, together or alone', function (string $query, string $numbers) {
        expect(($this->numbers)($query))->toBe($numbers);
    })->with([
        ['', 'ABCDE'],
        ['status=to_deliver', 'AC'],
        ['status=ready_for_pickup', 'B'],
        ['status=completed', 'D'],
        ['status=cancelled', 'E'],
        ['service=pickup', 'BD'],
        ['service=jalat&status=to_deliver', 'A'],
        ['from=2026-12-20&to=2026-12-22', 'BCD'],
        ['from=2026-12-22', 'AB'],
        ['to=2026-12-19', 'E'],
        ['search=sokha', 'A'],
        ['search=012345', 'A'],
        ['search=345-678', 'A'],
    ]);

    it('totals everything that matches, not just the page, without cancelled orders', function () {
        ($this->orders)('per_page=2')
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.total', 5)
            ->assertJsonPath('meta.last_page', 3)
            ->assertJsonPath('meta.totals', ['orders' => 4, 'total_cents' => 15000])
            ->assertJsonPath('meta.status_counts', ['all' => 5, 'to_deliver' => 2, 'ready_for_pickup' => 1, 'completed' => 1, 'cancelled' => 1]);
        ($this->orders)('status=cancelled')->assertJsonPath('meta.totals', ['orders' => 1, 'total_cents' => 16000]);
        ($this->orders)('search=nobody')->assertJsonPath('meta.totals', ['orders' => 0, 'total_cents' => 0]);
    });

    it('counts the tabs for the other filters, whichever tab is open', function () {
        ($this->orders)('status=completed&service=pickup')
            ->assertJsonPath('meta.status_counts', ['all' => 2, 'to_deliver' => 0, 'ready_for_pickup' => 1, 'completed' => 1, 'cancelled' => 0]);
    });

    it('answers without `page` as before', function () {
        $meta = $this->getJson('/api/v1/receipts')->assertOk()->assertJsonCount(5, 'data')->json('meta');
        expect($meta)->toHaveKey('next_cursor')->not->toHaveKeys(['totals', 'status_counts', 'total']);
    });

    it('refuses filters it does not know', function () {
        $this->getJson('/api/v1/receipts?page=0&status=open&from=yesterday&to=2026-13-40')
            ->assertJsonValidationErrors(['page', 'status', 'from', 'to']);
    });
});

describe('a cancelled order', function () {
    it('counts nowhere, and counts again once reopened', function () {
        $product = Product::factory()->create(['name' => 'Case']);
        $line = ['name' => 'Case', 'quantity' => 2, 'unit_price' => 12.5, 'product_id' => $product->id, 'warranty_value' => 1, 'warranty_unit' => 'year'];
        $typed = ['name' => 'Typed thing', 'quantity' => 1, 'unit_price' => 1];
        $id = $this->postJson('/api/v1/receipts', orderPayload(['items' => [$line, $typed]]))->assertCreated()->json('data.id');

        $seen = function () {
            $day = $this->getJson('/api/v1/day')->json('data');
            $customer = $this->getJson('/api/v1/customers/012345678')->assertOk()->json('data');

            return [
                'day' => [$day['totals']['receipt_count'], $day['totals']['receipts_total_cents']],
                'customer' => [$customer['receipts_count'], $customer['receipts_total_cents'], count($customer['warranties'])],
                'sold' => Product::query()->withSales()->first()->sold_quantity + 0,
                'past sales' => count($this->getJson('/api/v1/products/past-sales')->json('data')),
                // Still listed, with its status.
                'listed' => [$day['receipts'][0]['status'], $customer['receipts'][0]['status']],
            ];
        };

        $counted = ['day' => [1, 2800], 'customer' => [1, 2800, 1], 'sold' => 2, 'past sales' => 1];
        expect($seen())->toEqual([...$counted, 'listed' => ['open', 'open']]);

        $this->putJson("/api/v1/receipts/{$id}/status", ['status' => 'cancelled'])->assertOk();
        expect($seen())->toEqual(['day' => [0, 0], 'customer' => [0, 0, 0], 'sold' => 0, 'past sales' => 0, 'listed' => ['cancelled', 'cancelled']]);

        $this->putJson("/api/v1/receipts/{$id}/status", ['status' => 'completed'])->assertOk();
        expect($seen())->toEqual([...$counted, 'listed' => ['completed', 'completed']]);
    });
});

describe('moving and exporting', function () {
    it('imports a browser order with its status, completed when it has none', function (mixed $status, string $saved) {
        $entry = [
            'id' => (string) Str::uuid(), 'receiptNumber' => 'ChiOuy-1', 'receiptDate' => 'Dec 20, 2026', 'createdAt' => '2026-12-20T03:15:00.000Z',
            'products' => [['id' => 'p1', 'name' => 'Case', 'quantity' => '1', 'unitPrice' => '10']],
            'customerInfo' => ['customerName' => '', 'phoneNumber' => '', 'deliveryAddress' => 'Typed first', 'deliveryFee' => '3', 'deliveryService' => 'pickup'],
            ...($status === null ? [] : ['status' => $status]),
        ];
        $this->postJson('/api/v1/import/receipts', ['receipts' => [$entry]])->assertOk()->assertJsonPath('data.imported', 1);

        expect(Receipt::query()->sole())
            ->status->toBe($saved)
            ->delivery_address->toBeNull()
            ->delivery_fee_cents->toBe(0)
            ->final_total_cents->toBe(1000);
    })->with([[null, 'completed'], ['open', 'open'], ['cancelled', 'cancelled'], ['lost', 'completed'], [['x'], 'completed']]);

    it('exports the status', function () {
        Receipt::factory()->create(['status' => 'cancelled']);
        $export = json_decode($this->actingAs(User::factory()->owner()->create())->get('/api/v1/export')->streamedContent(), true);

        expect(array_intersect_key($export['receipts'][0], ['status' => 0, 'status_changed_at' => 0, 'status_changed_by' => 0]))
            ->toEqual(['status' => 'cancelled', 'status_changed_at' => null, 'status_changed_by' => null]);
    });
});
