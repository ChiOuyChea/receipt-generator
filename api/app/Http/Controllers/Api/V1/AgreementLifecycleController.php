<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Agreements\ChangeAgreementState;
use App\Actions\Agreements\SwapAgreementModel;
use App\Http\Controllers\Controller;
use App\Http\Resources\AgreementResource;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Explicit commands for the clause outcomes (plan §4.5 "Transitions"), each with its own
 * validation and activity entry, rather than a generic status update.
 */
class AgreementLifecycleController extends Controller
{
    public function __construct(private ChangeAgreementState $change) {}

    public function sendReminder(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate(['sent_on' => self::date()]);

        return $this->present($this->change->sendReminder($request->user(), $agreement, $data['sent_on'] ?? today()->toDateString()));
    }

    public function buyerReplied(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate([
            'replied_on' => self::date(),
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        return $this->present($this->change->buyerReplied($request->user(), $agreement, $data['replied_on'] ?? today()->toDateString(), $data['note'] ?? null));
    }

    public function terminate(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate([
            'reason' => ['required', Rule::in(['inactivity', 'buyer_withdrew'])],
            'closed_on' => self::date(),
            'note' => ['nullable', 'string', 'max:1000'],
            'confirm' => ['accepted'],
        ]);

        return $this->present($this->change->terminate($request->user(), $agreement, $data['reason'], $data['closed_on'] ?? today()->toDateString(), $data['note'] ?? null));
    }

    public function refund(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate([
            'amount' => ['required', 'numeric', 'decimal:0,2', 'gt:0', 'max:1000000'],
            'refunded_on' => self::date(),
            'method' => ['nullable', Rule::in(AgreementPayment::METHODS)],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        return $this->present($this->change->refund($request->user(), $agreement, $data['amount'], $data['refunded_on'] ?? today()->toDateString(), $data['method'] ?? null, $data['note'] ?? null));
    }

    public function cancel(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate(['note' => ['nullable', 'string', 'max:1000']]);

        return $this->present($this->change->cancel($request->user(), $agreement, $data['note'] ?? null));
    }

    /** The buyer asked to stop: closes it with the cancellation letter (payments kept). */
    public function buyerCancel(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate([
            'requested_on' => self::date(),
            'note' => ['nullable', 'string', 'max:1000'],
            'confirm' => ['accepted'],
        ]);

        return $this->present($this->change->buyerCancel($request->user(), $agreement, $data['requested_on'] ?? today()->toDateString(), $data['note'] ?? null));
    }

    public function reopen(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']]);

        return $this->present($this->change->reopen($request->user(), $agreement, trim($data['reason'])));
    }

    public function handOver(Request $request, Agreement $agreement): AgreementResource
    {
        $data = $request->validate([
            'handed_over_on' => self::date(),
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        return $this->present($this->change->handOver($request->user(), $agreement, $data['handed_over_on'] ?? today()->toDateString(), $data['note'] ?? null));
    }

    public function enableShare(Request $request, Agreement $agreement): AgreementResource
    {
        return $this->present($this->change->enableShare($request->user(), $agreement));
    }

    public function disableShare(Request $request, Agreement $agreement): AgreementResource
    {
        return $this->present($this->change->disableShare($request->user(), $agreement));
    }

    /** Clause 5 model swap: responds with the new agreement. */
    public function swap(Request $request, Agreement $agreement, SwapAgreementModel $swap): AgreementResource
    {
        $data = $request->validate([
            'model' => ['required', 'string', 'max:120'],
            'total_price' => ['required', 'numeric', 'decimal:0,2', 'gt:0', 'max:1000000'],
            'delivery_days' => ['nullable', 'integer', 'between:1,365'],
            'note' => ['nullable', 'string', 'max:1000'],
            'refund_method' => ['nullable', Rule::in(AgreementPayment::METHODS)],
            'consent' => ['accepted'],
        ]);

        return $this->present($swap->handle($request->user(), $agreement, $data));
    }

    public function undoHandOver(Request $request, Agreement $agreement): AgreementResource
    {
        return $this->present($this->change->undoHandOver($request->user(), $agreement));
    }

    /** @return list<string> */
    private static function date(): array
    {
        return ['nullable', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:today'];
    }

    private function present(Agreement $agreement): AgreementResource
    {
        return new AgreementResource($agreement->load(AgreementController::RELATIONS)->loadBalance());
    }
}
