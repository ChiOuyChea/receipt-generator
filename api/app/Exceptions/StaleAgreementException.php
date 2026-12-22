<?php

namespace App\Exceptions;

use App\Http\Resources\AgreementResource;
use App\Models\Agreement;
use Exception;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The agreement changed since the client loaded it (its lock_version moved on). Answers 409 with
 * the current version, so the app can show who changed it and offer to reload.
 */
class StaleAgreementException extends Exception
{
    public function __construct(public readonly Agreement $current)
    {
        parent::__construct(__('agreements.conflict'));
    }

    public function render(Request $request): JsonResponse
    {
        return response()->json([
            'message' => $this->getMessage(),
            'data' => (new AgreementResource($this->current->load(['creator', 'approver', 'editor'])))->resolve($request),
        ], 409);
    }
}
