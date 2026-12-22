<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ReceiptItem extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'position',
        'product_id',
        'name',
        'quantity',
        'unit_price_cents',
        'warranty_value',
        'warranty_unit',
        'warranty_ends_on',
    ];

    protected function casts(): array
    {
        return [
            'position' => 'integer',
            'quantity' => 'decimal:3',
            'unit_price_cents' => 'integer',
            'warranty_value' => 'integer',
            'warranty_ends_on' => 'date',
        ];
    }

    protected static function booted(): void
    {
        // As a product name is compared, so past lines of a name can be linked to its product.
        static::saving(fn (ReceiptItem $item) => $item->name_key = Product::nameKey($item->name));
    }

    /** @return BelongsTo<Receipt, $this> */
    public function receipt(): BelongsTo
    {
        return $this->belongsTo(Receipt::class);
    }
}
