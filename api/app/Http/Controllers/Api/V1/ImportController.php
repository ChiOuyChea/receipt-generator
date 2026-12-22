<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Receipts\ImportLegacyReceipts;
use App\Http\Controllers\Controller;
use App\Http\Requests\Receipts\ImportReceiptsRequest;
use Illuminate\Http\JsonResponse;

class ImportController extends Controller
{
    /** One-time import of receipt history kept in a browser (safe to repeat). */
    public function receipts(ImportReceiptsRequest $request, ImportLegacyReceipts $import): JsonResponse
    {
        return response()->json(['data' => $import->handle($request->user(), $request->validated('receipts'))]);
    }
}
