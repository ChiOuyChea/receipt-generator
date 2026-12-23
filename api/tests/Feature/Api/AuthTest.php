<?php

use App\Models\User;
use Illuminate\Support\Facades\Auth;

it('signs in with a username and password, ignoring case and spaces', function () {
    $user = User::factory()->owner()->create(['username' => 'chi', 'password' => 'secret-pass']);

    $this->postJson('/api/v1/auth/login', ['username' => ' CHI ', 'password' => 'secret-pass'])
        ->assertOk()
        ->assertJsonPath('data.username', 'chi')
        ->assertJsonPath('data.role', 'owner')
        ->assertJsonPath('data.permissions', ['shop.update', 'users.manage', 'records.delete', 'data.export', 'payments.confirm', 'products.hide', 'agreements.reopen_buyer_cancelled'])
        ->assertJsonMissingPath('data.password');

    $this->assertAuthenticatedAs($user, 'web');
    expect($user->fresh()->last_login_at)->not->toBeNull();
});

it('keeps the user signed in for 30 days with "remember me"', function () {
    User::factory()->create(['username' => 'dara', 'password' => 'secret-pass']);

    $response = $this->postJson('/api/v1/auth/login', ['username' => 'dara', 'password' => 'secret-pass', 'remember' => true])
        ->assertOk();

    $cookie = collect($response->headers->getCookies())
        ->first(fn ($cookie) => $cookie->getName() === Auth::guard('web')->getRecallerName());

    expect($cookie)->not->toBeNull()
        ->and($cookie->getExpiresTime())->toBeGreaterThan(now()->addDays(29)->timestamp)
        ->and($cookie->getExpiresTime())->toBeLessThanOrEqual(now()->addDays(30)->addMinute()->timestamp);
});

it('rejects a wrong password or unknown username with the same message', function (string $username, string $password) {
    User::factory()->create(['username' => 'dara', 'password' => 'secret-pass']);

    $this->postJson('/api/v1/auth/login', compact('username', 'password'))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['username' => 'The username or password is incorrect.']);

    $this->assertGuest('web');
})->with([
    'wrong password' => ['dara', 'wrong-pass'],
    'unknown user' => ['nobody', 'secret-pass'],
]);

it('tells a deactivated user why they cannot sign in', function () {
    User::factory()->inactive()->create(['username' => 'dara', 'password' => 'secret-pass']);

    $this->postJson('/api/v1/auth/login', ['username' => 'dara', 'password' => 'secret-pass'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['username' => 'This account has been deactivated. Ask the shop owner to reactivate it.']);

    $this->assertGuest('web');
});

it('answers in Khmer when the app is in Khmer', function () {
    $this->withHeader('Accept-Language', 'km')
        ->postJson('/api/v1/auth/login', ['username' => 'nobody', 'password' => 'x'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['username' => 'ឈ្មោះអ្នកប្រើ ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។']);

    $this->withHeader('Accept-Language', 'km')
        ->postJson('/api/v1/auth/login', [])
        ->assertJsonValidationErrors(['password' => 'សូមបំពេញ ពាក្យសម្ងាត់។']);
});

it('limits sign-in attempts to 5 a minute', function () {
    User::factory()->create(['username' => 'dara', 'password' => 'secret-pass']);

    foreach (range(1, 5) as $attempt) {
        $this->postJson('/api/v1/auth/login', ['username' => 'dara', 'password' => 'wrong'])->assertUnprocessable();
    }

    $this->postJson('/api/v1/auth/login', ['username' => 'dara', 'password' => 'secret-pass'])
        ->assertStatus(429)
        ->assertJsonPath('message', fn (string $message) => str_starts_with($message, 'Too many sign-in attempts.'));
});

it('only creates sessions for requests from the app itself', function () {
    User::factory()->create(['username' => 'dara', 'password' => 'secret-pass']);

    $this->withHeaders(['Origin' => 'https://evil.example', 'Referer' => 'https://evil.example/'])
        ->postJson('/api/v1/auth/login', ['username' => 'dara', 'password' => 'secret-pass'])
        ->assertStatus(400);

    $this->assertGuest('web');
});

it('signs out', function () {
    $this->actingAs(User::factory()->create());

    $this->postJson('/api/v1/auth/logout')->assertNoContent();

    $this->assertGuest('web');
});

it('returns JSON 401 to guests on protected routes', function (string $method, string $uri) {
    $this->json($method, $uri)->assertUnauthorized()->assertJsonStructure(['message']);
})->with([
    ['GET', '/api/v1/me'],
    ['PUT', '/api/v1/me/password'],
    ['GET', '/api/v1/shop'],
    ['PUT', '/api/v1/shop'],
    ['GET', '/api/v1/users'],
    ['POST', '/api/v1/auth/logout'],
]);

it('locks out a deactivated user on their next request', function () {
    $user = User::factory()->create();
    $this->actingAs($user);
    $user->update(['is_active' => false]);

    $this->getJson('/api/v1/me')
        ->assertUnauthorized()
        ->assertJsonPath('message', 'This account has been deactivated. Ask the shop owner to reactivate it.');

    $this->assertGuest('web');
});
