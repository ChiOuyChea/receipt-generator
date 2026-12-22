<?php

use App\Models\User;
use Illuminate\Support\Facades\Hash;

it('creates an owner account', function () {
    $this->artisan('app:create-owner', ['--name' => 'Chi', '--username' => ' Chi ', '--password' => 'long-enough'])
        ->assertSuccessful();

    $owner = User::query()->sole();
    expect($owner)
        ->username->toBe('chi')
        ->isOwner()->toBeTrue()
        ->is_active->toBeTrue()
        ->and(Hash::check('long-enough', $owner->password))->toBeTrue();
});

it('refuses a taken username or a short password', function (array $options, string $message) {
    User::factory()->create(['username' => 'chi']);

    $this->artisan('app:create-owner', ['--name' => 'Chi', ...$options])
        ->expectsOutputToContain($message)
        ->assertFailed();

    expect(User::query()->count())->toBe(1);
})->with([
    'taken' => [['--username' => 'CHI', '--password' => 'long-enough'], 'already been taken'],
    'short password' => [['--username' => 'other', '--password' => 'short'], 'at least 8 characters'],
]);
