<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\Receipt;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create();
});

afterEach(fn () => Carbon::setTestNow());

function customerReceipt(array $attributes): Receipt
{
    return Receipt::query()->create([
        'receipt_number' => 'R-'.Str::random(5), 'issued_on' => '2026-12-01', 'template_type' => 'standard',
        'final_total_cents' => 2700, 'subtotal_cents' => 2500, 'total_quantity' => 1, 'delivery_fee_cents' => 200, 'discount_cents' => 0,
        ...$attributes,
    ]);
}

function customerAgreement(array $attributes, int $paidCents = 0): Agreement
{
    $agreement = Agreement::factory()->create(['status' => AgreementStatus::Active, 'approved_on' => '2026-11-01', 'total_price_cents' => 100000, ...$attributes]);
    if ($paidCents > 0) {
        $payment = new AgreementPayment(['amount_cents' => $paidCents, 'paid_on' => '2026-11-05']);
        $payment->id = (string) Str::uuid();
        $payment->agreement_id = $agreement->id;
        $payment->save();
    }

    return $agreement;
}

it('recognises one customer across agreements and receipts, however the phone was typed', function () {
    Carbon::setTestNow(Carbon::parse('2026-12-01 09:00', 'Asia/Phnom_Penh'));
    customerReceipt(['customer_name' => 'Sokha', 'phone' => '098-765-432']);
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    customerAgreement(['buyer_name' => 'Sokha Lim', 'buyer_phone' => '098 765 432'], 35000);
    customerAgreement(['buyer_name' => 'Dara', 'buyer_phone' => '012 345 678']);

    $response = $this->actingAs($this->staff)->getJson('/api/v1/customers')->assertOk();

    expect($response->json('data'))->toHaveCount(2);
    $sokha = collect($response->json('data'))->firstWhere('phone_key', '098765432');
    expect($sokha)->toMatchArray([
        'name' => 'Sokha Lim',
        'agreements_count' => 1,
        'active_count' => 1,
        'receipts_count' => 1,
        'owed_cents' => 65000,
        'paid_cents' => 35000,
    ]);
});

it('prefers the name from agreements over a later receipt', function () {
    customerAgreement(['buyer_name' => 'Sokha Lim', 'buyer_phone' => '098 765 432']);
    Carbon::setTestNow(Carbon::parse('2026-12-09 10:00', 'Asia/Phnom_Penh'));
    customerReceipt(['customer_name' => 'Sokha', 'phone' => '098-765-432']);

    $this->actingAs($this->staff)->getJson('/api/v1/customers')
        ->assertJsonPath('data.0.name', 'Sokha Lim')
        ->assertJsonPath('data.0.phone', '098 765 432');
});

it('fills in the digits-only phone for receipts', function () {
    expect(customerReceipt(['phone' => '+855 (12) 345-678'])->phone_normalized)->toBe('85512345678');
});

it('searches by name or phone digits, and pages', function () {
    customerAgreement(['buyer_name' => 'Sokha Lim', 'buyer_phone' => '098 765 432']);
    customerAgreement(['buyer_name' => 'Dara', 'buyer_phone' => '012 345 678']);
    $this->actingAs($this->staff);

    expect($this->getJson('/api/v1/customers?search=sokha')->json('data.*.phone_key'))->toBe(['098765432'])
        ->and($this->getJson('/api/v1/customers?search='.urlencode('345 6'))->json('data.*.phone_key'))->toBe(['012345678'])
        ->and($this->getJson('/api/v1/customers')->json('meta.next_cursor'))->toBeNull();
});

