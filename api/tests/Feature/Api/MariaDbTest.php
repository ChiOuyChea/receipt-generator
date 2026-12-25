<?php

use App\Models\Agreement;
use App\Models\Product;
use App\Models\Receipt;
use App\Models\User;
use App\Support\AgreementLifecycle;
use App\Support\Counters;
use App\Support\Sql;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

// What MariaDB does differently from PostgreSQL, which the app was first built on: empty dates,
// date sums, sorting of empty values, text comparison, and the checks on each table.

beforeEach(function () {
    $this->owner = User::factory()->owner()->create();
    $this->actingAs($this->owner);
});

/** A payment saved directly, on a given day. */
function mdbPayment(Agreement $agreement, string $paidOn, int $cents = 1000): string
{
    DB::table('agreement_payments')->insert([
        'id' => $id = (string) Str::uuid(), 'agreement_id' => $agreement->id, 'amount_cents' => $cents,
        'currency' => 'USD', 'paid_on' => $paidOn, 'created_at' => now(), 'updated_at' => now(),
    ]);

    return $id;
}

describe('dates', function () {
    it('takes the latest date, ignoring the empty ones', function (array $dates, ?string $latest) {
        $sql = Sql::latestDate(...array_map(fn (?string $date) => $date === null ? 'cast(null as date)' : "date '{$date}'", $dates));

        expect(DB::selectOne("select {$sql} as latest")->latest)->toBe($latest);
    })->with([
        'all set' => [['2026-01-31', '2026-03-01', '2026-02-10'], '2026-03-01'],
        'some empty' => [[null, '2026-02-10', null], '2026-02-10'],
        'all empty' => [[null, null], null],
    ]);

    it('gives every attention flag in SQL exactly as in PHP, whatever dates are missing', function () {
        $agreements = [];
        foreach ([['day', 30], ['week', 2], ['month', 1], [null, null]] as [$unit, $every]) {
            foreach (['2025-11-30', '2026-01-31'] as $approved) {
                foreach ([null, '2026-02-28'] as $paid) {
                    foreach ([null, '2026-03-05'] as $replied) {
                        foreach ([null, '2026-03-02', '2026-04-29'] as $reminder) {
                            $agreement = Agreement::factory()->active()->create(['payment_unit' => $unit, 'payment_every' => $every, 'created_by' => $this->owner->id]);
                            $agreement->forceFill(['approved_on' => $approved, 'buyer_replied_on' => $replied, 'reminder_sent_on' => $reminder])->save();
                            if ($paid) {
                                mdbPayment($agreement, $paid);
                            }
                            $agreements[] = $agreement->id;
                        }
                    }
                }
            }
        }
        foreach ([1, 7, 30, 365] as $days) {
            $agreement = Agreement::factory()->create(['delivery_days' => $days, 'created_by' => $this->owner->id]);
            $agreement->forceFill(['status' => 'paid', 'paid_in_full_on' => '2026-01-31'])->save();
        }

        // Month ends, a leap-free February, the days around each limit, and far ahead.
        foreach (['2026-02-01', '2026-02-28', '2026-03-01', '2026-03-30', '2026-04-30', '2026-05-05', '2026-05-28', '2026-06-05', '2027-01-31'] as $day) {
            $today = CarbonImmutable::parse($day);
            $expected = array_fill_keys(AgreementLifecycle::FLAGS, []);
            foreach (Agreement::query()->withBalance()->orderBy('id')->get() as $agreement) {
                foreach (AgreementLifecycle::for($agreement, $today)['attention'] as $flag) {
                    $expected[$flag][] = $agreement->id;
                }
            }
            foreach (AgreementLifecycle::FLAGS as $flag) {
                $query = Agreement::query()->orderBy('id');
                AgreementLifecycle::scope($query, $flag, $today);
                expect($query->pluck('id')->all())->toBe($expected[$flag], "{$flag} on {$day}");
            }
        }
    });

    it('works out the next payment date in SQL as in PHP at month ends', function (string $from, string $unit, int $every) {
        $agreement = Agreement::factory()->active()->create(['payment_unit' => $unit, 'payment_every' => $every]);
        $agreement->forceFill(['approved_on' => $from])->save();

        $sql = Agreement::query()->selectRaw(AgreementLifecycle::nextPaymentSql().' as next_on')->toBase()->value('next_on');
        expect($sql)->toBe(AgreementLifecycle::for($agreement->fresh())['next_payment_on']);
    })->with([['2026-01-31', 'month', 1], ['2024-01-31', 'month', 1], ['2026-08-31', 'month', 6], ['2026-12-31', 'day', 365], ['2026-12-28', 'week', 52]]);
});

describe('sorting', function () {
    it('keeps shares paid that are nearly equal apart, and puts agreements without a price last', function () {
        $make = function (?int $price, int $paid) {
            $agreement = Agreement::factory()->active()->create(['total_price_cents' => $price]);
            if ($paid) {
                mdbPayment($agreement, '2026-01-10', $paid);
            }

            return $agreement->id;
        };
        $none = $make(null, 0);
        $less = $make(9999999, 3333332);
        $more = $make(3, 1);

        expect(collect($this->getJson('/api/v1/agreements?sort=paid')->assertOk()->json('data'))->pluck('id')->all())->toBe([$more, $less, $none]);
    });

    it('puts agreements that have no date last', function () {
        $draft = Agreement::factory()->create();
        $active = Agreement::factory()->active()->create();

        expect(collect($this->getJson('/api/v1/agreements?sort=inactive')->assertOk()->json('data'))->pluck('id')->all())->toBe([$active->id, $draft->id]);
    });

    it('lists the team whatever the capitals', function () {
        User::query()->whereKey($this->owner->id)->update(['name' => 'Owner']);
        foreach (['bora', 'Chan', 'Anna'] as $name) {
            User::factory()->create(['name' => $name]);
        }

        expect(collect($this->getJson('/api/v1/users')->assertOk()->json('data'))->pluck('name')->all())->toBe(['Owner', 'Anna', 'bora', 'Chan']);
    });
});

