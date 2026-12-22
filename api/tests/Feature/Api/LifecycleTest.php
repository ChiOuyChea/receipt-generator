<?php

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\AgreementPaymentSlip;
use App\Models\Receipt;
use App\Models\User;
use App\Support\AgreementLifecycle;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\Activitylog\Models\Activity;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    Storage::fake('local');
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
});

afterEach(fn () => Carbon::setTestNow());

function activeAgreement(array $attributes = []): Agreement
{
    // Not the factory's active() state: it would overwrite approved_on with today.
    return Agreement::factory()->create(['status' => AgreementStatus::Active, 'total_price_cents' => 100000, 'approved_on' => '2026-08-01', ...$attributes]);
}

function addPayment(Agreement $agreement, int $cents, string $paidOn): AgreementPayment
{
    $payment = new AgreementPayment(['amount_cents' => $cents, 'paid_on' => $paidOn]);
    $payment->id = (string) Str::uuid();
    $payment->agreement_id = $agreement->id;
    $payment->save();

    return $payment;
}

function attentionOn(Agreement $agreement, string $today): array
{
    return AgreementLifecycle::for($agreement->fresh(), Carbon::parse($today))['attention'];
}

function lastEvent(Agreement $agreement): ?Activity
{
    return Activity::query()->where('subject_id', $agreement->id)->latest('id')->first();
}

describe('clause 4: reminder, reply window and termination', function () {
    it('is due exactly three calendar months after the last activity, clamped to the month end', function (string $anchor, string $dayBefore, string $dueOn) {
        $agreement = activeAgreement(['approved_on' => $anchor]);

        expect(attentionOn($agreement, $dayBefore))->toBe([])
            ->and(attentionOn($agreement, $dueOn))->toBe(['reminder_due'])
            ->and(AgreementLifecycle::for($agreement->fresh(), Carbon::parse($dueOn))['reminder_due_from'])->toBe($dueOn);
    })->with([
        '30 Nov → 28 Feb' => ['2026-11-30', '2027-02-27', '2027-02-28'],
        'leap year: 30 Nov → 29 Feb' => ['2027-11-30', '2028-02-28', '2028-02-29'],
        '31 Aug → 30 Nov' => ['2026-08-31', '2026-11-29', '2026-11-30'],
        'mid-month' => ['2026-09-08', '2026-12-07', '2026-12-08'],
    ]);

    it('restarts the clock on a payment or a buyer reply, whichever is later', function () {
        $agreement = activeAgreement(['approved_on' => '2026-08-01']);
        expect(attentionOn($agreement, '2026-12-08'))->toBe(['reminder_due']);

        addPayment($agreement, 1000, '2026-10-01');
        expect(attentionOn($agreement, '2026-12-08'))->toBe([])
            ->and(attentionOn($agreement, '2027-01-01'))->toBe(['reminder_due']);

        $agreement->forceFill(['buyer_replied_on' => '2026-11-20'])->save();
        expect(attentionOn($agreement, '2027-01-01'))->toBe([])
            ->and(attentionOn($agreement, '2027-02-20'))->toBe(['reminder_due']);
    });

    it('refuses a reminder before one is due, and says from when', function () {
        $agreement = activeAgreement(['approved_on' => '2026-10-15']);

        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/reminders")
            ->assertUnprocessable()
            ->assertJsonPath('errors.status.0', 'No reminder is due yet. Clause 4 allows one from 15-01-2027, 3 months after the last payment.');
    });

    it('records the reminder, then counts down 7 days for a payment or reply', function () {
        $agreement = activeAgreement();
        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$agreement->id}")
            ->assertJsonPath('data.attention', ['reminder_due'])
            ->assertJsonPath('data.can.send_reminder', true)
            ->assertJsonPath('data.activity_anchor', '2026-08-01');

        $this->postJson("/api/v1/agreements/{$agreement->id}/reminders", ['sent_on' => '2026-12-08'])
            ->assertOk()
            ->assertJsonPath('data.reminder_sent_on', '2026-12-08')
            ->assertJsonPath('data.attention', ['awaiting_reply'])
            ->assertJsonPath('data.reply_by', '2026-12-15')
            ->assertJsonPath('data.reply_days_left', 7)
            ->assertJsonPath('data.can.send_reminder', false);

        expect(lastEvent($agreement)->event)->toBe('reminder_sent')
            ->and(attentionOn($agreement, '2026-12-15'))->toBe(['awaiting_reply'])
            ->and(attentionOn($agreement, '2026-12-16'))->toBe(['termination_eligible']);
    });

    it('clears the reminder when the buyer pays or replies after it', function (string $action) {
        $agreement = activeAgreement(['reminder_sent_on' => '2026-12-01']);
        expect(attentionOn($agreement, '2026-12-10'))->toBe(['termination_eligible']);

        $action === 'pays'
            ? addPayment($agreement, 1000, '2026-12-01')
            : $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/buyer-replied", ['replied_on' => '2026-12-08', 'note' => 'Will pay on Friday'])->assertOk();

        expect(attentionOn($agreement, '2026-12-10'))->toBe([]);
    })->with(['pays', 'replies']);

    it('logs the buyer reply with its note', function () {
        $agreement = activeAgreement(['reminder_sent_on' => '2026-12-01']);
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/buyer-replied", ['note' => 'Will pay on Friday'])
            ->assertOk()->assertJsonPath('data.buyer_replied_on', '2026-12-08');

        expect(lastEvent($agreement)->properties['note'])->toBe('Will pay on Friday');
    });
});

