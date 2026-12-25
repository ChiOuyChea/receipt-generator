<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\AgreementResource;
use App\Models\Agreement;
use App\Models\Receipt;
use App\Support\Sql;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Customers (Phase 6): not a table of their own. A customer is a phone number (digits only)
 * seen on agreements or receipts, named by the most recent name used with it. Records in Trash
 * are left out.
 */
class CustomerController extends Controller
{
    private const PER_PAGE = 30;

    /**
     * Newest activity first; search by name or phone digits. With `page`, numbered pages with a
     * total (the list's pager); without it, cursor pages "p1", "p2", … as before.
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'cursor' => ['nullable', 'string', 'max:10'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);
        $perPage = $request->integer('per_page', self::PER_PAGE);
        $numbered = $request->filled('page');
        $page = $numbered ? $request->integer('page') : max(1, (int) ltrim((string) $request->query('cursor', 'p1'), 'p'));

        [$where, $bindings] = $this->searchCondition($request->string('search')->toString());
        // One extra row tells whether there's a next page.
        $rows = DB::select(
            $this->customersSql()." {$where} order by c.last_seen_at desc, c.phone_key limit ? offset ?",
            [...$bindings, $perPage + 1, ($page - 1) * $perPage],
        );
        $data = array_map(fn ($row) => $this->present($row), array_slice($rows, 0, $perPage));

        if (! $numbered) {
            return response()->json(['data' => $data, 'meta' => ['next_cursor' => count($rows) > $perPage ? 'p'.($page + 1) : null]]);
        }

        $total = (int) DB::selectOne("select count(*) as total from ({$this->customersSql()} {$where}) counted", $bindings)->total;
        $from = ($page - 1) * $perPage;

        return response()->json(['data' => $data, 'meta' => [
            'current_page' => $page,
            'last_page' => max(1, (int) ceil($total / $perPage)),
            'per_page' => $perPage,
            'total' => $total,
            'from' => $data === [] ? null : $from + 1,
            'to' => $data === [] ? null : $from + count($data),
        ]]);
    }

    /** Past buyers for the agreement editor: name and phone. */
    public function suggestions(Request $request): JsonResponse
    {
        $request->validate(['q' => ['required', 'string', 'min:2', 'max:100']]);
        [$where, $bindings] = $this->searchCondition($request->string('q')->toString());
        $rows = DB::select($this->customersSql()." {$where} order by c.last_seen_at desc, c.phone_key limit 8", $bindings);

        return response()->json(['data' => array_map(fn ($row) => [
            'phone_key' => $row->phone_key,
            'name' => $row->name ?? '',
            'phone' => $row->phone ?? '',
        ], $rows)]);
    }

    public function show(string $phone): JsonResponse
    {
        $rows = DB::select($this->customersSql().' where c.phone_key = ?', [$phone]);
        abort_if($rows === [], 404);

        $agreements = Agreement::query()
            ->with(AgreementController::RELATIONS)
            ->withBalance()
            ->where('buyer_phone_normalized', $phone)
            ->orderByDesc('updated_at')
            ->get();

        $receipts = Receipt::query()->where('phone_normalized', $phone)->orderByDesc('issued_on')->orderByDesc('created_at')->limit(50)->get();

        $names = collect([...$agreements->pluck('buyer_name'), ...$receipts->pluck('customer_name')])
            ->filter()->map(fn ($name) => trim($name))->unique()->values();

        return response()->json(['data' => [
            ...$this->present($rows[0]),
            'names' => $names,
            'receipts_total_cents' => (int) Receipt::query()->counted()->where('phone_normalized', $phone)->sum('final_total_cents'),
            'agreements' => AgreementResource::collection($agreements),
            'receipts' => $receipts->map(fn (Receipt $r) => [
                'id' => $r->id,
                'receipt_number' => $r->receipt_number,
                'issued_on' => $r->issued_on?->toDateString(),
                'customer_name' => $r->customer_name ?? '',
                'final_total_cents' => $r->final_total_cents,
                'agreement_id' => $r->agreement_id,
                'status' => $r->status,
                'delivery_service' => $r->delivery_service ?? '',
            ]),
            'warranties' => $this->warranties($phone),
        ]]);
    }

