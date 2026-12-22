<?php

use App\Enums\AgreementStatus;
use App\Http\Controllers\Api\V1\PublicAgreementController;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\AgreementTemplate;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-12-08 10:00', 'Asia/Phnom_Penh'));
    $this->staff = User::factory()->create();
    $this->owner = User::factory()->owner()->create();
    $this->agreement = Agreement::factory()->create([
        'status' => AgreementStatus::Active, 'approved_on' => '2026-11-01', 'total_price_cents' => 100000,
        'buyer_name' => 'Sokha', 'buyer_phone' => '098 765 432', 'internal_note' => 'Owes us a favour',
    ]);
    $payment = new AgreementPayment(['amount_cents' => 35000, 'paid_on' => '2026-11-10', 'note' => 'paid by sister', 'currency' => 'KHR', 'amount_khr' => 1435000, 'khr_rate' => 4100]);
    $payment->id = (string) Str::uuid();
    $payment->agreement_id = $this->agreement->id;
    $payment->created_by = $this->staff->id;
    $payment->save();
});

afterEach(fn () => Carbon::setTestNow());

function v2Content(array $overrides = []): array
{
    return [
        'title' => 'លក្ខខណ្ឌថ្មី', 'productHeading' => 'ព័ត៌មានទំនិញ', 'modelLabel' => '- ម៉ូដែល៖', 'priceLabel' => '- តម្លៃសរុប៖ $',
        'priceNote' => '(មិនរួមបញ្ចូលថ្លៃដឹក)', 'buyerLabel' => '- អ្នកទិញ៖', 'sellerLabel' => '- អ្នកលក់៖',
        'clauses' => [
            ['heading' => '១. ការបង់ប្រាក់', 'text' => 'បង់តាមលទ្ធភាព។'],
            ['heading' => '២. ការប្រគល់', 'before' => 'ប្រគល់ក្នុង', 'after' => 'ថ្ងៃ។'],
        ],
        'footer' => ['draft' => 'សេចក្តីព្រាង', 'approved' => 'បានយល់ព្រម', 'blankNumber' => 'លេខ', 'blankDate' => 'កាលបរិច្ឆេទ', 'page' => 'ទំព័រ ១/១'],
        ...$overrides,
    ];
}

describe('buyer link', function () {
    it('turns on with a secret token, and the buyer page shows terms and payments only', function () {
        $token = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/share")
            ->assertOk()->json('data.share_token');
        expect($token)->toMatch('/^[A-Za-z0-9_-]{43}$/');

        auth()->guard('web')->logout();
        $response = $this->getJson("/api/v1/public/agreements/{$token}")->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow');

        $response->assertJsonPath('data.agreement.number', $this->agreement->number)
            ->assertJsonPath('data.agreement.buyer_phone', '098 ••• 432')
            ->assertJsonPath('data.agreement.total_paid_cents', 35000)
            ->assertJsonPath('data.agreement.remaining_cents', 65000)
            ->assertJsonPath('data.payments.0.number', 1)
            ->assertJsonPath('data.payments.0.amount_khr', 1435000)
            ->assertJsonPath('data.payments.0.remaining_after_cents', 65000);

        $body = $response->getContent();
        expect($body)->not->toContain('paid by sister')
            ->not->toContain('Owes us a favour')
            ->not->toContain($this->staff->name)
            ->not->toContain('slip');
    });

    it('stops working when turned off, and a new link is different', function () {
        $this->actingAs($this->staff);
        $first = $this->postJson("/api/v1/agreements/{$this->agreement->id}/share")->json('data.share_token');
        $this->deleteJson("/api/v1/agreements/{$this->agreement->id}/share")->assertOk()->assertJsonPath('data.share_token', null);
        $second = $this->postJson("/api/v1/agreements/{$this->agreement->id}/share")->json('data.share_token');

        expect($second)->not->toBe($first);
        $this->getJson("/api/v1/public/agreements/{$first}")->assertNotFound();
        $this->getJson("/api/v1/public/agreements/{$second}")->assertOk();
    });

    it('is not offered for drafts', function () {
        $draft = Agreement::factory()->create();
        $this->actingAs($this->staff)->getJson("/api/v1/agreements/{$draft->id}")->assertJsonPath('data.can.share', false);
        $this->postJson("/api/v1/agreements/{$draft->id}/share")->assertUnprocessable()->assertJsonValidationErrors(['status']);
    });

    it('answers 404 for unknown or malformed tokens', function () {
        $this->getJson('/api/v1/public/agreements/'.str_repeat('a', 43))->assertNotFound();
        $this->getJson('/api/v1/public/agreements/short')->assertNotFound();
    });

    it('hides a link once the agreement is in Trash', function () {
        $token = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/share")->json('data.share_token');
        $this->agreement->delete();
        $this->getJson("/api/v1/public/agreements/{$token}")->assertNotFound();
    });

    it('hides the middle of phone numbers', function (string $phone, string $masked) {
        expect(PublicAgreementController::maskPhone($phone))->toBe($masked);
    })->with([
        ['098 765 432', '098 ••• 432'],
        ['+855 12 345 678', '+855 ••• 678'],
        ['0987654321', '098•••321'],
        ['12345', '12345'],
    ]);
});