describe('clause 2: delivery', function () {
    it('flags delivery due within 2 days, then overdue, until handed over', function () {
        $agreement = Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-11-01', 'paid_in_full_on' => '2026-12-01', 'delivery_days' => 7]);

        expect(attentionOn($agreement, '2026-12-05'))->toBe([])
            ->and(attentionOn($agreement, '2026-12-06'))->toBe(['delivery_due_soon'])
            ->and(attentionOn($agreement, '2026-12-08'))->toBe(['delivery_due_soon'])
            ->and(attentionOn($agreement, '2026-12-09'))->toBe(['delivery_overdue']);

        $agreement->forceFill(['handed_over_on' => '2026-12-08'])->save();
        expect(attentionOn($agreement, '2026-12-09'))->toBe([]);
    });
});

describe('list filters and the dashboard', function () {
    it('finds the same agreements in SQL as the rules for one agreement, day by day', function () {
        $agreements = collect([
            activeAgreement(['approved_on' => '2026-09-08']),
            activeAgreement(['approved_on' => '2026-09-01', 'reminder_sent_on' => '2026-12-05']),
            activeAgreement(['approved_on' => '2026-08-01', 'reminder_sent_on' => '2026-11-25']),
            activeAgreement(['approved_on' => '2026-08-01', 'reminder_sent_on' => '2026-11-25', 'buyer_replied_on' => '2026-11-30']),
            activeAgreement(['approved_on' => '2026-11-30']),
            Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-10-01', 'paid_in_full_on' => '2026-12-03', 'delivery_days' => 7]),
            Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-10-01', 'paid_in_full_on' => '2026-11-20', 'delivery_days' => 7]),
            Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-10-01', 'paid_in_full_on' => '2026-11-20', 'delivery_days' => 7, 'handed_over_on' => '2026-11-25']),
            Agreement::factory()->status(AgreementStatus::Terminated)->create(['approved_on' => '2026-01-01']),
            Agreement::factory()->create(),
        ]);
        addPayment($agreements[0], 1000, '2026-10-20');
        addPayment($agreements[4], 1000, '2027-01-05');

        foreach (['2026-12-08', '2026-12-10', '2026-12-13', '2027-01-20', '2027-03-01'] as $day) {
            foreach ([...AgreementLifecycle::FLAGS, 'any'] as $flag) {
                $sql = Agreement::query()->tap(fn ($q) => AgreementLifecycle::scope($q, $flag, Carbon::parse($day)))->pluck('id')->sort()->values()->all();
                $php = $agreements->filter(function (Agreement $a) use ($flag, $day) {
                    $attention = attentionOn($a, $day);

                    return $flag === 'any' ? $attention !== [] : in_array($flag, $attention, true);
                })->pluck('id')->sort()->values()->all();

                expect($sql)->toBe($php, "{$flag} on {$day}");
            }
        }
    });

    it('filters the list by attention and sorts by what is left, what is paid or longest inactive', function () {
        $due = activeAgreement(['approved_on' => '2026-08-01', 'total_price_cents' => 50000]);
        $fresh = activeAgreement(['approved_on' => '2026-12-01', 'total_price_cents' => 90000]);
        $old = activeAgreement(['approved_on' => '2026-06-01', 'total_price_cents' => 20000]);
        addPayment($fresh, 10000, '2026-12-05');
        $draft = Agreement::factory()->create(['total_price_cents' => 500000]);

        $this->actingAs($this->staff);
        expect(collect($this->getJson('/api/v1/agreements?attention=reminder_due')->json('data'))->pluck('id')->sort()->values()->all())
            ->toBe(collect([$due->id, $old->id])->sort()->values()->all());

        // A draft owes nothing yet, whatever its price: it sorts after the active ones.
        $this->getJson('/api/v1/agreements?sort=remaining')->assertJsonPath('data.0.id', $fresh->id)->assertJsonPath('data.2.id', $old->id)->assertJsonPath('data.3.id', $draft->id);
        $this->getJson('/api/v1/agreements?sort=inactive')->assertJsonPath('data.0.id', $old->id)->assertJsonPath('data.2.id', $fresh->id)->assertJsonPath('data.3.id', $draft->id);

        $page1 = $this->getJson('/api/v1/agreements?sort=remaining&per_page=2')->assertJsonCount(2, 'data')->assertJsonPath('meta.next_cursor', 'p2');
        $this->getJson('/api/v1/agreements?sort=remaining&per_page=2&cursor=p2')->assertJsonCount(2, 'data')->assertJsonPath('meta.next_cursor', null)->assertJsonPath('data.0.id', $old->id);
        expect($page1->json('data.0.id'))->toBe($fresh->id);

        // Most paid by share of the price, whatever the status: 90% of $200 before 50% of $500,
        // though less money. Equal shares put more money first; no price yet sorts last.
        addPayment($due, 25000, '2026-12-06');
        addPayment($old, 18000, '2026-12-06');
        $small = activeAgreement(['total_price_cents' => 10000]);
        addPayment($small, 5000, '2026-12-06');
        $unpriced = Agreement::factory()->create(['total_price_cents' => null]);
        $this->getJson('/api/v1/agreements?sort=paid')->assertJsonCount(6, 'data')
            ->assertJsonPath('data.0.id', $old->id)
            ->assertJsonPath('data.1.id', $due->id)
            ->assertJsonPath('data.2.id', $small->id)
            ->assertJsonPath('data.3.id', $fresh->id)
            ->assertJsonPath('data.4.id', $draft->id)
            ->assertJsonPath('data.5.id', $unpriced->id);
    });

    it('pages by number with a total, in the same order as cursor pages, for every sort', function () {
        foreach ([[50000, 25000], [90000, 10000], [20000, 18000], [10000, 5000], [30000, 0]] as [$price, $paid]) {
            $agreement = activeAgreement(['total_price_cents' => $price]);
            if ($paid > 0) {
                addPayment($agreement, $paid, '2026-12-06');
            }
        }
        Agreement::factory()->create(['total_price_cents' => null]);
        $this->actingAs($this->staff);

        foreach (['recent', 'remaining', 'paid', 'inactive', 'next_payment'] as $sort) {
            $all = $this->getJson("/api/v1/agreements?sort={$sort}&per_page=100")->json('data.*.id');
            $first = $this->getJson("/api/v1/agreements?sort={$sort}&page=1&per_page=4")->assertOk();
            expect($first->json('meta'))->toMatchArray(['current_page' => 1, 'last_page' => 2, 'per_page' => 4, 'total' => 6, 'from' => 1, 'to' => 4], $sort);
            $second = $this->getJson("/api/v1/agreements?sort={$sort}&page=2&per_page=4")->assertOk();
            expect($second->json('meta'))->toMatchArray(['current_page' => 2, 'from' => 5, 'to' => 6], $sort)
                ->and([...$first->json('data.*.id'), ...$second->json('data.*.id')])->toBe($all, $sort);
        }

        // Filters still apply, and the total counts only what matches.
        $this->getJson('/api/v1/agreements?status=draft&page=1')->assertJsonPath('meta.total', 1)->assertJsonPath('meta.last_page', 1);
        $this->getJson('/api/v1/agreements?page=5&per_page=4')->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('meta.last_page', 2);
        $this->getJson('/api/v1/agreements?page=0')->assertUnprocessable();
    });

    it('reports outstanding money, payments this month and what needs attention', function () {
        $a = activeAgreement(['total_price_cents' => 100000, 'approved_on' => '2026-08-01']);
        $b = activeAgreement(['total_price_cents' => 50000, 'approved_on' => '2026-11-01']);
        addPayment($a, 30000, '2026-12-02');
        addPayment($a, 10000, '2026-11-30');
        addPayment($b, 5000, '2026-12-01')->delete();
        $trashed = activeAgreement();
        addPayment($trashed, 7000, '2026-12-03');
        $trashed->delete();
        Agreement::factory()->status(AgreementStatus::Paid)->create(['paid_in_full_on' => '2026-11-01', 'delivery_days' => 7]);

        $this->actingAs($this->staff)->getJson('/api/v1/agreements/summary')
            ->assertOk()
            ->assertJsonPath('data.outstanding_cents', 60000 + 50000)
            ->assertJsonPath('data.collected_this_month_cents', 30000)
            ->assertJsonPath('data.attention.total', 1)
            ->assertJsonPath('data.attention.reminder_due', 0)
            ->assertJsonPath('data.attention.delivery_overdue', 1)
            ->assertJsonPath('data.counts.active', 2);
    });
});

