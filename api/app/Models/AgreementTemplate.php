<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A published version of the agreement wording (Phase 6). Version 1 is built into the app;
 * versions from 2 up live here, unchanged once published, so agreements keep their terms.
 */
class AgreementTemplate extends Model
{
    public const BUILT_IN_VERSION = 1;

    protected $primaryKey = 'version';

    public $incrementing = false;

    protected $keyType = 'int';

    protected $fillable = ['version', 'content', 'note'];

    protected function casts(): array
    {
        return [
            'version' => 'integer',
            'content' => 'array',
        ];
    }

    /** The version new agreements get. */
    public static function latestVersion(): int
    {
        return (int) (self::query()->max('version') ?? self::BUILT_IN_VERSION);
    }

    /** @return BelongsTo<User, $this> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
