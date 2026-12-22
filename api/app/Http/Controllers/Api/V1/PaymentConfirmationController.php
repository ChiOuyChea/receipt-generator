<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Payments\ConfirmPayment;
use App\Http\Controllers\Controller;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Support\DayActivity;
use App\Support\PaymentPayload;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Payment confirmation (Phase 8, plan §3): owner only (route middleware `can:payments.confirm`).
 * Confirming never changes balances, so it answers with the payment and its agreement's payment
 * list, not the agreement.
 */
class PaymentConfirmationController extends Controller
{
    /**
     * Every payment still to confirm, from any day, oldest recorded first (Review "all days").
     * Cursor pages; each payment comes with its agreement and ledger place.
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'per_page' => ['nullable', 'integer', 'between:1,100'],
            'cursor' => ['nullable', 'string', 'max:200'],
        ]);

        [$payments, $next] = DayActivity::toConfirmPage($request->input('cursor'), $request->integer('per_page', 50));

        return response()->json([
            'data' => DayActivity::present($payments, $request->user()),
            'meta' => ['next_cursor' => $next],
        ]);
    }

    /** How many payments are still to confirm, for the badge and the "other days" banner. */
    public function summary(): JsonResponse
    {
        return response()->json(['data' => DayActivity::toConfirmSummary()]);
    }

    /** Confirm one payment, as the owner saw it (`version`): 409 if it changed since. */
    public function store(Request $request, AgreementPayment $payment, ConfirmPayment $confirm): JsonResponse
    {
        $validated = $request->validate(['version' => ['required', 'string', 'max:40']]);

        return $this->respond($confirm->confirm($request->user(), $payment, $validated['version']));
    }

    /** Back to "to confirm", with an optional reason for the timeline. */
    public function destroy(Request $request, AgreementPayment $payment, ConfirmPayment $confirm): JsonResponse
    {
        $validated = $request->validate(['reason' => ['nullable', 'string', 'max:200']]);

        return $this->respond($confirm->unconfirm($request->user(), $payment, $validated['reason'] ?? null));
    }

    /** "Confirm all": up to 100 payments, each with the version the owner saw. */
    public function many(Request $request, ConfirmPayment $confirm): JsonResponse
    {
        $validated = $request->validate([
            'items' => ['required', 'array', 'min:1', 'max:100'],
            'items.*.id' => ['required', 'uuid', 'distinct'],
            'items.*.version' => ['required', 'string', 'max:40'],
        ]);

        $result = $confirm->confirmMany($request->user(), array_values($validated['items']));

        return response()->json(['data' => [
            'confirmed' => collect($result['confirmed'])->map(fn (AgreementPayment $p) => [
                'id' => $p->id,
                'agreement_id' => $p->agreement_id,
                'confirmed_at' => $p->confirmed_at->toIso8601String(),
                'confirmed_by' => ['id' => $request->user()->id, 'name' => $request->user()->name],
                'version' => $p->version(),
            ])->values(),
            'skipped' => $result['skipped'],
        ]]);
    }

    private function respond(AgreementPayment $payment): JsonResponse
    {
        $agreement = Agreement::query()->findOrFail($payment->agreement_id);

        return response()->json([
            'data' => PaymentPayload::one($agreement, $payment->fresh() ?? $payment),
            'payments' => PaymentPayload::list($agreement),
        ]);
    }
}