describe('closing and reopening', function () {
    it('terminates an active agreement, keeping its payments, and notes whether clause 4 was met', function () {
        $agreement = activeAgreement(['reminder_sent_on' => '2026-11-20']);
        addPayment($agreement, 35000, '2026-08-10');
        $version = $agreement->fresh()->lock_version;

        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/terminate", ['reason' => 'inactivity', 'note' => 'No answer', 'confirm' => true])
            ->assertOk()
            ->assertJsonPath('data.status', 'terminated')
            ->assertJsonPath('data.close_reason', 'inactivity')
            ->assertJsonPath('data.closed_on', '2026-12-08')
            ->assertJsonPath('data.total_paid_cents', 35000)
            ->assertJsonPath('data.can.reopen', true)
            ->assertJsonPath('data.lock_version', $version + 1);

        expect(lastEvent($agreement)->properties->toArray())->toMatchArray(['reason' => 'inactivity', 'clause4_met' => true, 'total_paid_cents' => 35000]);
    });

    it('needs a known reason and the confirmation tick to terminate', function (array $body, string $field) {
        $agreement = activeAgreement();
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/terminate", ['reason' => 'buyer_withdrew', 'confirm' => true, ...$body])
            ->assertUnprocessable()->assertJsonValidationErrors([$field]);
    })->with([
        'no reason' => [['reason' => null], 'reason'],
        'unknown reason' => [['reason' => 'bored'], 'reason'],
        'not confirmed' => [['confirm' => false], 'confirm'],
        'future date' => [['closed_on' => '2026-12-09'], 'closed_on'],
    ]);

    it('refunds (clause 5) what was paid, or less, but never more', function () {
        $agreement = activeAgreement();
        addPayment($agreement, 40000, '2026-10-01');
        $this->actingAs($this->staff);

        $this->postJson("/api/v1/agreements/{$agreement->id}/refund", ['amount' => 400.01])
            ->assertUnprocessable()->assertJsonPath('errors.amount.0', 'The refund cannot be more than the $400.00 paid.');

        $this->postJson("/api/v1/agreements/{$agreement->id}/refund", ['amount' => 400, 'method' => 'aba', 'note' => 'Out of stock'])
            ->assertOk()
            ->assertJsonPath('data.status', 'refunded')
            ->assertJsonPath('data.refund_amount_cents', 40000)
            ->assertJsonPath('data.refund_method', 'aba')
            ->assertJsonPath('data.close_reason', 'seller_refund');
    });

    it('will not refund nothing, or after hand-over', function () {
        $unpaid = activeAgreement();
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$unpaid->id}/refund", ['amount' => 1])
            ->assertUnprocessable()->assertJsonPath('errors.status.0', 'Nothing has been paid yet, so there is nothing to refund. Cancel the agreement instead.');

        $delivered = Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-10-01', 'paid_in_full_on' => '2026-11-01', 'handed_over_on' => '2026-11-05']);
        addPayment($delivered, 100000, '2026-11-01');
        $this->postJson("/api/v1/agreements/{$delivered->id}/refund", ['amount' => 1])->assertUnprocessable()->assertJsonValidationErrors(['status']);
    });

    it('cancels a draft or an unpaid approved agreement, but not one with payments', function () {
        $this->actingAs($this->staff);
        $draft = Agreement::factory()->create();
        $this->postJson("/api/v1/agreements/{$draft->id}/cancel", ['note' => 'Buyer changed mind'])->assertOk()->assertJsonPath('data.status', 'cancelled');

        $unpaid = activeAgreement();
        $this->getJson("/api/v1/agreements/{$unpaid->id}")->assertJsonPath('data.can.cancel', true);
        $this->postJson("/api/v1/agreements/{$unpaid->id}/cancel")->assertOk();

        $paid = activeAgreement();
        addPayment($paid, 100, '2026-12-01');
        $this->getJson("/api/v1/agreements/{$paid->id}")->assertJsonPath('data.can.cancel', false);
        $this->postJson("/api/v1/agreements/{$paid->id}/cancel")->assertUnprocessable()->assertJsonValidationErrors(['status']);
    });

    it('reopens to the state the payments say, with a reason, and clears the old closing', function (string $setup, string $expected) {
        $agreement = match ($setup) {
            'cancelled draft' => Agreement::factory()->status(AgreementStatus::Cancelled)->create(['closed_on' => '2026-12-01', 'close_reason' => 'cancelled']),
            'terminated' => activeAgreement(['status' => 'terminated', 'reminder_sent_on' => '2026-11-01', 'closed_on' => '2026-12-01', 'close_reason' => 'inactivity']),
            'refunded after paying in full' => activeAgreement(['status' => 'refunded', 'paid_in_full_on' => '2026-11-10', 'closed_on' => '2026-12-01', 'close_reason' => 'seller_refund', 'refund_amount_cents' => 100000, 'refund_method' => 'cash']),
        };
        if ($setup === 'refunded after paying in full') {
            addPayment($agreement, 100000, '2026-11-10');
        }

        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/reopen", ['reason' => ''])->assertUnprocessable()->assertJsonValidationErrors(['reason']);
        $this->postJson("/api/v1/agreements/{$agreement->id}/reopen", ['reason' => 'Buyer came back'])
            ->assertOk()
            ->assertJsonPath('data.status', $expected)
            ->assertJsonPath('data.closed_on', null)
            ->assertJsonPath('data.close_reason', null)
            ->assertJsonPath('data.refund_amount_cents', null)
            ->assertJsonPath('data.reminder_sent_on', null);

        expect(lastEvent($agreement)->properties['reason'])->toBe('Buyer came back')
            ->and(lastEvent($agreement)->properties['closed']['status'])->not->toBeNull();
    })->with([
        ['cancelled draft', 'draft'],
        ['terminated', 'active'],
        ['refunded after paying in full', 'paid'],
    ]);

    it('only reopens closed agreements', function () {
        $agreement = activeAgreement();
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/reopen", ['reason' => 'why not'])->assertUnprocessable()->assertJsonValidationErrors(['status']);
    });
});