it('pages by number with a total, searched or not', function () {
    foreach (['Sokha', 'Dara', 'Vibol', 'Sophea', 'Sok Chan'] as $i => $name) {
        customerAgreement(['buyer_name' => $name, 'buyer_phone' => '01200000'.$i]);
    }
    $this->actingAs($this->staff);

    $first = $this->getJson('/api/v1/customers?page=1&per_page=2')->assertOk();
    expect($first->json('meta'))->toMatchArray(['current_page' => 1, 'last_page' => 3, 'per_page' => 2, 'total' => 5, 'from' => 1, 'to' => 2])
        ->and($first->json('data'))->toHaveCount(2);

    $last = $this->getJson('/api/v1/customers?page=3&per_page=2')->assertOk();
    expect($last->json('meta'))->toMatchArray(['current_page' => 3, 'total' => 5, 'from' => 5, 'to' => 5])
        ->and($last->json('data'))->toHaveCount(1);

    // Every customer once across the pages, in the same order as one long page.
    $paged = collect([1, 2, 3])->flatMap(fn ($page) => $this->getJson("/api/v1/customers?page={$page}&per_page=2")->json('data.*.phone_key'))->all();
    expect($paged)->toBe($this->getJson('/api/v1/customers?per_page=100')->json('data.*.phone_key'));

    $searched = $this->getJson('/api/v1/customers?page=1&per_page=2&search=sok')->assertOk();
    expect($searched->json('meta'))->toMatchArray(['total' => 2, 'last_page' => 1]);

    // Past the end: nothing, with the real last page so the app can step back.
    $beyond = $this->getJson('/api/v1/customers?page=9&per_page=2')->assertOk();
    expect($beyond->json('data'))->toBe([])->and($beyond->json('meta'))->toMatchArray(['last_page' => 3, 'from' => null]);

    $this->getJson('/api/v1/customers?page=0')->assertUnprocessable();
});

it('shows one customer with their agreements, receipts and every name used', function () {
    customerReceipt(['customer_name' => 'Sokha', 'phone' => '098765432', 'final_total_cents' => 5000]);
    $agreement = customerAgreement(['buyer_name' => 'Sokha Lim', 'buyer_phone' => '098 765 432'], 10000);

    $this->actingAs($this->staff)->getJson('/api/v1/customers/098765432')
        ->assertOk()
        ->assertJsonPath('data.name', 'Sokha Lim')
        ->assertJsonPath('data.names', ['Sokha Lim', 'Sokha'])
        ->assertJsonPath('data.agreements.0.id', $agreement->id)
        ->assertJsonPath('data.agreements.0.total_paid_cents', 10000)
        ->assertJsonPath('data.receipts.0.final_total_cents', 5000)
        ->assertJsonPath('data.receipts_total_cents', 5000);

    $this->getJson('/api/v1/customers/011111111')->assertNotFound();
    $this->getJson('/api/v1/customers/abc')->assertNotFound();
});

it('suggests past buyers for the editor', function () {
    customerAgreement(['buyer_name' => 'Sokha Lim', 'buyer_phone' => '098 765 432']);
    customerReceipt(['customer_name' => 'Sokunthea', 'phone' => '077 111 222']);

    $this->actingAs($this->staff)->getJson('/api/v1/customers/suggestions?q=sok')
        ->assertOk()
        ->assertJsonCount(2, 'data')
        ->assertJsonFragment(['name' => 'Sokha Lim', 'phone' => '098 765 432']);
    $this->getJson('/api/v1/customers/suggestions?q=s')->assertUnprocessable();
});

it('leaves out Trash and does not count swapped or refunded money as paid', function () {
    customerAgreement(['buyer_name' => 'Gone', 'buyer_phone' => '099 999 999'])->delete();
    customerAgreement(['buyer_name' => 'Rithy', 'buyer_phone' => '088 888 888', 'status' => AgreementStatus::Refunded], 20000);

    $this->actingAs($this->staff);
    expect($this->getJson('/api/v1/customers')->json('data.*.phone_key'))->toBe(['088888888'])
        ->and($this->getJson('/api/v1/customers')->json('data.0.paid_cents'))->toBe(0);
});

it('needs a signed-in user', function () {
    $this->getJson('/api/v1/customers')->assertUnauthorized();
    $this->getJson('/api/v1/customers/suggestions?q=so')->assertUnauthorized();
});
