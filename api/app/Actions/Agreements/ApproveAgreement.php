<?php

namespace App\Actions\Agreements;

use App\Actions\Payments\RecordPayment;
use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Draft → Active (plan §3.1): every printed field must be complete and valid, and the approval
 * date can't be in the future. From here on the terms are locked.
 * Clause 6 makes the first payment the buyer's acceptance, so it can be recorded in the same step:
 * both succeed or neither does.
 */
final class ApproveAgreement
{
    public function __construct(private RecordPayment $recordPayment) {}

    /** @param  array<string, mixed>|null  $firstPayment  validated payment fields (with the app's id) */
    public function handle(User $user, Agreement $agreement, CarbonInterface $approvedOn, ?array $firstPayment = null): Agreement
    {
        return DB::transaction(function () use ($user, $agreement, $approvedOn, $firstPayment) {
            /** @var Agreement $locked */
            $locked = Agreement::query()->lockForUpdate()->findOrFail($agreement->getKey());

            if ($locked->status !== AgreementStatus::Draft) {
                throw ValidationException::withMessages(['status' => __('agreements.not_draft')]);
            }

            if ($approvedOn->isAfter(today())) {
                throw ValidationException::withMessages(['approved_on' => __('agreements.approved_in_future')]);
            }

            $missing = $locked->missingFields();
            if ($missing) {
                throw ValidationException::withMessages(
                    ['status' => __('agreements.incomplete')] + collect($missing)->mapWithKeys(fn ($field) => [$field => __("agreements.missing.{$field}")])->all(),
                );
            }

            $locked->status = AgreementStatus::Active;
            $locked->approved_on = $approvedOn->toDateString();
            $locked->approved_by = $user->id;
            $locked->updated_by = $user->id;
            $locked->lock_version++;
            $locked->save();

            AgreementActivity::log($locked, $user, 'approved', ['approved_on' => $locked->approved_on->toDateString()]);

            if ($firstPayment !== null) {
                $this->recordPayment->handle($user, $locked, $firstPayment);

                return $locked->fresh();
            }

            return $locked;
        });
    }
}
