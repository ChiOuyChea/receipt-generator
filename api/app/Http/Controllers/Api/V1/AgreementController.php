<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Agreements\AgreementActivity;
use App\Actions\Agreements\ApproveAgreement;
use App\Actions\Agreements\CreateAgreement;
use App\Actions\Agreements\RevertAgreementToDraft;
use App\Actions\Agreements\UpdateAgreement;
use App\Enums\AgreementStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\Agreements\StoreAgreementRequest;
use App\Http\Requests\Agreements\UpdateAgreementRequest;
use App\Http\Requests\Payments\PaymentRequest;
use App\Http\Resources\ActivityResource;
use App\Http\Resources\AgreementResource;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Support\AgreementLifecycle;
use App\Support\Sql;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Spatie\Activitylog\Models\Activity;

class AgreementController extends Controller
{
    public const RELATIONS = ['creator', 'approver', 'editor', 'handoverUser', 'receipt', 'swappedFrom', 'swappedTo', 'buyerCancellation.causer'];

    /**
     * Filter by tab (all, draft, active, paid, closed), attention flag and search. Sorted by
     * recent activity (default), what's left to pay, what's been paid, longest without a payment,
     * or next payment. With `page`, numbered pages with a total (the list's pager); without it,
     * cursor pages as before (pickers).
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'status' => ['nullable', 'in:all,draft,active,paid,closed'],
            'attention' => ['nullable', Rule::in(['any', 'delivery', ...AgreementLifecycle::FLAGS])],
            'sort' => ['nullable', 'in:recent,remaining,paid,inactive,next_payment'],
            'search' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $perPage = $request->integer('per_page', 20);
        $query = Agreement::query()
            ->with(self::RELATIONS)
            ->withBalance()
            ->whereIn('status', AgreementStatus::forGroup($request->string('status', 'all')->toString()))
            ->search($request->string('search'));

        if ($attention = $request->string('attention')->toString()) {
            if ($attention === 'delivery') {
                $query->where(fn ($q) => $q->needsAttention('delivery_due_soon')->orWhere(fn ($q) => $q->needsAttention('delivery_overdue')));
            } else {
                $query->needsAttention($attention);
            }
        }

        $sort = $request->string('sort', 'recent')->toString();
        $this->orderBy($query, $sort);
        $query->orderByDesc('id');

        if ($request->filled('page')) {
            return AgreementResource::collection($query->paginate($perPage)->withQueryString());
        }

        if ($sort === 'recent') {
            return AgreementResource::collection($query->cursorPaginate($perPage)->withQueryString());
        }

        // Computed orders can't use cursors; pages are numbered instead ("p2", "p3", …).
        $page = max(1, (int) ltrim((string) $request->query('cursor', 'p1'), 'p'));
        // One extra row tells whether there's a next page.
        $rows = $query->skip(($page - 1) * $perPage)->take($perPage + 1)->get();

        return AgreementResource::collection($rows->take($perPage))
            ->additional(['meta' => ['next_cursor' => $rows->count() > $perPage ? 'p'.($page + 1) : null]]);
    }

    /** The list order for `sort`; callers add `id desc` last, so equal rows keep a stable order. */
    private function orderBy(Builder $query, string $sort): void
    {
        if ($sort === 'recent') {
            $query->orderByDesc('updated_at');

            return;
        }

        $paid = '(select coalesce(sum(p.amount_cents), 0) from agreement_payments p where p.agreement_id = agreements.id and p.deleted_at is null)';
        if ($sort === 'remaining') {
            // Only active agreements still owe anything; drafts and closed ones sort after them.
            $query->orderByRaw("case when status = 'active' then coalesce(total_price_cents, 0) - {$paid} else -1 end desc");
        } elseif ($sort === 'paid') {
            // Share of the price paid, any status: 90% of $210 before 50% of $900. Equal shares put
            // more money first; agreements without a price yet (drafts) sort last. The decimals keep
            // shares that are only nearly equal apart.
            $query->orderByRaw("case when total_price_cents > 0 then cast({$paid} as decimal(30, 12)) / total_price_cents end desc")
                ->orderByRaw("{$paid} desc");
        } elseif ($sort === 'next_payment') {
            // Active agreements with a schedule by next payment date, most late first; then active
            // ones without a schedule, longest inactive first; then everything else.
            $scheduled = "status = 'active' and approved_on is not null and payment_every is not null and payment_unit is not null";
            $query->orderByRaw("case when {$scheduled} then 0 when status = 'active' then 1 else 2 end")
                ->orderByRaw(Sql::nullsLast("case when {$scheduled} then ".AgreementLifecycle::nextPaymentSql().' end'))
                ->orderByRaw(Sql::nullsLast("case when status = 'active' then ".AgreementLifecycle::anchorSql().' end'));
        } else {
            $query->orderByRaw(Sql::nullsLast(AgreementLifecycle::anchorSql()));
        }
    }

