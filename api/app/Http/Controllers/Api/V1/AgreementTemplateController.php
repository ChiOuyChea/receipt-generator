<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Agreements\AgreementActivity;
use App\Enums\AgreementStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\AgreementResource;
use App\Models\Agreement;
use App\Models\AgreementTemplate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Agreement wording versions (Phase 6). Version 1 is built into the app; the owner publishes
 * later versions here. A published version is never changed: new agreements use the newest, and
 * every agreement keeps the wording it was made with (plan §3.5).
 */
class AgreementTemplateController extends Controller
{
    public function index(): JsonResponse
    {
        $versions = AgreementTemplate::query()->with('creator')->orderBy('version')->get()
            ->map(fn (AgreementTemplate $template) => [
                'version' => $template->version,
                'content' => $template->content,
                'note' => $template->note ?? '',
                'created_by' => $template->creator ? ['id' => $template->creator->id, 'name' => $template->creator->name] : null,
                'created_at' => $template->created_at?->toIso8601String(),
            ]);

        return response()->json(['data' => $versions, 'meta' => ['latest_version' => AgreementTemplate::latestVersion()]]);
    }

    /** Owner only (route middleware). */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'note' => ['nullable', 'string', 'max:500'],
            'content' => ['required', 'array'],
            'content.title' => ['required', 'string', 'max:200'],
            'content.productHeading' => ['required', 'string', 'max:200'],
            'content.modelLabel' => ['required', 'string', 'max:200'],
            'content.priceLabel' => ['required', 'string', 'max:200'],
            'content.priceNote' => ['nullable', 'string', 'max:300'],
            'content.buyerLabel' => ['required', 'string', 'max:200'],
            'content.sellerLabel' => ['required', 'string', 'max:200'],
            'content.clauses' => ['required', 'array', 'min:1', 'max:12'],
            'content.clauses.*.heading' => ['required', 'string', 'max:150'],
            'content.clauses.*.text' => ['nullable', 'string', 'max:2000'],
            'content.clauses.*.before' => ['nullable', 'string', 'max:1000'],
            'content.clauses.*.after' => ['nullable', 'string', 'max:1000'],
            'content.footer' => ['required', 'array'],
            'content.footer.draft' => ['required', 'string', 'max:100'],
            'content.footer.approved' => ['required', 'string', 'max:100'],
            'content.footer.blankNumber' => ['required', 'string', 'max:100'],
            'content.footer.blankDate' => ['required', 'string', 'max:100'],
            'content.footer.page' => ['required', 'string', 'max:100'],
        ]);

        // Exactly one clause holds the delivery-days blank ("before [days] after"); every other
        // clause is plain text.
        $clauses = array_values($data['content']['clauses']);
        $daysClauses = array_filter($clauses, fn (array $clause) => array_key_exists('before', $clause) || array_key_exists('after', $clause));
        if (count($daysClauses) !== 1) {
            throw ValidationException::withMessages(['content.clauses' => __('agreements.wording.one_days_clause')]);
        }
        foreach ($clauses as $index => $clause) {
            $isDays = array_key_exists('before', $clause) || array_key_exists('after', $clause);
            if (! $isDays && blank($clause['text'] ?? null)) {
                throw ValidationException::withMessages(["content.clauses.{$index}.text" => __('agreements.wording.clause_text')]);
            }
        }

        $content = [
            ...collect($data['content'])->only(['title', 'productHeading', 'modelLabel', 'priceLabel', 'priceNote', 'buyerLabel', 'sellerLabel'])->all(),
            'priceNote' => $data['content']['priceNote'] ?? '',
            'clauses' => array_map(fn (array $clause) => array_key_exists('before', $clause) || array_key_exists('after', $clause)
                ? ['heading' => $clause['heading'], 'before' => $clause['before'] ?? '', 'after' => $clause['after'] ?? '']
                : ['heading' => $clause['heading'], 'text' => $clause['text']], $clauses),
            'footer' => collect($data['content']['footer'])->only(['draft', 'approved', 'blankNumber', 'blankDate', 'page'])->all(),
        ];

        $template = DB::transaction(function () use ($request, $data, $content) {
            DB::table('agreement_templates')->lockForUpdate()->get(['version']);
            $template = new AgreementTemplate([
                'version' => AgreementTemplate::latestVersion() + 1,
                'content' => [...$content, 'version' => AgreementTemplate::latestVersion() + 1],
                'note' => $data['note'] ?? null,
            ]);
            $template->created_by = $request->user()->id;
            $template->save();

            return $template;
        });

        return response()->json(['data' => [
            'version' => $template->version,
            'content' => $template->content,
            'note' => $template->note ?? '',
            'created_by' => ['id' => $request->user()->id, 'name' => $request->user()->name],
            'created_at' => $template->created_at?->toIso8601String(),
        ]], 201);
    }

    /** A draft may move to the newest wording; approved agreements never change. */
    public function upgradeDraft(Request $request, Agreement $agreement): AgreementResource
    {
        $updated = DB::transaction(function () use ($request, $agreement) {
            /** @var Agreement $locked */
            $locked = Agreement::query()->lockForUpdate()->findOrFail($agreement->getKey());
            if ($locked->status !== AgreementStatus::Draft) {
                throw ValidationException::withMessages(['status' => __('agreements.wording.only_drafts')]);
            }

            $latest = AgreementTemplate::latestVersion();
            if ($locked->template_version !== $latest) {
                $from = $locked->template_version;
                $locked->template_version = $latest;
                $locked->updated_by = $request->user()->id;
                $locked->lock_version++;
                $locked->save();
                AgreementActivity::log($locked, $request->user(), 'wording_upgraded', ['from' => $from, 'to' => $latest]);
            }

            return $locked;
        });

        return new AgreementResource($updated->load(AgreementController::RELATIONS)->loadBalance());
    }
}