    /**
     * Products sold to this customer with a warranty (plan-warranty.md §3.6), latest end first, at
     * most 100. Receipts in Trash and cancelled orders are left out.
     *
     * @return list<array<string, mixed>>
     */
    private function warranties(string $phone): array
    {
        return DB::table('receipt_items')
            ->join('receipts', 'receipts.id', '=', 'receipt_items.receipt_id')
            ->whereNull('receipts.deleted_at')
            ->where('receipts.status', '<>', Receipt::STATUS_CANCELLED)
            ->where('receipts.phone_normalized', $phone)
            ->whereNotNull('receipt_items.warranty_ends_on')
            ->orderByDesc('receipt_items.warranty_ends_on')
            ->orderByDesc('receipts.created_at')
            ->orderBy('receipt_items.position')
            ->limit(100)
            ->get([
                'receipts.id as receipt_id', 'receipts.receipt_number', 'receipts.issued_on',
                'receipt_items.name', 'receipt_items.quantity',
                'receipt_items.warranty_value', 'receipt_items.warranty_unit', 'receipt_items.warranty_ends_on',
            ])
            ->map(fn (object $row) => [
                'receipt_id' => $row->receipt_id,
                'receipt_number' => $row->receipt_number,
                'issued_on' => substr((string) $row->issued_on, 0, 10),
                'name' => $row->name,
                'quantity' => (float) $row->quantity,
                'warranty_value' => (int) $row->warranty_value,
                'warranty_unit' => $row->warranty_unit,
                'warranty_ends_on' => substr((string) $row->warranty_ends_on, 0, 10),
            ])
            ->all();
    }

    /**
     * One row per customer: the name and phone from their latest agreement (formal, full names),
     * else from their latest receipt; counts, money still owed on active
     * agreements and money paid (swapped and refunded agreements don't count as paid; money kept when
     * the buyer cancelled does). A cancelled order still makes its buyer a customer, but isn't in the
     * receipt count.
     */
    private function customersSql(): string
    {
        $people = '
            select buyer_phone_normalized as phone_key, buyer_name as name, buyer_phone as phone, updated_at as seen_at, 1 as is_agreement, 0 as is_counted_receipt
            from agreements where deleted_at is null and buyer_phone_normalized is not null
            union all
            select phone_normalized, customer_name, phone, created_at, 0, case when status <> \'cancelled\' then 1 else 0 end
            from receipts where deleted_at is null and phone_normalized is not null';

        $grouped = "
            select phone_key,
                max(case when name_place = 1 and has_name then name end) as name,
                max(case when phone_place = 1 then phone end) as phone,
                sum(is_agreement) as agreements_count,
                sum(is_counted_receipt) as receipts_count,
                max(seen_at) as last_seen_at
            from (
                select named.*,
                    row_number() over (partition by phone_key order by has_name desc, is_agreement desc, seen_at desc) as name_place,
                    row_number() over (partition by phone_key order by is_agreement desc, seen_at desc) as phone_place
                from (select people.*, coalesce(trim(name), '') <> '' as has_name from ({$people}) people) named
            ) placed group by phone_key";

        $balances = "
            select a.buyer_phone_normalized as phone_key,
                sum(case when a.status = 'active' then coalesce(a.total_price_cents, 0) - coalesce(p.paid, 0) else 0 end) as owed_cents,
                sum(case when a.status in ('active', 'paid', 'terminated') or (a.status = 'cancelled' and a.close_reason = 'buyer_request') then coalesce(p.paid, 0) else 0 end) as paid_cents,
                sum(a.status = 'active') as active_count
            from agreements a
            left join (select agreement_id, sum(amount_cents) as paid from agreement_payments where deleted_at is null group by agreement_id) p on p.agreement_id = a.id
            where a.deleted_at is null and a.buyer_phone_normalized is not null
            group by a.buyer_phone_normalized";

        return "select c.*, coalesce(b.owed_cents, 0) as owed_cents, coalesce(b.paid_cents, 0) as paid_cents, coalesce(b.active_count, 0) as active_count
            from ({$grouped}) c left join ({$balances}) b on b.phone_key = c.phone_key";
    }

    /** @return array{0: string, 1: list<string>} */
    private function searchCondition(string $term): array
    {
        $term = trim($term);
        if ($term === '') {
            return ['', []];
        }

        $like = '%'.addcslashes($term, '\\%_').'%';
        $digits = preg_match('/^[0-9+\-\s]+$/', $term) ? Agreement::normalizePhone($term) : null;

        if ($digits !== null && strlen($digits) >= 3) {
            return ['where ('.Sql::like('c.name').' or c.phone_key like ?)', [$like, '%'.$digits.'%']];
        }

        return ['where '.Sql::like('c.name'), [$like]];
    }

    /** @return array<string, mixed> */
    private function present(object $row): array
    {
        return [
            'phone_key' => $row->phone_key,
            'name' => $row->name ?? '',
            'phone' => $row->phone ?? '',
            'agreements_count' => (int) $row->agreements_count,
            'active_count' => (int) $row->active_count,
            'receipts_count' => (int) $row->receipts_count,
            'owed_cents' => (int) $row->owed_cents,
            'paid_cents' => (int) $row->paid_cents,
            'last_seen_at' => $row->last_seen_at ? (new \DateTimeImmutable($row->last_seen_at))->format(DATE_ATOM) : null,
        ];
    }
}
