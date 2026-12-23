<?php

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

it('returns the signed-in owner with every owner-only permission', function () {
    $owner = User::factory()->owner()->create();

    $this->actingAs($owner)
        ->getJson('/api/v1/me')
        ->assertOk()
        ->assertJsonPath('data.id', $owner->id)
        ->assertJsonPath('data.role', 'owner')
        ->assertJsonPath('data.permissions', ['shop.update', 'users.manage', 'records.delete', 'data.export', 'payments.confirm', 'products.hide', 'agreements.reopen_buyer_cancelled']);
});

it('gives staff no owner-only permissions', function () {
    $this->actingAs(User::factory()->create())
        ->getJson('/api/v1/me')
        ->assertOk()
        ->assertJsonPath('data.role', 'staff')
        ->assertJsonPath('data.permissions', []);
});

it('changes the password only with the correct current password', function () {
    $user = User::factory()->create(['password' => 'old-password']);
    $this->actingAs($user);

    $this->putJson('/api/v1/me/password', [
        'current_password' => 'not-it',
        'password' => 'new-password',
        'password_confirmation' => 'new-password',
    ])->assertUnprocessable()->assertJsonValidationErrors(['current_password']);

    $this->putJson('/api/v1/me/password', [
        'current_password' => 'old-password',
        'password' => 'new-password',
        'password_confirmation' => 'new-password',
    ])->assertOk();

    expect(Hash::check('new-password', $user->fresh()->password))->toBeTrue();
});

it('requires a confirmed password of at least 8 characters', function () {
    $this->actingAs(User::factory()->create(['password' => 'old-password']));

    $this->putJson('/api/v1/me/password', [
        'current_password' => 'old-password',
        'password' => 'short',
        'password_confirmation' => 'different',
    ])->assertUnprocessable()->assertJsonValidationErrors(['password']);
});

it('signs out other devices but keeps this one signed in', function () {
    $user = User::factory()->create(['password' => 'old-password']);
    $oldRememberToken = $user->remember_token;
    DB::table('sessions')->insert([
        'id' => 'other-device', 'user_id' => $user->id, 'payload' => '', 'last_activity' => now()->timestamp,
    ]);

    $this->actingAs($user)->putJson('/api/v1/me/password', [
        'current_password' => 'old-password',
        'password' => 'new-password',
        'password_confirmation' => 'new-password',
    ])->assertOk();

    expect(DB::table('sessions')->where('id', 'other-device')->exists())->toBeFalse()
        ->and($user->fresh()->remember_token)->not->toBe($oldRememberToken);
    $this->assertAuthenticatedAs($user, 'web');
});
