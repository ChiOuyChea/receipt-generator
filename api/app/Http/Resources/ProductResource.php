<?php

namespace App\Http\Resources;

use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Carbon;

/** @mixin Product */
class ProductResource extends JsonResource
{
    /** A summed quantity (a decimal string from the database) as a number: 160, or 1.5. */
    public static function number(mixed $quantity): int|float
    {
        $value = round((float) ($quantity ?? 0), 3);

        return floor($value) === $value ? (int) $value : $value;
    }

    /** 0 when sales weren't loaded. */
    private function quantity(string $attribute): int|float
    {
        return self::number($this->resource->getAttribute($attribute));
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'price_cents' => $this->price_cents,
            'category' => $this->category ?? '',
            'warranty_value' => $this->warranty_value,
            'warranty_unit' => $this->warranty_unit,
            'photo_url' => $this->photoUrl(),
            'has_photo' => $this->photo_path !== null,
            'hidden' => $this->isHidden(),
            'hidden_at' => $this->hidden_at?->toIso8601String(),
            // Its sales (Product::withSales): how many sold, in all and in the last 90 days, and the
            // latest receipt date. Lines may sell part of a unit, so these can have decimals.
            'sold' => $this->quantity('sold_quantity'),
            'sold_recent' => $this->quantity('recent_quantity'),
            'last_sold_on' => $this->resource->getAttribute('last_sold_on') ?: null,
            'last_sold_at' => ($at = $this->resource->getAttribute('last_sold_at')) ? Carbon::parse($at)->toIso8601String() : null,
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