describe('hand-over', function () {
    it('marks a paid agreement handed over, and can undo it', function () {
        $agreement = Agreement::factory()->status(AgreementStatus::Paid)->create(['approved_on' => '2026-11-01', 'paid_in_full_on' => '2026-12-05', 'delivery_days' => 7]);
        $this->actingAs($this->staff);

        $this->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.can.hand_over', true)->assertJsonPath('data.delivery_days_left', 4);
        $this->postJson("/api/v1/agreements/{$agreement->id}/hand-over", ['handed_over_on' => '2026-12-08', 'note' => 'Picked up in store'])
            ->assertOk()
            ->assertJsonPath('data.handed_over_on', '2026-12-08')
            ->assertJsonPath('data.handed_over_by.name', $this->staff->name)
            ->assertJsonPath('data.attention', [])
            ->assertJsonPath('data.can.undo_hand_over', true)
            ->assertJsonPath('data.can.refund', false);

        $this->postJson("/api/v1/agreements/{$agreement->id}/hand-over")->assertUnprocessable();
        $this->deleteJson("/api/v1/agreements/{$agreement->id}/hand-over")->assertOk()->assertJsonPath('data.handed_over_on', null);
        expect(lastEvent($agreement)->event)->toBe('hand_over_undone');
    });

    it('needs the agreement to be paid in full', function () {
        $agreement = activeAgreement();
        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$agreement->id}/hand-over")
            ->assertUnprocessable()->assertJsonPath('errors.status.0', 'Only an agreement that is paid in full can be handed over.');
    });

    it('links the receipt made at hand-over to the agreement', function () {
        $agreement = Agreement::factory()->status(AgreementStatus::Paid)->create(['handed_over_on' => '2026-12-08']);
        $receipt = fn (string $id) => [
            'id' => $id, 'template_type' => 'standard', 'phone' => '098 765 432', 'delivery_address' => 'Phnom Penh',
            'delivery_fee' => 2, 'notes' => "Paid in installments · {$agreement->number}", 'agreement_id' => $agreement->id,
            'items' => [['name' => 'iPhone', 'quantity' => 1, 'unit_price' => 1000]],
        ];

        $first = $this->actingAs($this->staff)->postJson('/api/v1/receipts', $receipt((string) Str::uuid()))->assertCreated()->json('data');
        $this->getJson("/api/v1/agreements/{$agreement->id}")->assertJsonPath('data.receipt.number', $first['receipt_number']);

        $this->postJson('/api/v1/receipts', $receipt((string) Str::uuid()))->assertCreated();
        expect($agreement->fresh()->receipt_id)->toBe($first['id'])
            ->and(lastEvent($agreement)->event)->toBe('receipt_created');
    });

    it('refuses to link a receipt to an agreement in Trash', function () {
        $agreement = Agreement::factory()->create();
        $agreement->delete();
        $this->actingAs($this->staff)->postJson('/api/v1/receipts', [
            'id' => (string) Str::uuid(), 'template_type' => 'standard', 'phone' => '1', 'delivery_address' => 'x', 'delivery_fee' => 0,
            'agreement_id' => $agreement->id, 'items' => [['name' => 'A', 'quantity' => 1, 'unit_price' => 1]],
        ])->assertUnprocessable()->assertJsonValidationErrors(['agreement_id']);
    });
});

