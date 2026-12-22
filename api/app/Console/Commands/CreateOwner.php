<?php

namespace App\Console\Commands;

use App\Enums\Role;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

use function Laravel\Prompts\password;
use function Laravel\Prompts\text;

/**
 * Creates the first owner account (there is no public sign-up), or a recovery owner account.
 */
class CreateOwner extends Command
{
    protected $signature = 'app:create-owner
        {--name= : Display name}
        {--username= : Sign-in username (letters, numbers, dots, dashes, underscores)}
        {--password= : Password, at least 8 characters (prompted when omitted)}';

    protected $description = 'Create a shop owner account';

    public function handle(): int
    {
        $data = [
            'name' => $this->option('name') ?: text('Name', default: 'Owner', required: true),
            'username' => Str::lower(trim($this->option('username') ?: text('Username', required: true))),
            'password' => $this->option('password') ?: password('Password (at least 8 characters)', required: true),
        ];

        $validator = Validator::make($data, [
            'name' => ['required', 'string', 'max:80'],
            'username' => ['required', 'string', 'min:3', 'max:40', 'regex:/^[a-z0-9._-]+$/', Rule::unique('users', 'username')],
            'password' => ['required', 'string', 'max:255', Password::defaults()],
        ]);

        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $message) {
                $this->components->error($message);
            }

            return self::FAILURE;
        }

        User::query()->create([...$data, 'role' => Role::Owner, 'is_active' => true]);

        $this->components->info("Owner account \"{$data['username']}\" created. Sign in to the app with it.");

        return self::SUCCESS;
    }
}
