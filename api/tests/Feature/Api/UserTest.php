<?php

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

beforeEach(function () {
    $this->owner = User::factory()->owner()->create(['name' => 'Chi', 'username' => 'chi']);
});

function addSession(User $user, string $id): void
{
    DB::table('sessions')->insert(['id' => $id, 'user_id' => $user->id, 'payload' => '', 'last_activity' => now()->timestamp]);
}

it('is owner-only', function () {
    $staff = User::factory()->create();

    $this->actingAs($staff)->getJson('/api/v1/users')->assertForbidden();
    $this->actingAs($staff)->postJson('/api/v1/users', [])->assertForbidden();
    $this->actingAs($staff)->patchJson("/api/v1/users/{$this->owner->id}", ['is_active' => false])->assertForbidden();
    $this->actingAs($staff)->postJson("/api/v1/users/{$this->owner->id}/reset-password", [])->assertForbidden();
});

it('lists owners first, then active staff, then deactivated staff', function () {
    User::factory()->inactive()->create(['name' => 'Aaron']);
    User::factory()->create(['name' => 'Bopha']);

    $this->actingAs($this->owner)
        ->getJson('/api/v1/users')
        ->assertOk()
        ->assertJsonPath('data.*.name', ['Chi', 'Bopha', 'Aaron']);
});

it('creates a staff account that can sign in with a lower-case username', function () {
    $this->actingAs($this->owner)
        ->postJson('/api/v1/users', ['name' => 'Dara', 'username' => ' Dara.S ', 'password' => 'temp-pass-1', 'role' => 'staff'])
        ->assertCreated()
        ->assertJsonPath('data.username', 'dara.s')
        ->assertJsonPath('data.role', 'staff')
        ->assertJsonPath('data.is_active', true);

    // Same browser: the owner signs out, then the new staff member signs in.
    $this->postJson('/api/v1/auth/logout')->assertNoContent();
    $this->postJson('/api/v1/auth/login', ['username' => 'DARA.S', 'password' => 'temp-pass-1'])
        ->assertOk()
        ->assertJsonPath('data.username', 'dara.s')
        ->assertJsonPath('data.permissions', []);
});

it('validates new accounts', function (array $payload, string $field) {
    User::factory()->create(['username' => 'dara']);

    $this->actingAs($this->owner)
        ->postJson('/api/v1/users', [...['name' => 'X', 'username' => 'new.user', 'password' => 'temp-pass-1', 'role' => 'staff'], ...$payload])
        ->assertUnprocessable()
        ->assertJsonValidationErrors([$field]);
})->with([
    'taken username, any case' => [['username' => 'DARA'], 'username'],
    'space in username' => [['username' => 'da ra'], 'username'],
    'short username' => [['username' => 'ab'], 'username'],
    'short password' => [['password' => 'short'], 'password'],
    'unknown role' => [['role' => 'admin'], 'role'],
    'missing name' => [['name' => ''], 'name'],
]);

it('explains the username format', function () {
    $this->actingAs($this->owner)
        ->postJson('/api/v1/users', ['name' => 'X', 'username' => 'da ra', 'password' => 'temp-pass-1', 'role' => 'staff'])
        ->assertJsonValidationErrors(['username' => 'Use only letters, numbers, dots, dashes or underscores.']);
});

it('renames and changes the role of another user', function () {
    $staff = User::factory()->create();

    $this->actingAs($this->owner)
        ->patchJson("/api/v1/users/{$staff->id}", ['name' => 'Dara S.', 'role' => 'owner'])
        ->assertOk()
        ->assertJsonPath('data.name', 'Dara S.')
        ->assertJsonPath('data.role', 'owner');
});

it('deactivates a user, who is then refused with a reason, and reactivates them', function () {
    $staff = User::factory()->create();

    $this->actingAs($this->owner)->patchJson("/api/v1/users/{$staff->id}", ['is_active' => false])
        ->assertOk()
        ->assertJsonPath('data.is_active', false);

    // Their open session is ended on its next request, with the reason (not a bare 401).
    $this->actingAs($staff->fresh())->getJson('/api/v1/shop')
        ->assertUnauthorized()
        ->assertJsonPath('message', 'This account has been deactivated. Ask the shop owner to reactivate it.');

    $this->actingAs($this->owner)
        ->patchJson("/api/v1/users/{$staff->id}", ['is_active' => true])
        ->assertOk()
        ->assertJsonPath('data.is_active', true);
});

it('stops the owner from demoting or deactivating themselves', function (array $payload, string $field) {
    $this->actingAs($this->owner)
        ->patchJson("/api/v1/users/{$this->owner->id}", $payload)
        ->assertUnprocessable()
        ->assertJsonValidationErrors([$field => "You can't change your own role or deactivate your own account."]);

    expect($this->owner->fresh())->isOwner()->toBeTrue()->is_active->toBeTrue();
})->with([
    'demote' => [['role' => 'staff'], 'role'],
    'deactivate' => [['is_active' => false], 'is_active'],
]);

it('still lets the owner rename themselves', function () {
    $this->actingAs($this->owner)
        ->patchJson("/api/v1/users/{$this->owner->id}", ['name' => 'Chi Ouy', 'role' => 'owner', 'is_active' => true])
        ->assertOk()
        ->assertJsonPath('data.name', 'Chi Ouy');
});

it('resets a staff password and signs them out everywhere', function () {
    $staff = User::factory()->create();
    addSession($staff, 'staff-phone');

    $this->actingAs($this->owner)
        ->postJson("/api/v1/users/{$staff->id}/reset-password", ['password' => 'temp-pass-2'])
        ->assertOk();

    expect(Hash::check('temp-pass-2', $staff->fresh()->password))->toBeTrue()
        ->and(DB::table('sessions')->where('user_id', $staff->id)->exists())->toBeFalse();
});

it('sends the owner to Change password for their own account', function () {
    $this->actingAs($this->owner)
        ->postJson("/api/v1/users/{$this->owner->id}/reset-password", ['password' => 'temp-pass-2'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['password' => 'To change your own password, use Change password instead.']);
});

it('returns 404 for unknown users', function () {
    $this->actingAs($this->owner)->patchJson('/api/v1/users/999999', ['name' => 'X'])->assertNotFound();
});