describe('text', function () {
    it('keeps Khmer spellings and accents apart, letter for letter', function () {
        // Vowel signs, a subscript and a trailing sign: looser collations treat some as equal.
        $names = ['កា', 'កិ', 'កី', 'ក', 'ក្ក', 'កំ', 'cafe', 'café'];
        foreach ($names as $name) {
            DB::table('products')->insert(['id' => (string) Str::uuid(), 'name' => $name, 'name_key' => Product::nameKey($name), 'price_cents' => 100]);
        }

        foreach ($names as $name) {
            expect(DB::table('products')->where('name_key', $name)->pluck('name')->all())->toBe([$name]);
        }
        expect(DB::table('products')->distinct()->count('name'))->toBe(count($names));
    });

    it('finds Khmer and Latin names by part, ignoring capitals', function (string $term, bool $found) {
        Receipt::factory()->create(['customer_name' => 'សុខ Dara 100%']);

        expect(Receipt::query()->search($term)->exists())->toBe($found);
    })->with([['សុខ', true], ['សុ', true], ['សូ', false], ['dARA', true], ['100%', true], ['1%0', false], ['Dar_', false]]);
});

describe('numbers', function () {
    it('counts each key from 1, and gives a value back when the save fails', function () {
        expect([Counters::next('receipt:a'), Counters::next('receipt:a'), Counters::next('receipt:b')])->toBe([1, 2, 1]);

        try {
            DB::transaction(function () {
                Counters::next('receipt:a');
                throw new RuntimeException;
            });
        } catch (RuntimeException) {
        }

        expect(Counters::current('receipt:a'))->toBe(2)->and(Counters::next('receipt:a'))->toBe(3);
    });
});

describe('checks', function () {
    it('refuses values outside the rules, even written directly', function (string $table, array $values) {
        $receipt = Receipt::factory()->create();
        DB::table('receipt_items')->insert(['receipt_id' => $receipt->id, 'position' => 9, 'name' => 'Case', 'quantity' => 1, 'unit_price_cents' => 100]);
        DB::table('products')->insert(['id' => (string) Str::uuid(), 'name' => 'Case', 'name_key' => 'case', 'price_cents' => 100]);
        mdbPayment(Agreement::factory()->active()->create(), '2026-01-10');

        expect(fn () => DB::table($table)->update($values))->toThrow(QueryException::class, 'CONSTRAINT');
    })->with([
        'user role' => ['users', ['role' => 'admin']],
        'one shop row' => ['shop_settings', ['id' => 2]],
        'shop delivery days' => ['shop_settings', ['default_delivery_days' => 0]],
        'shop schedule without a unit' => ['shop_settings', ['default_payment_every' => 1]],
        'receipt origin' => ['receipts', ['origin' => 'x']],
        'receipt amount' => ['receipts', ['discount_cents' => -1]],
        'receipt status' => ['receipts', ['status' => 'lost']],
        'line amount' => ['receipt_items', ['unit_price_cents' => -1]],
        'line warranty without a unit' => ['receipt_items', ['warranty_value' => 1]],
        'agreement status' => ['agreements', ['status' => 'x']],
        'agreement close reason' => ['agreements', ['close_reason' => 'x']],
        'agreement price' => ['agreements', ['total_price_cents' => -1]],
        'agreement delivery days' => ['agreements', ['delivery_days' => 366]],
        'agreement refund method' => ['agreements', ['refund_method' => 'x']],
        'agreement schedule out of range' => ['agreements', ['payment_every' => 13, 'payment_unit' => 'month']],
        'payment amount' => ['agreement_payments', ['amount_cents' => 0]],
        'payment method' => ['agreement_payments', ['method' => 'x']],
        'payment currency' => ['agreement_payments', ['currency' => 'EUR']],
        'riel without an amount' => ['agreement_payments', ['currency' => 'KHR', 'amount_khr' => 0, 'khr_rate' => 4100]],
        'product price' => ['products', ['price_cents' => -1]],
        'product warranty out of range' => ['products', ['warranty_value' => 11, 'warranty_unit' => 'year']],
    ]);

    it('refuses a payment confirmed by someone at no time', function () {
        $id = mdbPayment(Agreement::factory()->active()->create(), '2026-01-10');

        expect(fn () => DB::table('agreement_payments')->where('id', $id)->update(['confirmed_by' => $this->owner->id]))->toThrow(QueryException::class, 'CONSTRAINT');
    });
});

it('counts a row an update finds, even when nothing in it changes', function () {
    expect(DB::table('users')->where('id', $this->owner->id)->update(['role' => 'owner']))->toBe(1);
});

it('exports each payment once when many share the same day and time', function () {
    $agreement = Agreement::factory()->active()->create();
    $this->travelTo('2026-12-11 10:00:00');
    $ids = collect(range(1, 450))->map(fn () => mdbPayment($agreement, '2026-12-11'));

    $export = json_decode($this->get('/api/v1/export')->assertOk()->streamedContent(), true);
    expect(collect($export['agreements'][0]['payments'])->pluck('id')->all())->toBe($ids->sort()->values()->all())
        ->and(substr_count($this->get('/api/v1/export/payments.csv')->streamedContent(), '2026-12-11,'))->toBe(450);
});
