<?php

use Illuminate\Support\Facades\Route;

// API-only application: the Vue app is served separately from the repository root's dist/.
Route::get('/', fn () => response()->json(['app' => config('app.name'), 'status' => 'ok']));
