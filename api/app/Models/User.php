<?php

namespace App\Models;

use App\Enums\Permission;
use App\Enums\Role;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory;

    protected $fillable = [
        'name',
        'username',
        'password',
        'role',
        'is_active',
    ];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'role' => Role::class,
            'is_active' => 'boolean',
            'last_login_at' => 'datetime',
        ];
    }

    /** Usernames are case-insensitive: stored and looked up in lower case. */
    protected function username(): Attribute
    {
        return Attribute::make(set: fn (string $value) => Str::lower(trim($value)));
    }

    public function isOwner(): bool
    {
        return $this->role === Role::Owner;
    }

    public function hasPermission(Permission $permission): bool
    {
        return $this->role->can($permission);
    }

    /** @return list<string> */
    public function permissionNames(): array
    {
        return array_map(fn (Permission $permission) => $permission->value, $this->role->permissions());
    }

    /** @param Builder<User> $query */
    public function scopeActiveOwners(Builder $query): void
    {
        $query->where('role', Role::Owner)->where('is_active', true);
    }

    /**
     * Signs this user out everywhere: drops their database sessions and invalidates any
     * "remember me" cookie. Used after a password reset or deactivation.
     */
    public function signOutEverywhere(?string $exceptSessionId = null): void
    {
        DB::table('sessions')
            ->where('user_id', $this->getKey())
            ->when($exceptSessionId, fn ($query) => $query->where('id', '!=', $exceptSessionId))
            ->delete();

        $this->tokens()->delete();
        $this->setRememberToken(Str::random(60));
        $this->save();
    }
}