describe('permissions', function () {
    it('needs a signed-in user for every clause action', function (string $path) {
        $agreement = activeAgreement();
        $this->postJson("/api/v1/agreements/{$agreement->id}/{$path}")->assertUnauthorized();
    })->with(['reminders', 'buyer-replied', 'terminate', 'refund', 'cancel', 'reopen', 'hand-over']);

    it('keeps Trash and export for the owner', function (string $method, string $path) {
        $this->actingAs($this->staff)->json($method, "/api/v1/{$path}")->assertForbidden();
    })->with([
        ['GET', 'trash'],
        ['GET', 'export'],
        ['GET', 'export/agreements.csv'],
        ['GET', 'export/payments.csv'],
    ]);
});

describe('trash', function () {
    it('lists deleted agreements and receipts, newest first', function () {
        $agreement = activeAgreement();
        addPayment($agreement, 2500, '2026-12-01');
        $agreement->delete();
        $receipt = Receipt::query()->create(['receipt_number' => 'ChiOuy-20261208', 'issued_on' => '2026-12-08', 'template_type' => 'standard', 'final_total_cents' => 1200, 'subtotal_cents' => 1200, 'total_quantity' => 1, 'delivery_fee_cents' => 0, 'discount_cents' => 0]);
        $receipt->delete();

        $this->actingAs($this->owner)->getJson('/api/v1/trash')
            ->assertOk()
            ->assertJsonPath('data.agreements.0.id', $agreement->id)
            ->assertJsonPath('data.agreements.0.total_paid_cents', 2500)
            ->assertJsonPath('data.receipts.0.receipt_number', 'ChiOuy-20261208');
    });

    it('deletes an agreement forever with its payments and slip photos, only from Trash', function () {
        $agreement = activeAgreement();
        $payment = addPayment($agreement, 2500, '2026-12-01');
        $path = UploadedFile::fake()->image('slip.jpg')->store("slips/{$agreement->id}", 'local');
        $payment->slips()->create(['path' => $path, 'position' => 1]);

        $this->actingAs($this->owner)->deleteJson("/api/v1/trash/agreements/{$agreement->id}")->assertUnprocessable();

        $agreement->delete();
        $this->deleteJson("/api/v1/trash/agreements/{$agreement->id}")->assertNoContent();

        expect(Agreement::withTrashed()->find($agreement->id))->toBeNull()
            ->and(AgreementPayment::withTrashed()->where('agreement_id', $agreement->id)->count())->toBe(0)
            ->and(AgreementPaymentSlip::query()->count())->toBe(0);
        Storage::disk('local')->assertMissing($path);
    });

    it('deletes a receipt forever, only from Trash', function () {
        $receipt = Receipt::query()->create(['receipt_number' => 'R-1', 'issued_on' => '2026-12-08', 'template_type' => 'standard', 'final_total_cents' => 1, 'subtotal_cents' => 1, 'total_quantity' => 1, 'delivery_fee_cents' => 0, 'discount_cents' => 0]);

        $this->actingAs($this->owner)->deleteJson("/api/v1/trash/receipts/{$receipt->id}")->assertUnprocessable();
        $receipt->delete();
        $this->deleteJson("/api/v1/trash/receipts/{$receipt->id}")->assertNoContent();
        expect(Receipt::withTrashed()->find($receipt->id))->toBeNull();
    });
});

