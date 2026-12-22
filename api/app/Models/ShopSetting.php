<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * The shop's identity and defaults. Always exactly one row (id = 1); use ShopSetting::current().
 */
class ShopSetting extends Model
{
    public $incrementing = false;

    protected $keyType = 'int';

    protected $fillable = [
        'shop_name',
        'shop_address',
        'shop_phone',
        'receipt_number_prefix',
        'agreement_number_prefix',
        'default_delivery_days',
        'khr_rate',
        'default_payment_every',
        'default_payment_unit',
        'warranty_terms',
    ];

    protected function casts(): array
    {
        return [
            'default_delivery_days' => 'integer',
            'khr_rate' => 'integer',
            'default_payment_every' => 'integer',
        ];
    }

    public static function current(): self
    {
        // The migration inserts row 1; recreate it if someone deleted it by hand.
        return static::query()->find(1) ?? static::query()->forceCreate(['id' => 1]);
    }
}