describe('wording versions', function () {
    it('lets the owner publish version 2, which new agreements then use', function () {
        $this->actingAs($this->owner)->postJson('/api/v1/agreement-templates', ['content' => v2Content(), 'note' => 'Shorter clauses'])
            ->assertCreated()->assertJsonPath('data.version', 2)->assertJsonPath('data.content.clauses.1.before', 'ប្រគល់ក្នុង');

        $this->getJson('/api/v1/agreement-templates')->assertJsonPath('meta.latest_version', 2)->assertJsonPath('data.0.note', 'Shorter clauses');
        $this->postJson('/api/v1/agreements', ['model' => 'Galaxy'])->assertCreated()->assertJsonPath('data.template_version', 2);
        expect($this->agreement->fresh()->template_version)->toBe(1);
    });

    it('keeps exactly one delivery-days clause and text in every other clause', function (array $clauses, string $field) {
        $this->actingAs($this->owner)->postJson('/api/v1/agreement-templates', ['content' => v2Content(['clauses' => $clauses])])
            ->assertUnprocessable()->assertJsonValidationErrors([$field]);
    })->with([
        'no days clause' => [[['heading' => 'A', 'text' => 'x']], 'content.clauses'],
        'two days clauses' => [[['heading' => 'A', 'before' => 'x', 'after' => 'y'], ['heading' => 'B', 'before' => 'x', 'after' => 'y']], 'content.clauses'],
        'empty clause text' => [[['heading' => 'A', 'text' => ''], ['heading' => 'B', 'before' => 'x', 'after' => 'y']], 'content.clauses.0.text'],
        'too many clauses' => [array_fill(0, 13, ['heading' => 'A', 'text' => 'x']), 'content.clauses'],
    ]);

    it('is for the owner to publish', function () {
        $this->actingAs($this->staff)->postJson('/api/v1/agreement-templates', ['content' => v2Content()])->assertForbidden();
        $this->getJson('/api/v1/agreement-templates')->assertOk();
    });

    it('moves a draft to the newest wording on request, never an approved agreement', function () {
        $draft = Agreement::factory()->create();
        AgreementTemplate::query()->create(['version' => 2, 'content' => v2Content()]);

        $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$draft->id}/upgrade-wording")->assertOk()->assertJsonPath('data.template_version', 2);
        $this->postJson("/api/v1/agreements/{$this->agreement->id}/upgrade-wording")->assertUnprocessable();
        expect($this->agreement->fresh()->template_version)->toBe(1);
    });

    it('sends the buyer page the wording its agreement was made with', function () {
        AgreementTemplate::query()->create(['version' => 2, 'content' => v2Content()]);
        $this->agreement->forceFill(['template_version' => 2])->save();
        $token = $this->actingAs($this->staff)->postJson("/api/v1/agreements/{$this->agreement->id}/share")->json('data.share_token');

        $this->getJson("/api/v1/public/agreements/{$token}")->assertJsonPath('data.template.title', 'លក្ខខណ្ឌថ្មី');
    });
});
