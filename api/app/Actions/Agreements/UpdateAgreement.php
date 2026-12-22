<?php

namespace App\Actions\Agreements;

use App\Enums\AgreementStatus;
use App\Exceptions\StaleAgreementException;
use App\Models\Agreement;
use App\Models\User;
use App\Support\Money;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Saves changes from the editor (autosave). Optimistic locking: the client sends the
 * lock_version it loaded, and a mismatch means someone else saved first (409).
 * After approval only phone corrections and the internal note may change (plan §3.2); sending
 * a locked field with its current value is fine (the editor sends the whole form).
 */
final class UpdateAgreement
{
    /** @param  array<string, mixed>  $data  validated UpdateAgreementRequest data */
    public function handle(User $user, Agreement $agreement, array $data): Agreement
    {
        return DB::transaction(function () use ($user, $agreement, $data) {
            /** @var Agreement $locked */
            $locked = Agreement::query()->lockForUpdate()->findOrFail($agreement->getKey());

            if ($locked->lock_version !== (int) $data['lock_version']) {
                throw new StaleAgreementException($locked);
            }

            $incoming = $this->toAttributes($data);
            $editable = $this->editableAttributes($locked->status);
            $before = $locked->only(Agreement::CONTENT_FIELDS);

            $errors = [];
            foreach ($incoming as $field => $value) {
                if (! in_array($field, $editable, true) && $locked->getAttribute($field) !== $value) {
                    $errors[$this->requestField($field)] = __('agreements.locked_field');
                }
            }
            if ($errors) {
                throw ValidationException::withMessages($errors);
            }

            $locked->fill(array_intersect_key($incoming, array_flip($editable)));

            if (! $locked->isDirty()) {
                return $locked;
            }

            $locked->lock_version++;
            $locked->updated_by = $user->id;
            $locked->save();

            $changes = AgreementActivity::changes($before, $locked);
            if ($changes) {
                AgreementActivity::log($locked, $user, $locked->status === AgreementStatus::Draft ? 'updated' : 'corrected', ['changes' => $changes]);
            }

            return $locked;
        });
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function toAttributes(array $data): array
    {
        $attributes = [];
        foreach (['title', 'title_is_custom', 'model', 'buyer_name', 'buyer_phone', 'seller_name', 'seller_phone', 'delivery_days', 'internal_note', 'payment_every', 'payment_unit'] as $field) {
            if (array_key_exists($field, $data)) {
                $attributes[$field] = $data[$field];
            }
        }
        if (array_key_exists('title_is_custom', $attributes)) {
            $attributes['title_is_custom'] = (bool) $attributes['title_is_custom'];
        }
        foreach (['delivery_days', 'payment_every'] as $field) {
            if (array_key_exists($field, $attributes) && $attributes[$field] !== null) {
                $attributes[$field] = (int) $attributes[$field];
            }
        }
        if (array_key_exists('total_price', $data)) {
            $attributes['total_price_cents'] = $data['total_price'] === null ? null : Money::toCents($data['total_price']);
        }

        return $attributes;
    }

    /** @return list<string> */
    private function editableAttributes(AgreementStatus $status): array
    {
        return array_map(fn (string $field) => $field === 'total_price' ? 'total_price_cents' : $field, $status->editableFields());
    }

    private function requestField(string $attribute): string
    {
        return $attribute === 'total_price_cents' ? 'total_price' : $attribute;
    }
}
