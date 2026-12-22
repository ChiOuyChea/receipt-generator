<?php

namespace App\Models;

use Database\Factories\ReceiptFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Receipt extends Model
{
    /** @use HasFactory<ReceiptFactory> */
    use HasFactory, HasUuids, SoftDeletes;

    public const ORIGIN_APP = 'app';

    public const ORIGIN_OFFLINE = 'offline';

    public const ORIGIN_LEGACY_IMPORT = 'legacy_import';

    protected $fillable = [
        'receipt_number',
        'issued_on',
        'template_type',
        'customer_name',
        'phone',
        'delivery_address',
        'delivery_service',
        'delivery_service_custom',
        'delivery_fee_cents',
        'discount_cents',
        'fixed_total_cents',
        'notes',
        'warranty_terms',
        'subtotal_cents',
        'total_quantity',
        'final_total_cents',
    ];

    protected static function booted(): void
    {
        // Digits-only phone, so the same customer is found however the number was typed.
        static::saving(function (Receipt $receipt) {
            $receipt->phone_normalized = Agreement::normalizePhone($receipt->phone);
        });
    }

    protected function casts(): array
    {
        return [
            'issued_on' => 'date',
            'delivery_fee_cents' => 'integer',
            'discount_cents' => 'integer',
            'fixed_total_cents' => 'integer',
            'subtotal_cents' => 'integer',
            'total_quantity' => 'decimal:3',
            'final_total_cents' => 'integer',
        ];
    }

    /** @return HasMany<ReceiptItem, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(ReceiptItem::class)->orderBy('position');
    }

    /** @return BelongsTo<User, $this> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Matches receipt number, customer name or phone ("contains", case-insensitive).
     *
     * @param  Builder<Receipt>  $query
     */
    public function scopeSearch(Builder $query, ?string $term): void
    {
        $term = trim((string) $term);
        if ($term === '') {
            return;
        }

        $like = '%'.addcslashes($term, '\\%_').'%';
        $query->where(fn (Builder $q) => $q
            ->where('receipt_number', 'ilike', $like)
            ->orWhere('customer_name', 'ilike', $like)
            ->orWhere('phone', 'ilike', $like));
    }
}
