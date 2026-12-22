<?php

namespace App\Actions\Agreements;

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementTemplate;
use App\Models\ShopSetting;
use App\Models\User;
use App\Support\AgreementNumbers;
use App\Support\Money;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Starts a draft. The editor creates it on the first thing typed, with its own UUID, so an
 * autosave retry never creates two drafts. Seller details, delivery days and the payment schedule
 * default from shop settings and are then kept with the agreement (later shop changes don't
 * rewrite it).
 */
final class CreateAgreement
{
    public function __construct(private readonly AgreementNumbers $numbers) {}

    /**
     * @param  array<string, mixed>  $data  validated StoreAgreementRequest data
     * @return array{0: Agreement, 1: bool} the agreement and whether it was created now
     */
    public function handle(User $user, array $data, ?Agreement $duplicateOf = null): array
    {
        if (isset($data['id']) && ($existing = Agreement::withTrashed()->find($data['id']))) {
            return [$existing, false];
        }

        try {
            return [DB::transaction(fn () => $this->create($user, $data, $duplicateOf)), true];
        } catch (UniqueConstraintViolationException $exception) {
            $existing = isset($data['id']) ? Agreement::withTrashed()->find($data['id']) : null;

            return [$existing ?? throw $exception, false];
        }
    }

    /** @param  array<string, mixed>  $data */
    private function create(User $user, array $data, ?Agreement $duplicateOf): Agreement
    {
        $shop = ShopSetting::current();
        // The schedule comes as a pair: from the request or the copied agreement (even "none"),
        // else the shop's default (empty unless set in Settings).
        $ownSchedule = array_key_exists('payment_every', $data) || array_key_exists('payment_unit', $data);

        $agreement = new Agreement([
            'title' => $data['title'] ?? null,
            'title_is_custom' => (bool) ($data['title_is_custom'] ?? false),
            'model' => $data['model'] ?? null,
            // `total_price_cents` only comes from Duplicate (not from requests).
            'total_price_cents' => $data['total_price_cents'] ?? (isset($data['total_price']) ? Money::toCents($data['total_price']) : null),
            'buyer_name' => $data['buyer_name'] ?? null,
            'buyer_phone' => $data['buyer_phone'] ?? null,
            'seller_name' => array_key_exists('seller_name', $data) ? $data['seller_name'] : ($shop->shop_name ?: null),
            'seller_phone' => array_key_exists('seller_phone', $data) ? $data['seller_phone'] : ($shop->shop_phone ?: null),
            'delivery_days' => $data['delivery_days'] ?? $shop->default_delivery_days,
            'internal_note' => $data['internal_note'] ?? null,
            'payment_every' => $ownSchedule ? ($data['payment_every'] ?? null) : $shop->default_payment_every,
            'payment_unit' => $ownSchedule ? ($data['payment_unit'] ?? null) : $shop->default_payment_unit,
        ]);

        if (isset($data['id'])) {
            $agreement->id = $data['id'];
        }
        $agreement->number = $this->numbers->allocate();
        $agreement->status = AgreementStatus::Draft;
        // The newest wording (version 1 is built in; later ones are made in the app).
        $agreement->template_version = AgreementTemplate::latestVersion();
        $agreement->lock_version = 1;
        $agreement->created_by = $user->id;
        $agreement->updated_by = $user->id;
        $agreement->save();

        AgreementActivity::log($agreement, $user, 'created', $duplicateOf ? ['duplicated_from' => $duplicateOf->number] : []);

        return $agreement;
    }
}