describe('export', function () {
    it('exports everything as JSON, without passwords or Trash', function () {
        $agreement = activeAgreement(['buyer_name' => 'សុខា']);
        addPayment($agreement, 2500, '2026-12-01');
        activeAgreement(['number' => 'AGR-GONE'])->delete();

        $response = $this->actingAs($this->owner)->get('/api/v1/export')->assertOk();
        expect($response->headers->get('content-disposition'))->toContain('receipt-pdf-export-2026-12-08.json');

        $data = json_decode($response->streamedContent(), true);
        expect($data['agreements'])->toHaveCount(1)
            ->and($data['agreements'][0]['buyer_name'])->toBe('សុខា')
            ->and($data['agreements'][0]['payments'][0]['amount_cents'])->toBe(2500)
            ->and($data['users'][0])->not->toHaveKey('password')
            ->and($data['shop'])->toHaveKey('agreement_number_prefix');
    });

    it('exports agreements and payments as spreadsheet-safe CSV', function () {
        $agreement = activeAgreement(['buyer_name' => '=HYPERLINK("evil")', 'number' => 'AGR-0042']);
        addPayment($agreement, 2500, '2026-12-01');

        $agreements = $this->actingAs($this->owner)->get('/api/v1/export/agreements.csv')->assertOk()->streamedContent();
        expect($agreements)->toStartWith("\xEF\xBB\xBFnumber,status,model")
            ->toContain('AGR-0042,active')
            ->toContain("'=HYPERLINK")
            ->toContain('1000.00,25.00,975.00,1,2026-12-01');

        $payments = $this->get('/api/v1/export/payments.csv')->streamedContent();
        expect($payments)->toContain('AGR-0042')->toContain('2026-12-01,25.00');
    });
});
