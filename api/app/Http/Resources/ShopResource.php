<?php

namespace App\Http\Resources;

use App\Models\ShopSetting;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin ShopSetting */
class ShopResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'shop_name' => $this->shop_name ?? '',
            'shop_address' => $this->shop_address ?? '',
            'shop_phone' => $this->shop_phone ?? '',
            // Same-origin, versioned URL so a new logo shows up immediately everywhere.
            'logo_url' => $this->logo_path
                ? route('shop.logo', ['v' => $this->updated_at?->timestamp], absolute: false)
                : null,
            'receipt_number_prefix' => $this->receipt_number_prefix,
            'agreement_number_prefix' => $this->agreement_number_prefix,
            'default_delivery_days' => $this->default_delivery_days,
            'default_payment_every' => $this->default_payment_every,
            'default_payment_unit' => $this->default_payment_unit,
            // Riel per dollar, the default for riel payments (Phase 6).
            'khr_rate' => $this->khr_rate ?? 4100,
            // Printed on receipts that include a warranty; each receipt keeps its own copy.
            'warranty_terms' => $this->warranty_terms ?? '',
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