    /** Tab counts and the dashboard figures (plan §5.2), straight from the data. */
    public function summary(): JsonResponse
    {
        $byStatus = Agreement::query()->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status');
        $count = fn (string $group) => (int) collect(AgreementStatus::forGroup($group))->sum(fn ($status) => $byStatus[$status] ?? 0);

        $paid = '(select coalesce(sum(p.amount_cents), 0) from agreement_payments p where p.agreement_id = agreements.id and p.deleted_at is null)';
        $outstanding = (int) Agreement::query()->where('status', AgreementStatus::Active)->sum(DB::raw("coalesce(total_price_cents, 0) - {$paid}"));

        $month = today();
        $collected = (int) AgreementPayment::query()
            ->whereBetween('paid_on', [$month->copy()->startOfMonth()->toDateString(), $month->copy()->endOfMonth()->toDateString()])
            ->whereHas('agreement')
            ->sum('amount_cents');

        $attention = collect(AgreementLifecycle::FLAGS)->mapWithKeys(fn (string $flag) => [$flag => Agreement::query()->needsAttention($flag)->count()]);

        return response()->json(['data' => [
            'counts' => [
                'all' => $count('all'),
                'draft' => $count('draft'),
                'active' => $count('active'),
                'paid' => $count('paid'),
                'closed' => $count('closed'),
            ],
            'outstanding_cents' => $outstanding,
            'collected_this_month_cents' => $collected,
            'attention' => [
                'total' => Agreement::query()->needsAttention('any')->count(),
                ...$attention->all(),
            ],
        ]]);
    }

    /**
     * Models used on earlier agreements, for filling in a new one (Phase 7b). One row per model,
     * ignoring case and extra spaces, named the way it's written most often, with the price from
     * its most recent agreement that isn't a draft (drafts may hold unfinished prices; one is used
     * only when the model has nothing else), that agreement's number and date, and how many
     * agreements used the model.
     * Drafts count only once they have a price, so half-typed ones stay out; Trash is left out,
     * and so is `except` (the agreement being edited). Without a search: the most recently used
     * models; with one: models containing it, those starting with it first.
     */
    public function models(Request $request): JsonResponse
    {
        $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'except' => ['nullable', 'uuid'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:20'],
        ]);
        $search = trim($request->string('search')->toString());
        $limit = $request->integer('limit', $search === '' ? 6 : 8);

        $where = ['a.deleted_at is null', "trim(coalesce(a.model, '')) <> ''", "(a.status <> 'draft' or coalesce(a.total_price_cents, 0) > 0)"];
        $bindings = [];
        if ($except = $request->string('except')->toString()) {
            $where[] = 'a.id <> ?';
            $bindings[] = $except;
        }
        $order = 'used.last_used_at desc, '.Sql::alphabetical('spelling.model');
        $orderBindings = [];
        if ($search !== '') {
            $escaped = addcslashes($search, '\\%_');
            $where[] = Sql::like('a.model');
            $bindings[] = "%{$escaped}%";
            $order = '('.Sql::like('spelling.model').') desc, '.$order;
            $orderBindings[] = "{$escaped}%";
        }

