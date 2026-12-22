<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Agreements\AgreementActivity;
use App\Actions\Payments\ChangePayment;
use App\Actions\Payments\ConfirmPayment;
use App\Actions\Payments\PaymentRules;
use App\Actions\Payments\RecordPayment;
use App\Http\Controllers\Controller;
use App\Http\Requests\Payments\PaymentRequest;
use App\Http\Resources\AgreementResource;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\AgreementPaymentSlip;
use App\Support\PaymentPayload;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Payments on an agreement (plan §3.4, §4.5). Every change responds with the payment, the
 * agreement with its new totals, and the full payment list, so the app can show all three at once.
 */
class PaymentController extends Controller
{
    public function index(Agreement $agreement): JsonResponse
    {
        return response()->json(['data' => PaymentPayload::list($agreement)]);
    }

    public function store(PaymentRequest $request, Agreement $agreement, RecordPayment $record): JsonResponse
    {
        [$payment, $created] = $record->handle($request->user(), $agreement, $request->validated());

        // A retried request may carry the slips the first attempt didn't get to store.
        $files = $this->uploadedSlips($request);
        if ($files !== [] && ($created || ! $payment->slips()->exists()) && ! $payment->trashed()) {
            $this->storeSlips($request, $payment, $files);
        }

        return $this->respond($payment)->setStatusCode($created ? 201 : 200);
    }

    public function update(PaymentRequest $request, AgreementPayment $payment, ChangePayment $change): JsonResponse
    {
        return $this->respond($change->update($request->user(), $payment, $request->validated()));
    }

    /** Soft delete; the response carries the new totals, and restore is the Undo. */
    public function destroy(Request $request, AgreementPayment $payment, ChangePayment $change): JsonResponse
    {
        $agreement = $change->delete($request->user(), $payment);

        return $this->respond(null, $agreement);
    }

    public function restore(Request $request, AgreementPayment $payment, ChangePayment $change): JsonResponse
    {
        return $this->respond($change->restore($request->user(), $payment));
    }

    /** Adds one or more slip photos (`slips[]`), up to AgreementPaymentSlip::MAX_PER_PAYMENT in all. */
    public function addSlips(Request $request, AgreementPayment $payment): JsonResponse
    {
        $request->validate(PaymentRequest::slipsRules());

        $this->storeSlips($request, $payment, $request->file('slips'));

        return $this->respond($payment);
    }

    /** Removes one slip. Already gone counts as done, so a retried request is harmless. */
    public function removeSlip(Request $request, AgreementPayment $payment, string $slip): JsonResponse
    {
        $this->withChangeableAgreement($request, $payment, function (Agreement $agreement) use ($request, $payment, $slip) {
            $found = Str::isUuid($slip) ? $payment->slips()->whereKey($slip)->first() : null;
            if ($found) {
                $this->deleteSlips($request, $agreement, $payment, collect([$found]));
            }
        }, removes: true);

        return $this->respond($payment);
    }

    /** Signed-in users only (route group); slips never leave the team. */
    public function showSlip(AgreementPayment $payment, string $slip): StreamedResponse
    {
        $found = Str::isUuid($slip) ? $payment->slips()->whereKey($slip)->first() : null;

        return $this->streamSlip($payment, $found);
    }

    /** App versions before several slips: one slip, which replaces all of them. */
    public function uploadSlip(Request $request, AgreementPayment $payment): JsonResponse
    {
        $request->validate(['slip' => PaymentRequest::slipRules()]);

        $this->storeSlips($request, $payment, [$request->file('slip')], replace: true);

        return $this->respond($payment);
    }

    /** App versions before several slips: removes all of them. */
    public function deleteSlip(Request $request, AgreementPayment $payment): JsonResponse
    {
        $this->withChangeableAgreement($request, $payment, function (Agreement $agreement) use ($request, $payment) {
            $slips = $payment->slips()->get();
            if ($slips->isNotEmpty()) {
                $this->deleteSlips($request, $agreement, $payment, $slips);
            }
        }, removes: true);

        return $this->respond($payment);
    }

    /** App versions before several slips: the first slip. */
    public function slip(AgreementPayment $payment): StreamedResponse
    {
        return $this->streamSlip($payment, $payment->slips()->orderBy('position')->first());
    }

