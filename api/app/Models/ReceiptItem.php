<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ReceiptItem extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'position',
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

    /** @return BelongsTo<Receipt, $this> */
    public function receipt(): BelongsTo
    {
        return $this->belongsTo(Receipt::class);
    }
}
