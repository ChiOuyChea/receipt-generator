<?php

namespace App\Http\Resources;

use App\Models\Receipt;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Receipt */
class ReceiptResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'receipt_number' => $this->receipt_number,
            'issued_on' => $this->issued_on?->toDateString(),
            'template_type' => $this->template_type,
            'customer_name' => $this->customer_name ?? '',
            'phone' => $this->phone ?? '',
            'delivery_address' => $this->delivery_address ?? '',
            'delivery_service' => $this->delivery_service ?? '',
            'delivery_service_custom' => $this->delivery_service_custom ?? '',
            'notes' => $this->notes ?? '',
            'warranty_terms' => $this->warranty_terms ?? '',
            'delivery_fee_cents' => $this->delivery_fee_cents,
            'discount_cents' => $this->discount_cents,
            'fixed_total_cents' => $this->fixed_total_cents,
            'subtotal_cents' => $this->subtotal_cents,
            'total_quantity' => (float) $this->total_quantity,
            'final_total_cents' => $this->final_total_cents,
            'status' => $this->status,
            'status_changed_at' => $this->status_changed_at?->toIso8601String(),
            'status_changed_by' => $this->whenLoaded('statusChanger', fn () => $this->statusChanger ? ['id' => $this->statusChanger->id, 'name' => $this->statusChanger->name] : null),
            'agreement_id' => $this->agreement_id,
            'origin' => $this->origin,
            'created_at' => $this->created_at?->toIso8601String(),
            'created_by' => $this->whenLoaded('creator', fn () => $this->creator ? ['id' => $this->creator->id, 'name' => $this->creator->name] : null),
            'deleted_at' => $this->deleted_at?->toIso8601String(),
            'items' => $this->whenLoaded('items', fn () => $this->items->map(fn ($item) => [
                'product_id' => $item->product_id,
                'name' => $item->name,
                'quantity' => (float) $item->quantity,
                'unit_price_cents' => $item->unit_price_cents,
                'warranty_value' => $item->warranty_value,
                'warranty_unit' => $item->warranty_unit,
                'warranty_ends_on' => $item->warranty_ends_on?->toDateString(),
            ])->all()),
        ];
    }
}