    private function streamSlip(AgreementPayment $payment, ?AgreementPaymentSlip $slip): StreamedResponse
    {
        abort_unless(
            $slip
                && $payment->agreement()->exists()
                && Storage::disk(AgreementPaymentSlip::DISK)->exists($slip->path),
            404,
        );

        return Storage::disk(AgreementPaymentSlip::DISK)->response($slip->path, null, [
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    /** @return list<UploadedFile> */
    private function uploadedSlips(Request $request): array
    {
        $files = $request->file('slips') ?? [];
        if ($request->hasFile('slip')) {
            $files[] = $request->file('slip');
        }

        return array_values(array_filter($files, fn ($file) => $file instanceof UploadedFile));
    }

    /** @param  list<UploadedFile>  $files */
    private function storeSlips(Request $request, AgreementPayment $payment, array $files, bool $replace = false): void
    {
        $this->withChangeableAgreement($request, $payment, function (Agreement $agreement) use ($request, $payment, $files, $replace) {
            $previous = $replace ? $payment->slips()->get() : collect();
            $kept = $replace ? 0 : $payment->slips()->count();

            if ($kept + count($files) > AgreementPaymentSlip::MAX_PER_PAYMENT) {
                throw ValidationException::withMessages([
                    'slips' => __('payments.slips_too_many', ['max' => AgreementPaymentSlip::MAX_PER_PAYMENT]),
                ]);
            }

            $position = (int) $payment->slips()->max('position');
            $stored = [];
            try {
                foreach ($files as $file) {
                    $path = $file->store("slips/{$agreement->id}", AgreementPaymentSlip::DISK);
                    if ($path === false) {
                        abort(500, 'Could not store the slip.');
                    }
                    $stored[] = $path;
                    $payment->slips()->create(['path' => $path, 'position' => ++$position, 'created_by' => $request->user()->id]);
                }
            } catch (\Throwable $error) {
                // Nothing half-stored: the rows roll back, and the files written so far go too.
                Storage::disk(AgreementPaymentSlip::DISK)->delete($stored);
                throw $error;
            }

            if ($previous->isNotEmpty()) {
                AgreementPaymentSlip::query()->whereKey($previous->pluck('id')->all())->delete();
                DB::afterCommit(fn () => Storage::disk(AgreementPaymentSlip::DISK)->delete($previous->pluck('path')->all()));
            }

            $payment->updated_by = $request->user()->id;
            $payment->touch();

            AgreementActivity::log($agreement, $request->user(), $previous->isNotEmpty() ? 'payment_slip_replaced' : 'payment_slip_added', [
                'payment_id' => $payment->id,
                'count' => count($files),
            ]);
        }, removes: $replace && $payment->slips()->exists());
    }

    /** @param  Collection<int, AgreementPaymentSlip>  $slips */
    private function deleteSlips(Request $request, Agreement $agreement, AgreementPayment $payment, Collection $slips): void
    {
        AgreementPaymentSlip::query()->whereKey($slips->pluck('id')->all())->delete();
        $payment->updated_by = $request->user()->id;
        $payment->touch();

        $paths = $slips->pluck('path')->all();
        DB::afterCommit(fn () => Storage::disk(AgreementPaymentSlip::DISK)->delete($paths));
        AgreementActivity::log($agreement, $request->user(), 'payment_slip_removed', ['payment_id' => $payment->id, 'count' => $slips->count()]);
    }

    /**
     * Runs a slip change with the agreement and the payment locked. Removing (or replacing) slips
     * of a payment the owner confirmed is owner-only; adding one is open to staff (Phase 8).
     *
     * @param  callable(Agreement): void  $callback
     */
    private function withChangeableAgreement(Request $request, AgreementPayment $payment, callable $callback, bool $removes = false): void
    {
        DB::transaction(function () use ($request, $payment, $callback, $removes) {
            /** @var Agreement $agreement */
            $agreement = Agreement::query()->lockForUpdate()->findOrFail($payment->agreement_id);
            PaymentRules::assertCanChange($agreement);
            if ($removes) {
                AgreementPayment::withTrashed()->whereKey($payment->getKey())->lockForUpdate()->first();
                ConfirmPayment::assertMayChange($request->user(), $payment->refresh());
            }
            $callback($agreement);
        });
    }

    private function respond(?AgreementPayment $payment, ?Agreement $agreement = null): JsonResponse
    {
        $agreement ??= Agreement::query()->findOrFail($payment->agreement_id);
        $agreement = $agreement->fresh(['creator', 'approver', 'editor'])->loadBalance();

        return response()->json([
            'data' => $payment ? PaymentPayload::one($agreement, $payment->fresh() ?? $payment) : null,
            'agreement' => new AgreementResource($agreement),
            'payments' => PaymentPayload::list($agreement),
        ]);
    }
}