        // `clean`: the name with extra spaces taken out; `name_key`: the same, ignoring case.
        $rows = DB::select(
            "with base as (
                select a.id, a.status, a.total_price_cents, a.number, a.approved_on, a.created_at,
                    regexp_replace(trim(a.model), '[[:space:]]+', ' ') as clean,
                    lower(regexp_replace(trim(a.model), '[[:space:]]+', ' ')) as name_key
                from agreements a
                where ".implode(' and ', $where)."
            ),
            used as (
                select name_key, count(*) as uses, max(created_at) as last_used_at from base group by name_key
            ),
            spelling as (
                select name_key, clean as model,
                    row_number() over (partition by name_key order by count(*) desc, max(created_at) desc, clean) as place
                from base group by name_key, clean
            ),
            priced as (
                select name_key, total_price_cents, number, coalesce(approved_on, date(created_at)) as used_on,
                    row_number() over (partition by name_key order by (status = 'draft'), created_at desc, id desc) as place
                from base
            )
            select spelling.model, priced.total_price_cents, priced.number, priced.used_on, used.uses
            from used
            join spelling on spelling.name_key = used.name_key and spelling.place = 1
            join priced on priced.name_key = used.name_key and priced.place = 1
            order by {$order}
            limit ?",
            [...$bindings, ...$orderBindings, $limit],
        );

        return response()->json(['data' => array_map(fn (object $row) => [
            'model' => $row->model,
            'total_price_cents' => $row->total_price_cents === null ? null : (int) $row->total_price_cents,
            'agreement_number' => $row->number,
            'used_on' => substr((string) $row->used_on, 0, 10),
            'uses' => (int) $row->uses,
        ], $rows)]);
    }

    public function store(StoreAgreementRequest $request, CreateAgreement $create): JsonResponse
    {
        [$agreement, $created] = $create->handle($request->user(), $request->validated());

        return $this->present($agreement)->response()->setStatusCode($created ? 201 : 200);
    }

    public function show(Agreement $agreement): AgreementResource
    {
        return $this->present($agreement);
    }

    public function update(UpdateAgreementRequest $request, Agreement $agreement, UpdateAgreement $update): AgreementResource
    {
        return $this->present($update->handle($request->user(), $agreement, $request->validated()));
    }

    public function approve(Request $request, Agreement $agreement, ApproveAgreement $approve): AgreementResource
    {
        $withPayment = $request->filled('first_payment');
        $validated = $request->validate([
            'approved_on' => ['nullable', 'date_format:Y-m-d'],
            'consent' => ['accepted'],
            ...($withPayment ? [
                'first_payment' => ['array'],
                'first_payment.id' => ['required', 'uuid'],
                'first_payment.confirmed' => ['sometimes', 'boolean'],
                ...PaymentRequest::fieldRules('first_payment.'),
            ] : []),
        ]);

        $approvedOn = $request->filled('approved_on') ? Carbon::parse($request->input('approved_on')) : today();

        return $this->present($approve->handle($request->user(), $agreement, $approvedOn, $withPayment ? $validated['first_payment'] : null));
    }

    public function revertToDraft(Request $request, Agreement $agreement, RevertAgreementToDraft $revert): AgreementResource
    {
        return $this->present($revert->handle($request->user(), $agreement));
    }

    /** A new draft with the same details (and a new number). */
    public function duplicate(Request $request, Agreement $agreement, CreateAgreement $create): JsonResponse
    {
        [$copy] = $create->handle($request->user(), [
            'title' => $agreement->title,
            'title_is_custom' => $agreement->title_is_custom,
            'model' => $agreement->model,
            'total_price_cents' => $agreement->total_price_cents,
            'buyer_name' => $agreement->buyer_name,
            'buyer_phone' => $agreement->buyer_phone,
            'seller_name' => $agreement->seller_name,
            'seller_phone' => $agreement->seller_phone,
            'delivery_days' => $agreement->delivery_days,
            'internal_note' => $agreement->internal_note,
            'payment_every' => $agreement->payment_every,
            'payment_unit' => $agreement->payment_unit,
        ], duplicateOf: $agreement);

        return $this->present($copy)->response()->setStatusCode(201);
    }

    /** Owner only (route middleware). Soft delete: restorable from Trash. */
    public function destroy(Request $request, Agreement $agreement): Response
    {
        $agreement->delete();
        AgreementActivity::log($agreement, $request->user(), 'deleted');

        return response()->noContent();
    }

    public function restore(Request $request, Agreement $agreement): AgreementResource
    {
        $agreement->restore();
        AgreementActivity::log($agreement, $request->user(), 'restored');

        return $this->present($agreement);
    }

    public function activity(Agreement $agreement): AnonymousResourceCollection
    {
        $entries = Activity::query()
            ->where('subject_type', $agreement->getMorphClass())
            ->where('subject_id', $agreement->getKey())
            ->with('causer')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(200)
            ->get();

        return ActivityResource::collection($entries);
    }

    private function present(Agreement $agreement): AgreementResource
    {
        return new AgreementResource($agreement->load(self::RELATIONS)->loadBalance());
    }
}
