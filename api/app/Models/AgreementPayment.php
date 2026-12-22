<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class AgreementPayment extends Model
{
    use HasUuids, SoftDeletes;

    public const METHODS = ['cash', 'aba', 'acleda', 'wing', 'other'];

    /**
     * What the owner checked when confirming (Phase 8): changing any of these on a confirmed
     * payment puts it back to "to confirm". Note and slips don't.
     */
    public const CONFIRMED_FIELDS = ['amount_cents', 'currency', 'amount_khr', 'khr_rate', 'paid_on', 'method', 'method_other'];

    protected $fillable = ['amount_cents', 'currency', 'amount_khr', 'khr_rate', 'paid_on', 'method', 'method_other', 'note'];

    /** Timestamps keep microseconds, so the ledger order of same-day payments is exact. */
    protected $dateFormat = 'Y-m-d H:i:s.u';

    protected function casts(): array
    {
        return [
            'amount_cents' => 'integer',
            'amount_khr' => 'integer',
            'khr_rate' => 'integer',
            'paid_on' => 'date',
            'confirmed_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Agreement, $this> */
    public function agreement(): BelongsTo
    {
        return $this->belongsTo(Agreement::class);
    }

    /** @return BelongsTo<User, $this> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** @return BelongsTo<User, $this> */
    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /** @return BelongsTo<User, $this> */
    public function confirmer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'confirmed_by');
    }

    public function isConfirmed(): bool
    {
        return $this->confirmed_at !== null;
    }

    /**
     * The details the owner checks when confirming (CONFIRMED_FIELDS), as a short fingerprint.
     * Confirming sends back the version it saw; if those details changed since, the confirm is
     * refused (Phase 8, plan §3.4). A note or slip change doesn't change it, and it doesn't depend
     * on the clock.
     */
    public function version(): string
    {
        $details = array_map(
            fn (string $field) => $field === 'paid_on' ? $this->paid_on?->toDateString() : $this->getAttribute($field),
            self::CONFIRMED_FIELDS,
        );

        return substr(sha1(json_encode([$this->getKey(), ...$details])), 0, 20);
    }

    /**
     * Transfer-slip photos; `position` is the order they were added in. Not ordered here, so
     * count() and max() stay valid SQL on PostgreSQL.
     *
     * @return HasMany<AgreementPaymentSlip, $this>
     */
    public function slips(): HasMany
    {
        return $this->hasMany(AgreementPaymentSlip::class, 'payment_id');
    }
}
