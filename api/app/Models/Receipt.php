<?php

namespace App\Models;

use App\Support\Sql;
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

    /** How the buyer gets the goods: collected at the shop, so no address or delivery fee. */
    public const SERVICE_PICKUP = 'pickup';

    // An order's status. An open one still has to reach the buyer: "To deliver", or "Ready for
    // pickup" when the buyer collects it. A cancelled one stays listed but counts nowhere.
    public const STATUS_OPEN = 'open';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_CANCELLED = 'cancelled';

    public const STATUSES = [self::STATUS_OPEN, self::STATUS_COMPLETED, self::STATUS_CANCELLED];

    /** The Order Histories tabs (`status` in GET /receipts): the open orders are split in two. */
    public const STATUS_FILTERS = ['to_deliver', 'ready_for_pickup', 'completed', 'cancelled'];

    /** @var array<string, mixed> */
    protected $attributes = [
        'status' => self::STATUS_COMPLETED,
    ];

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
            'status_changed_at' => 'datetime',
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

    /** @return BelongsTo<User, $this> */
    public function statusChanger(): BelongsTo
    {
        return $this->belongsTo(User::class, 'status_changed_by');
    }

    public function isCancelled(): bool
    {
        return $this->status === self::STATUS_CANCELLED;
    }

    /**
     * Sales that count: every receipt but the cancelled orders.
     *
     * @param  Builder<Receipt>  $query
     */
    public function scopeCounted(Builder $query): void
    {
        $query->where('receipts.status', '<>', self::STATUS_CANCELLED);
    }

    /**
     * One Order Histories tab (STATUS_FILTERS).
     *
     * @param  Builder<Receipt>  $query
     */
    public function scopeStatusFilter(Builder $query, string $filter): void
    {
        match ($filter) {
            // A receipt may have no delivery service at all: it isn't a pickup.
            'to_deliver' => $query->where('status', self::STATUS_OPEN)->whereRaw("coalesce(delivery_service, '') <> ?", [self::SERVICE_PICKUP]),
            'ready_for_pickup' => $query->where('status', self::STATUS_OPEN)->where('delivery_service', self::SERVICE_PICKUP),
            default => $query->where('status', $filter),
        };
    }

    /**
     * Matches receipt number, customer name or phone ("contains", case-insensitive). A
     * term of digits also finds a phone typed with other spacing.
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
        $digits = preg_match('/^[0-9+\-\s]+$/', $term) ? (string) Agreement::normalizePhone($term) : '';
        $query->where(fn (Builder $q) => $q
            ->whereRaw(Sql::like('receipt_number'), [$like])
            ->orWhereRaw(Sql::like('customer_name'), [$like])
            ->orWhereRaw(Sql::like('phone'), [$like])
            ->when(strlen($digits) >= 3, fn (Builder $q) => $q->orWhere('phone_normalized', 'like', '%'.$digits.'%')));
    }
}
