# Plan: Phase 8: Today screen and payment confirmation

> Status: **Phase 8 done**: 8a, 8b, 8c and 8d (the Today screen), all 2026-12-11, see §12. Follows Phase 7 (`plan-phase7-schedule-and-list.md`) and Phases 0–6 (`plan-agreements-payments.md`).
> The decisions from the 2026-12-11 questions are in §1. Small open items, each with a proposed default, are in §11.

---

## 0. Summary

**The problem.** The day's activity is spread across screens. Payments sit inside each agreement's Payments tab, events sit inside each agreement's Activity tab, and receipts sit in the receipt history panel. Nothing records whether anyone checked that a payment's money actually arrived.

**What we add:**

1. **A Today screen, and everyone lands on it.** One page for a day:
   - totals, including a breakdown by method and currency
   - the payments recorded that day
   - the receipts made that day
   - the agreements whose payment is late or due
   - a timeline of every agreement event across all agreements

   Step through days with ‹ ›, the Yesterday chip or a date picker. The URL keeps the date.
2. **Payment confirmation ("Confirm received").** The owner ticks off each payment after seeing the money in the bank app or the cash drawer. This has a fast **Review** mode (slip photo next to the details; Enter confirms, then the next one opens) and a **Confirm all** button for a filtered set (for example "all 5 ABA payments, $230", once the ABA app's total matches).
3. **Confirmed payments are protected.** Staff can't edit or delete a confirmed payment. The owner can, but changing the money details puts the payment back to "To confirm".
4. **Smoother everyday flow from Today:**
   - quick actions: New receipt, Record payment (with an agreement search), New agreement
   - a "+ Payment" button on late or due agreements
   - a badge on the Today tab with the number of payments to confirm (owner only)

**What doesn't change:**
- Balances, Paid in full, the buyer's confirmation image, the statement, the agreement documents and the buyer page. A payment still counts toward the balance the moment it is recorded.
- Browser-only mode (no API) stays exactly as it is.
- The one intended behaviour change is the landing screen: Today instead of Receipts, for API mode only. You chose this.

---

## 1. Decisions (2026-12-11)

| # | Question | Decision |
|---|---|---|
| 1 | What "confirm" means | **The money was checked.** The payment counts toward the balance immediately, as today. It shows *To confirm* until someone ticks *Confirm received*. Totals, the confirmation image and Paid in full don't depend on it. |
| 2 | Who confirms and un-confirms | **Owner only.** New permission `payments.confirm`. Staff see the status but no buttons. |
| 3 | What Today shows | **All four:** agreement events, receipts made that day, payments late or due, and day totals. Payments are always shown. |
| 4 | Existing payments at go-live | **Confirm everything except today's.** Payments recorded before the go-live day are marked confirmed ("before checks started", no person). Payments recorded on the go-live day stay *To confirm*. |
| 5 | Editing a confirmed payment | **Owner only, and money changes reset it.** Staff can't edit or delete a confirmed payment. The owner can. A change to amount, currency, riel amount or rate, paid date or method makes it *To confirm* again. Note and slip edits keep it confirmed. |
| 6 | Which date puts a payment on a day | **The recorded date** (when someone entered it, Phnom Penh time). The day's totals follow the same date. Back-dated payments carry a "Paid 09 Dec" tag. |
| 7 | Other days | **Day stepper and picker.** ‹ › one day, Today and Yesterday chips, a date picker, and the date in the URL (`#/?date=2026-12-10`). |
| 8 | Placement | **Everyone lands on Today.** Today becomes the first tab and the home screen in API mode. Receipts moves to `#/receipts`. |

---

## 2. What's there today, and how it shapes the plan

- **No confirmation concept exists.** `agreement_payments` has `created_by` and `updated_by`, but nothing like "checked". This needs a migration plus a backfill (§6).
- **The activity log is per agreement.** Every payment and lifecycle change already goes to spatie `activity_log` (`log_name = 'agreements'`, subject = agreement), with events such as `payment_recorded`, `payment_updated`, `payment_deleted`, `approved`, `reminder_sent`, `handed_over`, `terminated` and others. The cross-agreement timeline only needs a date-range query on that table. **There is no index on `activity_log.created_at`**, so we add one.
- **Edit rights are per agreement, not per payment.** `PaymentPayload::can($agreement)` returns one `{update, delete}` for every payment. It becomes per payment and per user, so that staff and a confirmed payment give `false`.
- **"Confirmation" already means something.** The buyer-facing image is the *payment confirmation* (បញ្ជាក់ការបង់ប្រាក់), and each payment row has **Copy confirmation**. A plain "Confirm" button next to it would be confusing. The UI therefore says **Confirm received**, with the status chips **Received ✓** and **To confirm**. The code still uses `confirmed_at` and `payments.confirm`. Wording is open item §11.1.
- **The root path is Receipts.** `/` = `receipts` in `router/index.js`. `LoginPage` falls back to `/` after sign-in, and the router's catch-all redirects to `/`. If `/` becomes Today in API mode, sign-in, old `#/` bookmarks and unknown paths all land on Today with no extra logic. All in-app links to Receipts use `{ name: 'receipts' }` (top bar, the hand-over "Create receipt" flow), so they keep working at the new path. `tests/unit/routerAuth.test.js` asserts `/` → receipts in API mode, so those tests change on purpose.
- **Pieces to reuse:**
  - `PaymentDialogs.vue` already lets other pages record a payment (the customer page uses it).
  - `SlipViewerDialog.vue` shows slips.
  - `AgreementActivityList.vue` already turns entries into text.
  - `AgreementLifecycle` flags `payment_late` and `payment_due_soon` (Phase 7c) give the follow-up list.
  - The receipt history functions give re-download and copy image.
- **`AgreementsPage` ignores the URL query**, so a "4 others need attention" link can't filter the list yet. We add `?attention=` and `?status=` support (additive).
- **Time zone.** `config/app.php` uses `Asia/Phnom_Penh`, and timestamps are stored in it. Day boundaries are computed on the server, and the response says what "today" is, so a phone with a wrong clock can't shift the day.

---

## 3. Payment confirmation: rules

### 3.1 Data (`agreement_payments`, additive)

| Column | Type | Notes |
|---|---|---|
| `confirmed_at` | `timestamp(6)` nullable | null = To confirm |
| `confirmed_by` | FK users, nullable, `nullOnDelete` | null with a `confirmed_at` = confirmed by the go-live backfill ("before checks started") |

- CHECK: `confirmed_by IS NULL OR confirmed_at IS NOT NULL`.
- Partial index for the queue and the badge: `(created_at) WHERE confirmed_at IS NULL AND deleted_at IS NULL`.
- Index `(created_at)` for the day query.

### 3.2 Who can do what

| Action | Owner | Staff |
|---|:-:|:-:|
| See *Received ✓* / *To confirm* | ✔ | ✔ |
| Confirm received, un-confirm, Confirm all | ✔ | – |
| Edit or delete an **unconfirmed** payment | ✔ (as today) | ✔ (as today) |
| Edit or delete a **confirmed** payment | ✔ | – (server 403: "The owner confirmed this payment. Ask the owner to change it.") |
| Add a slip photo to a confirmed payment | ✔ | ✔ (it only adds proof) |
| Remove a slip from a confirmed payment | ✔ | – |
| Restore (Undo) a deleted confirmed payment | ✔ | – |

### 3.3 What changes the status

| Event | Result |
|---|---|
| Payment recorded (anyone, including the approve dialog's first payment) | To confirm. **Exception:** when the owner records it with **"I've checked the money"** ticked, it is created confirmed (§5.5, open item §11.2). |
| Owner taps Confirm received | Confirmed now, by the owner. Logged `payment_confirmed`. |
| Owner un-confirms | To confirm. Logged `payment_unconfirmed` (optional reason). |
| Owner edits amount, currency, riel amount or rate, paid date, method or method text | To confirm, **unless** the owner ticks "Keep confirmed: I checked the new details" in the edit dialog. `payment_updated` records `confirmation_cleared: true`. |
| Note or slip edits | No change. |
| Delete, then restore | Restore brings it back as it was (confirmed or not). |
| Agreement closed (terminated, refunded, cancelled) | No change. Confirming is still allowed: the money still arrived, even if the agreement ended. |
| Agreement in Trash | Its payments leave the queue and the badge, and can't be confirmed. |

### 3.4 Safety against stale screens

The owner might confirm a payment while a staff member edits it. Each confirm request carries the payment's `version` the owner was looking at: a fingerprint of the details being checked (amount, currency, riel amount and rate, paid date, method). A note or slip change doesn't alter it, and it doesn't depend on the clock.
- If the payment changed since, the server answers **409** and the app says "This payment changed (Dara edited it 1 min ago). Check it again." It then reloads the row.
- **Confirm all** sends the `(id, version)` pairs it displayed. Changed or already-confirmed ones are skipped and reported: "4 confirmed · 1 changed, check it again."
- Confirming is **idempotent**: confirming a confirmed payment returns 200 and changes nothing.

---

## 4. The Today screen

### 4.1 What a day contains (server-computed, one request)

| Section | Rule |
|---|---|
| **Totals** | Over the payments **recorded** that day (not deleted): USD total and count; a **per-method** breakdown (Cash, ABA, ACLEDA, Wing, Other), each split by currency (USD `$`, riel `៛` with its USD value); to-confirm count and amount; confirmed count. Receipts: count and total. |
| **Payments** | Recorded that day, newest first, each with its agreement (number, buyer, phone, model, status), slips, recorder, ledger number (#N), **balance after**, back-dated tag (when `paid_on` ≠ the recorded day) and per-payment `can`. Deleted ones are left out (the timeline shows "recorded" then "deleted"). |
| **Receipts** | Made that day, by `issued_on` (the date printed on the receipt; for offline receipts synced later this is the day they were really made, §11.4). Number, customer, total, time, made by. |
| **Follow up** | **Only when viewing today**, because it is about now: active agreements flagged `payment_late`, then `payment_due_soon` (due today first), with next payment date, last paid, remaining and schedule. Plus a count of other attention flags (reminder due, can terminate, delivery due or overdue, awaiting reply) linking to the filtered Agreements list. |
| **Timeline** | All `activity_log` entries with `log_name = 'agreements'` created that day, across agreements, newest first, each with its agreement's number, buyer and model. Receipts are merged in by time. 100 per page with **Show more**. Bulk confirmations are grouped ("Owner confirmed 12 payments · $640") by their batch id. |
| **Other days to confirm** (owner) | Count, amount and oldest date of unconfirmed payments recorded on **any other day** than the viewed one (`other_days_to_confirm`). This is the safety net: a day the owner skipped never disappears from view. |

### 4.2 Desktop layout (≥ 1024 px)

```
┌ [Today ③] Receipts  Agreements  Customers  Team ─────────────────────────────── [Owner ▾] ┐
│                                                                                            │
│  ‹  Thursday, 11 December 2026  ›   (Today) (Yesterday) [📅]          Updated 1 min ago  ⟳ │
│  [+ New receipt]  [+ Record payment]  [+ New agreement]                                    │
│                                                                                            │
│  ┌ Recorded ────────┐ ┌ To confirm ──────┐ ┌ Receipts ───────┐ ┌ Follow up ──────┐         │
│  │ $640.00          │ │ 3 · $190.00      │ │ 4 · $380.00     │ │ 2 late          │         │
│  │ 9 payments       │ │ [Review ▸]       │ │                 │ │ 3 due soon      │         │
│  └──────────────────┘ └──────────────────┘ └─────────────────┘ └─────────────────┘         │
│  (Cash $200) (ABA $310) (ACLEDA $80) (Wing $50) (៛120,000 ≈ $30)   ← method chips filter   │
│                                                                                            │
│  ⚠ 2 payments from earlier days are still to confirm ($75 · oldest 08 Dec)   [Review]     │
│                                                                                            │
│ ┌ Payments (9) ─ (All) (To confirm 3) (Received 6) ──────────── [✓ Confirm all 3] ┐ ┌ Follow up ──────────────┐
│ │ 14:05  $50.00  ABA  🖼2   AGR-0012 · Sok Dara · iPhone 16 Pro         To confirm │ │ Late                    │
│ │        #4 · $650 left · by Dara · Paid 10 Dec (back-dated)   [Confirm received] ⋯│ │ AGR-0007 Chan Sophea    │
│ │ 13:20  $100.00 Cash       AGR-0004 · Lim Vanna · Galaxy S25          Received ✓  │ │ due 05 Dec · 6 days late│
│ │        #2 · $300 left · by Owner                                   ✓ Owner 13:40 ⋯│ │ $650 left   [+ Payment] │
│ └───────────────────────────────────────────────────────────────────────────────────┘ │ Due soon …              │
│ ┌ Receipts (4) ─────────────────────────────────────────────────────────────────────┐ │ 4 others need attention→│
│ │ 09:12  ChiOuy-20261211     Sok Dara     $120.00   by Dara      [PDF] [Copy image]  │ └─────────────────────────┘
│ └───────────────────────────────────────────────────────────────────────────────────┘ ┌ Activity ─ (All ▾)(Who ▾)┐
│                                                                                        │ 14:05 Dara recorded $50  │
│                                                                                        │   AGR-0012 · Sok Dara    │
│                                                                                        │ 13:40 Owner confirmed …  │
│                                                                                        │ 11:02 Dara approved …    │
│                                                                                        │ [Show more]              │
│                                                                                        └──────────────────────────┘
```

- **Row actions (⋯):** Open agreement · View slips · Copy confirmation (the buyer image, as today) · Edit · Delete · Un-confirm (owner). The status chip carries text and colour (amber *To confirm*, green *Received ✓*), never colour alone.
- **The method chips filter the payment list.** "Confirm all" then acts on the filtered set, and its label says so: *Confirm all 5 ABA · $230*.
- **The page width is `max-w-7xl`**, the same as the top bar. The right column is 360 px.

### 4.3 Phone layout (< 768 px)

```
┌──────────────────────────────┐
│ ‹  Thu 11 Dec  ›   (Yesterday)📅│
│ [+ Receipt] [+ Payment] [+ Agr]│
│ ┌ Recorded ──┐ ┌ To confirm ─┐ │
│ │ $640 · 9   │ │ 3 · $190    │ │
│ └────────────┘ └─────────────┘ │
│ ┌ Receipts ──┐ ┌ Follow up ──┐ │
│ │ 4 · $380   │ │ 2 late      │ │
│ └────────────┘ └─────────────┘ │
│ ← (Cash $200)(ABA $310)(…) →   │  horizontal scroll
│ ⚠ 2 earlier to confirm  [Review]│
│ [Payments 9][Follow up 5][Receipts 4][Activity 23] │  tabs, URL keeps the tab
│ ┌──────────────────────────┐   │
│ │ $50.00 · ABA · 14:05  🖼 │   │  card rows
│ │ Sok Dara · AGR-0012      │   │
│ │ To confirm   [Confirm ✓] │   │
│ └──────────────────────────┘   │
│ ┌────── sticky (owner) ─────┐  │
│ │   Review 3 to confirm  ▸  │  │
│ └───────────────────────────┘  │
└──────────────────────────────┘
```

Touch targets are ≥ 44 px. Swiping a card doesn't confirm it, because an accidental swipe on money is worse than one tap.

### 4.4 Review mode (the fast way to confirm)

```
┌ Confirm received · 2 of 5 ─────────────────────────────────────────── ✕ ┐
│ ┌──────────────── slip photo (zoom, ‹ 1/2 ›) ─────┐   $50.00              │
│ │                                                  │   ABA · paid 11 Dec   │
│ │                                                  │   AGR-0012 · Sok Dara │
│ │                                                  │   iPhone 16 Pro       │
│ │                                                  │   #4 · $650 left after│
│ └──────────────────────────────────────────────────┘   by Dara · 14:05     │
│                                                        Note: "via husband" │
│ [Open agreement ↗]             [Skip  S]      [✓ Confirm received  ⏎]      │
└────────────────────────────────────────────────────────────────────────────┘
```

- It opens from the **To confirm** card, the sticky phone bar, the "earlier" banner (all days) or a row. It walks the current filter, oldest first.
- Keys: **Enter** confirms, **S** or **→** skips, **←** goes back, **Esc** closes. Focus stays on the Confirm button. Each confirm is saved at once (optimistic, rolled back on error), so closing midway loses nothing.
- **No slip:** "No slip photo. Check $50.00 in your ABA app or the cash drawer." For riel it shows the ៛ amount first, then its USD value.
- **The end screen:** "5 checked: 4 confirmed, 1 skipped" with [Done] [Review skipped].
- On a phone it is a full-screen sheet: slip on top, details below, buttons in a sticky footer.

### 4.5 Day navigation and freshness

- `#/` = today (live). `#/?date=2026-12-10` = a fixed day. › is disabled on today, and the picker's max is today. Viewing today, the URL carries no date, so a bookmark always opens the current day.
- **Live refresh:** every 60 s while the tab is visible, on window focus, and right after your own changes. The refresh is silent (no skeleton), and new rows fade in. "Updated 1 min ago · ⟳".
- **Midnight.** If the server's day moves on while you're on live Today, the page follows it. A fixed date stays put.
- **States:**
  - loading skeletons
  - an empty day ("Nothing recorded on Wed 10 Dec", with ‹ to step back)
  - an error, with Retry
  - **offline:** "You're offline. Receipts still work." with [New receipt] as the main button. The last loaded day stays visible, and confirm buttons are disabled with "Needs a connection".

### 4.6 Navigation and badge

- Top bar: **Today** · Receipts · Agreements · Customers · Team. Today is first.
- **Badge (owner only):** the count of all unconfirmed payments, from any day (agreements not in Trash). aria-label: "Today, 3 payments to confirm". It refreshes on focus, after payment changes, and every 2 minutes. Over 99 it shows "99+".
- If a page refuses a user for lack of permission, they are now sent to `/` (Today) instead of Receipts.

---

## 5. Changes on existing screens (additive)

### 5.1 Agreement detail: Payments tab
- Each row gets the status chip (*To confirm* or *Received ✓*), with "by Owner · 11 Dec 13:40" or "before checks started" in its tooltip.
- **Owner:** Confirm received or Un-confirm in the row and its menu.
- **Staff, on a confirmed row:** Edit, Delete and Remove slip are hidden. A lock icon reads "Confirmed by the owner".

### 5.2 Balance card
When anything is unconfirmed, an extra line appears: "Received ✓ $300 of $350 paid · 1 to confirm". It is worked out from the payment list the page already loads, so the API doesn't change.

### 5.3 Mark handed over and Refund dialogs
A **warning, not a block**: "2 payments ($150) haven't been confirmed yet. Check the money before handing over." The owner gets [Review] there and then. Staff see "Ask the owner to confirm".

### 5.4 Activity timeline
New entries:
- *Payment #3 $50 confirmed by Owner*
- *… un-confirmed (reason)*
- *… edited, needs confirming again*

The text mapping moves into a shared `activityText.js`, so the agreement tab and the Today timeline say the same thing. The existing entries' text doesn't change, and a test pins this.

### 5.5 Record and edit payment dialog (owner only)
- **Record:** a checkbox **"I've checked the money"** (default per §11.2, remembered on the device). This includes the approve dialog's first payment.
- **Edit:** when the money fields change on a confirmed payment, an inline notice says "Saving will mark this payment *To confirm*." with **"Keep confirmed: I checked the new details"** (off).
- **Staff:** nothing new in the dialog.

### 5.6 Agreements list
It reads `?attention=` and `?status=` from the URL, so the "others need attention" link and bookmarks work. Without them it behaves as today.

### 5.7 Exports
- The **payments CSV** gets `confirmed_at` and `confirmed_by` **appended at the end**, so existing column positions don't move.
- The JSON export payment objects get the same two keys.

### 5.8 Unchanged on purpose
The buyer confirmation image, the statement, the buyer page, the agreement PDF and image, the receipt PDFs, balances and Paid in full. Confirmation is internal only.

---

## 6. API and data changes (all additive)

**Migration `add_payment_confirmation`**
- Adds the columns, CHECK and indexes from §3.1, plus `activity_log (log_name, created_at)`.
- **Backfill:** `confirmed_at = created_at` for payments created **before the start of the go-live day** (Phnom Penh); `confirmed_by` stays null. It writes no activity entries, so thousands of rows don't flood the timeline.
- `down()` drops all of it.
- Before migrating the dev DB `receipt_pdf`, I back up its tables to JSON, as for earlier phases. Plain `php artisan migrate`, never `fresh`.

**Permission**
`Permission::ConfirmPayments = 'payments.confirm'`. The owner gets it automatically (`Role::Owner => Permission::cases()`). `GET /me` lists it.

**Endpoints (`/api/v1`)**

| Method and path | Who | Purpose |
|---|---|---|
| `GET /day?date=YYYY-MM-DD` | all | §4.1 in one payload. `date` defaults to the server's today and may not be in the future. The response includes `date`, `today` and `events_next_cursor`. Fields only the owner may see (`other_days_to_confirm`) are left out for staff. |
| `GET /day/events?date=&cursor=` | all | More timeline entries. |
| `POST /payments/{payment}/confirm` `{version}` | owner | Confirm. 409 if stale (§3.4). Idempotent. Returns the payment and the agreement's payment list. |
| `DELETE /payments/{payment}/confirm` `{reason?}` | owner | Un-confirm. |
| `POST /payments/confirm` `{items: [{id, version}] ≤ 100}` | owner | Confirm all. One transaction and one activity batch. Returns `{confirmed: [...], skipped: [{id, reason: changed\|already\|gone}]}`. |
| `GET /payments/to-confirm?cursor=&per_page=` | owner | Every unconfirmed payment from any day, oldest recorded first, with agreement summaries (feeds Review "all days"). |
| `GET /payments/to-confirm/summary` | owner | `{count, total_cents, oldest_recorded_at}` for the badge and the banner. Cheap: it uses the partial index. |

**Changed behaviour (in the Actions, enforced on the server)**
- `ChangePayment::update/delete/restore` and slip removal: staff on a confirmed payment → **403** with `payments.confirmed_locked`. An owner money-field edit clears the confirmation unless `keep_confirmed: true` is sent (owner only, ignored for staff).
- `RecordPayment` and `ApproveAgreement` (first payment): an optional `confirmed: true`, honoured only for the owner.
- `PaymentPayload::can` becomes per payment and per user: `{update, delete, confirm, unconfirm, remove_slip}`. `update` and `delete` keep their current meaning for unconfirmed payments.
- `PaymentResource` gets `confirmed_at`, `confirmed_by {id, name} | null`, `confirmed_before_checks: bool` and `version`. Older app tabs ignore the new keys.

**Scalability**
- The day payload is a handful of indexed range queries (payments and activity by `created_at`, receipts by `issued_on`). The agreement summaries are eager-loaded, so there are no N+1 queries.
- The follow-up list reuses the existing SQL flags.
- The timeline is paged at 100.
- The badge count is one index-only count.
- All of it holds up to years of data without changes.

---

## 7. App structure

| Piece | Where |
|---|---|
| Route | `/` → `today` (`features/today/TodayPage.vue`, lazy) and `/receipts` → `receipts`, **only when the API is on**. Browser-only routes are untouched. |
| Store | `stores/dayStore.js` (Pinia; no vue-query, per the earlier decision): `load(date)`, silent `refresh()`, `confirm(id)`, `unconfirm(id)`, `confirmMany(items)`, optimistic with rollback. `stores/toConfirmStore.js`: badge summary, refresh triggers. `paymentsStore` patches an open agreement's payment list when a confirmation happens elsewhere. |
| Components | `features/today/`: `DayHeader` (stepper, chips, picker), `DayTotals` (cards and method chips), `DayPaymentList` and `DayPaymentRow`, `DayReceiptList`, `FollowUpList`, `DayTimeline`, `EarlierToConfirmBanner`, `ConfirmReviewDialog`, `ConfirmAllDialog`, `AgreementPicker` (search active agreements, then `PaymentDialogs`). Shared: `features/payments/PaymentConfirmChip.vue`, `features/agreements/activityText.js`. |
| Top bar | `AppTopBar.vue`: the Today link first, plus `TodayBadge` (owner). |
| i18n | `today.*` and `payments.confirm.*` in **both** `en.json` and `km.json` (the locales parity test fails otherwise). |

---

## 8. Phases

Each one ships on its own and is verified before the next.

| Phase | Scope | Size |
|---|---|---|
| **8a** | **Confirmation backend:** migration and backfill, permission, confirm, un-confirm and bulk endpoints, staff lock and owner reset in `ChangePayment` and slips, per-payment `can`, resource fields, the record and approve `confirmed` flag, activity events, export columns. Pest. | M |
| **8b** | **Day backend:** `GET /day`, `/day/events`, `/payments/to-confirm` and its summary, indexes. Pest, including the Phnom Penh midnight boundaries. | M |
| **8c** | **Confirmation on existing screens:** the status chip and actions in the Payments tab, the staff lock, the owner checkbox and notice in the record and edit dialog, the balance card line, hand-over and refund warnings, `activityText.js` and the new timeline entries, the Agreements list `?attention=`/`?status=`. | M |
| **8d** | **The Today screen:** routing (`/` and `/receipts`), top bar and badge, header and navigation, totals and method chips, payments, receipts, follow up, timeline, earlier banner, Review mode, Confirm all, quick actions with the agreement picker, live refresh, offline and empty states, phone layout. | L |

8a goes first, because everything else reads its fields. 8c works without 8d (the confirmation is useful inside agreements alone).

---

## 9. Testing and verification

**Pest (API)**
- **Permission matrix:** confirm, un-confirm, bulk, to-confirm and its summary for owner 200, staff 403 and guest 401. `/day` works for both roles, and staff don't get `other_days_to_confirm`.
- **Rules:**
  - confirm is idempotent; a stale `version` gives 409
  - bulk with mixed changed, already and gone items
  - trashed agreements are refused and left out of the counts
  - closed agreements allowed
- **Edit rules:**
  - staff get 403 on update, delete, slip removal and restore of a confirmed payment; staff adding a slip is allowed
  - an owner money-field edit clears the confirmation; a note edit keeps it; `keep_confirmed` keeps it (owner only)
  - a restore keeps the state
- **The `confirmed` flag on record and approve:** honoured for the owner, ignored for staff.
- **The backfill migration:** payments before the go-live day are confirmed with `confirmed_by` null; the go-live day's are not; `down()` is reversible. The CHECK constraint is tested with raw `DB::table()->update()` writes (the NULL trap from 7c).
- **Day:**
  - recorded at 23:59:59 vs 00:00:00 Phnom Penh
  - back-dated payments land on the recorded day
  - totals by method and currency (riel)
  - deleted payments excluded
  - receipts by `issued_on`
  - follow up only for today
  - future dates rejected
  - timeline across agreements and its paging
  - batch grouping ids
- **Exports:** the new columns are appended last; the existing columns are unchanged.

**Vitest (app)**
- Router, with the API on: `/` → today, `/receipts` → receipts, sign-in falls back to Today, unknown paths go to Today. Browser-only routes are unchanged (the existing `router.test.js` passes untouched).
- `dayStore`: optimistic confirm and rollback, a 409 refresh, confirm many with skips.
- `ConfirmReviewDialog`: keys, skip and back, end summary, no-slip text.
- Status chip and staff lock per `can`. The badge is visible only with `payments.confirm`.
- `activityText`: the existing events give exactly the same text as before; the new events read correctly.
- Locales parity.

**In the browser** (the isolated pair: API on 8012 with `receipt_pdf_test`, app on 5175; never the dev DB)
- **Flow:**
  1. Staff records 3 payments, one back-dated.
  2. Owner lands on Today and sees the badge (3).
  3. Review: confirm 2, skip 1.
  4. Staff tries to edit a confirmed payment (blocked).
  5. Owner edits the amount → *To confirm* again.
  6. Confirm all ABA.
  7. Step to Yesterday and back.
  8. Earlier banner.
  9. Record payment from a late agreement in Follow up.
- **Hand-over warning** with an unconfirmed payment.
- **Layouts** at 1280, 1024, 800 and 390 px, in English and Khmer, light and dark. Focus after the Review dialog closes. Offline state.
- **Pixel comparisons (unchanged):** the browser-only receipt page; an agreement's image and PDF; the buyer confirmation image and statement before and after.

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| Staff are used to opening on Receipts | **New receipt** is the first quick action on Today, and `#/receipts` can be bookmarked. Receipt drafts are in local storage and are never lost. |
| "Recorded" totals differ from "Received this month" on Agreements (which counts by paid date) | The cards say **Recorded**. The back-dated tag shows the paid date, and a tooltip explains the difference. |
| The owner skips days, and the queue grows | The badge counts every day, and the earlier banner plus Review over all days clear it in one sitting. |
| Confirming a payment that was just edited | A precondition on the payment's `version` (409), and Confirm all skips changed rows. |
| A busy day makes a long timeline | Paged at 100, filter by type and person, bulk confirmations grouped. |
| Old app tabs open during the rollout | New fields are ignored. Staff on an old tab who try to edit a confirmed payment get the server's clear 403 message. |

---

## 11. Small open items (proposed defaults; say if you want otherwise)

1. **Wording.** Please check:
   - Confirm received · បញ្ជាក់ថាបានទទួល
   - Received ✓ · បានទទួល ✓
   - To confirm · រង់ចាំបញ្ជាក់
   - Today · ថ្ងៃនេះ
   - Recorded · បានកត់ត្រា
   - Follow up · តាមដាន
   - Before checks started · មុនពេលចាប់ផ្ដើមពិនិត្យ
2. **"I've checked the money" when the owner records a payment:** **off** the first time, then remembered on that device. Turn it on if you mostly record payments yourself, so you don't confirm twice.
3. **Badge scope:** all unconfirmed payments from any day (not just today's).
4. **Receipts are placed by the date printed on them** (`issued_on`). This only differs from the recorded date for offline receipts synced later.
5. **Confirm all limit:** 100 per tap. Larger sets are done in pages of 100.
6. **Follow up for past days:** hidden, because it describes now and not that day.
7. **Hand-over and refund with unconfirmed payments:** a warning only, never a block.

---

## 12. Progress

### 8a: done (2026-12-11)

**API files**
- New: migration `2026_12_11_150000_add_payment_confirmation`, `Actions/Payments/ConfirmPayment.php`, `Exceptions/StalePaymentException.php`, `Http/Controllers/Api/V1/PaymentConfirmationController.php`, `tests/Feature/Api/PaymentConfirmationTest.php` (39 tests).
- Changed: `Permission` (`payments.confirm`), `AgreementPayment` (`confirmed_at`, `confirmer()`, `CONFIRMED_FIELDS`, `version()`), `ChangePayment`, `RecordPayment`, `SwapAgreementModel`, `PaymentPayload::paymentCan`, `PaymentResource`, `PaymentController` (slip rules), `PaymentRequest`, `AgreementController::approve`, `ExportController`, `routes/api.php`, `lang/{en,km}/payments.php`.
- Two existing tests changed on purpose: `AuthTest` and `MeTest` pin the owner's permission list, which now ends with `payments.confirm`.

**How it differs from the plan above**
1. **`version`, not `updated_at`.** The stale check (§3.4) uses a fingerprint of the checked fields. A timestamp missed edits made within the same clock tick (the tests freeze time, which showed it). It also blocked a confirm after an unrelated note edit.
2. **Model swap.** The carried-over credit is confirmed when every payment it comes from was confirmed, attributed to whoever confirmed the latest of them. Otherwise it waits like any other payment. This wasn't in the plan; without it the owner would be asked to check money that was never transferred.
3. **Response shapes.**
   - Confirm and un-confirm return `{data, payments}`; there's no `agreement`, because balances don't move.
   - Confirm all returns `{data: {confirmed: [{id, agreement_id, confirmed_at, confirmed_by, version}], skipped: [{id, reason}]}}`. The app refreshes the day after it.
4. **Per-payment `can`** now has `update, delete, add_slip, remove_slip, confirm, unconfirm`. For an unconfirmed payment, `update` and `delete` mean what they did before.
5. **The legacy one-slip upload** (`POST /payments/{id}/slip`, which replaces all slips) counts as a removal only when the payment already has slips.
6. **Confirming saves without touching `updated_at`**, so it isn't an edit and doesn't bump the agreement either.

**Verification**
- Pest: **341 passed**, 302 before plus 39 new. Pint clean.
- The new tests cover:
  - the permission matrix (owner, staff, guest)
  - idempotent confirming
  - 409 with the editor's name in English and Khmer
  - a note or slip change not blocking a confirm
  - closed agreements allowed; Trash and deleted payments refused
  - un-confirm with a reason
  - Confirm all: mixed skips, one activity batch, validation
  - the staff lock on edit, delete, restore, slip removal and legacy slip replace (staff may still add slips)
  - the owner's money-field reset for each field, and the note edit and `keep_confirmed` exceptions
  - recording as confirmed (owner honoured, staff ignored, the approve dialog's first payment)
  - the swap carry-over, both ways
  - the buyer page leaking nothing
  - the backfill at the Phnom Penh midnight boundary
  - the CHECK constraint, written with raw SQL
  - CSV and JSON exports
- **Dev DB `receipt_pdf` migrated 2026-12-11 14:19** with a plain `migrate`:
  - 26 payments recorded before today are confirmed ("before checks started")
  - the 10 recorded today are to confirm
  - backup first: `api/storage/app/backups/receipt_pdf-before-phase8a-2026-12-11.json` (git-ignored)
- No app code changed in 8a.
  - The API stays compatible: there are new fields and stricter staff rules on confirmed payments.
  - `PaymentsPanel` already shows Edit and Delete from each payment's `can`, so staff no longer see them on confirmed payments. There's no lock icon or explanation until 8c. Staff also can't reach the add-slip option for a confirmed payment until 8c (it lives in the edit dialog), although the API allows it.
  - The owner sees no change.
  - Today only the owner account exists.

### 8b: done (2026-12-11)

**API files**
- New:
  - `Support/DayActivity.php`: day bounds, payments, SQL totals, to-confirm summary and queue page, timeline page
  - `Http/Controllers/Api/V1/DayController.php`
  - `Http/Resources/DayPaymentResource.php`: a payment plus `agreement`, `recorded_on` and `back_dated`
  - `Http/Resources/DayEventResource.php`: an activity entry plus `agreement` (with `deleted`) and `batch_uuid`
  - `tests/Feature/Api/DayTest.php` (26 tests)
- Changed: `PaymentConfirmationController` (`index` and `summary`), `routes/api.php`.
- The indexes came with the 8a migration (`agreement_payments.created_at`, the partial to-confirm index, `activity_log (log_name, created_at)`), so 8b has no migration.

**Endpoints as built**

| Endpoint | Returns |
|---|---|
| `GET /day?date=` | `{date, today, is_today, totals, payments, payments_limit, receipts, follow_up, events, events_next_cursor, other_days_to_confirm (owner only)}` |
| `GET /day/events?date=&cursor=` | `{data, meta: {next_cursor}}`. The cursor is the id of the last entry shown. |
| `GET /payments/to-confirm?per_page=&cursor=` (owner) | `{data, meta: {next_cursor}}`, oldest recorded first |
| `GET /payments/to-confirm/summary` (owner) | `{data: {count, total_cents, oldest_recorded_at}}` |

- **`totals`:**
  - `payment_count`, `recorded_cents`, `khr_amount`, `khr_cents`
  - `to_confirm_count`, `to_confirm_cents`, `confirmed_count`, `confirmed_cents`
  - `receipt_count`, `receipts_total_cents`
  - `by_method[]`, each `{method (null = none), count, total_cents, usd_count, usd_cents, khr_count, khr_amount, khr_cents, to_confirm_count, to_confirm_cents}`, ordered cash, ABA, ACLEDA, Wing, other, none
- **`follow_up`** (today only, otherwise `null`):
  - `late` and `due_soon` (AgreementResource lists, at most 50 each, by next payment date)
  - `late_count` and `due_soon_count`
  - `other_attention` (`{total, reminder_due, awaiting_reply, termination_eligible, delivery_due_soon, delivery_overdue}`; `total` counts each agreement once)
- **`receipts`** are `ReceiptResource` with `items` and `created_by`, the same shape as the history panel, so the app can re-download them.

**How it differs from the plan above**
1. **"Earlier to confirm" became `other_days_to_confirm`.** When you look at a past day, later days' unconfirmed payments count too, so nothing hides behind the day you picked. The banner text will say "from other days".
2. **Limits.** At most 500 payments are listed per day (`payments_limit`); the totals are always worked out in SQL over all of them. The follow-up lists stop at 50 each; their counts cover everything.
3. **The queue uses its own cursor.** Laravel's cursor drops the microseconds of `created_at`, so payments recorded in the same second came back on every page and paging never ended (the test caught it). The new cursor keeps the exact stored time plus the id. The existing agreement and receipt lists use whole-second timestamps, so they aren't affected.

**Verification**
- Pest: **367 passed** (341 + 26). Pint clean.
- The day tests cover:
  - today by the server's clock and midnight in Phnom Penh
  - future, malformed and ancient dates refused
  - roles
  - the recorded-day boundary to the microsecond
  - back-dated payments
  - agreement, ledger and `can` on each payment
  - deleted payments and Trash left out
  - totals by method and currency, including riel and payments with no method
  - other days to confirm
  - **the same number of queries for 3 payments as for 30**
  - receipts by printed date, with offline and deleted ones
  - follow-up order and counts, with each agreement counted once
  - the timeline across agreements, Trash entries, 100-per-page paging and Confirm all batches
  - queue order, exclusions, summary, paging through same-second ties, a bad cursor and owner-only access
- A read-only check against the dev DB: today 10 payments ($38.97, all ABA, all to confirm), and 32 timeline entries.

### 8c: done (2026-12-11)

**App files**
- New:
  - `features/agreements/activityText.js`: the activity text, moved out of `AgreementActivityList.vue` so the Today timeline (8d) can share it
  - `features/payments/PaymentConfirmChip.vue`: "Received" or "To confirm", with who and when in the tooltip
  - `features/payments/ConfirmReviewDialog.vue`: review mode, reused by Today in 8d
  - `features/payments/CheckedMoneyField.vue`: the owner's "I've checked the money" tickbox, remembered per device
  - `features/payments/AddSlipsDialog.vue`
  - tests: `tests/unit/features/paymentConfirm.test.js` (24) and `agreementsPageQuery.test.js` (4)
- Changed:
  - `api/endpoints.js`: `confirm`, `unconfirm`, `confirmMany`, `toConfirm`, `toConfirmSummary`
  - `paymentModel.js`: confirmation fields, `version`, the full `can`, `agreement` and `recordedOn`, plus `confirmedDetailsChanged()` and `paymentsToConfirm()`
  - `paymentsStore.js`: `confirm` (instant, rolled back on error, reload on 409), `unconfirm`, `confirmMany`, plus `confirmed` on record and `keepConfirmed` on update
  - `agreementsStore.approve`: `first_payment.confirmed`
  - `PaymentsPanel`, `PaymentDialogs`, `RecordPaymentDialog`, `ApproveAgreementDialog`, `AgreementBalanceCard`, `LifecycleDialogs`, `AgreementActivityList`, `AgreementDetailPage`, `AgreementsPage`
  - en and km locales

**What the owner and staff see**

| Where | Owner | Staff |
|---|---|---|
| Payments tab | Status column; "Confirm" under "To confirm"; a banner "N payments ($X) to confirm · [Review N payments]"; un-confirm (↶) on confirmed rows, with an optional reason | The status column only. On a confirmed row: a lock ("Confirmed by the owner. Ask the owner to change it.") and **Add slip** in place of Edit and Delete. Unconfirmed rows unchanged. |
| Confirm one | Instant, toast with Undo; a 409 reloads the list and says who changed it | – |
| Review mode | Oldest first, slip beside the details (or "No slip photo. Check $20.00 in the cash drawer / in ABA"), back-dated tag, ledger line. Enter confirms (focus stays on the button), S or → skips, ← goes back. The summary offers "Review the N left". | – |
| Balance card | "Received ✓ $X of $Y paid · N to confirm" while anything is unconfirmed | Same |
| Record, approve | "I've checked the money" (off the first time, then as last chosen on that device) | Nothing new |
| Edit a confirmed payment | A note at the top that it's already confirmed; when a checked field changes, "Saving will mark this payment To confirm" with "Keep confirmed: I checked the new details" | Can't open it |
| Hand-over, refund | Warning with [Review], which opens review mode on top of the dialog; the warning clears as payments get confirmed | Same warning plus "Ask the owner to confirm." Never blocks. |
| Activity | "confirmed receiving the $40.00 payment of …", "marked … as to confirm" (reason quoted), "· money checked" on recording, "· needs confirming again" on edits | Same |
| Agreements list | `?status=` and `?attention=` open it filtered (bad values ignored); the query is dropped once the filters change on the page | Same |

**How it differs from the plan above**
1. **Staff add slips through their own small dialog.** The edit dialog is closed to them on a confirmed payment, so "Add slip" opens one that only adds photos.
2. **The Confirm button sits under the chip** in the desktop table. Side by side, the Status column pushed Delete out of view at 1280 px.
3. **An up-front note when editing a confirmed payment.** The "will need confirming again" box appears by the slips, out of view while typing the amount. The note at the top says it before anything changes, without the form moving.
4. **The balance card loads the payment list itself** when the page opens on another tab, after the Payments tab has had its chance, so it's never fetched twice.

**Verification**
- Vitest: **373 passed** (345 + 28). The pinned test checks that every existing activity entry reads exactly as before (31 events), plus the en/km parity test. Build OK.
- Pest is unchanged at 367 (no API change in 8c).
- Browser, on the isolated pair (API 8012 on the test DB, app 5175), with an owner and a staff browser. **41 checks passed** with no page errors or Vue warnings:
  - confirm, Undo toast, tooltip
  - review mode with Enter, its summary, banner and balance line
  - un-confirm with a reason
  - the edit reset and the up-front note
  - the remembered tick
  - the activity text
  - the staff lock, Add slip (server keeps it confirmed) and the 403 on a staff edit through the API
  - the hand-over warning for both roles, with review on top of the dialog
  - the phone cards
  - `?status=paid`
  - the desktop table fitting at 1280 px
- Screenshots in the scratchpad `shots-8c/`.
- Cleanup: the test servers are stopped, and the two slip folders the test API wrote into the shared storage are deleted.

### 8d: done (2026-12-11)

**App files**
- New:
  - `features/today/`:
    - `TodayPage.vue`: the page
    - `DayHeader.vue`: ‹ day ›, Today, Yesterday, date picker, "Updated …" with refresh
    - `DayTotals.vue`: four cards plus method chips
    - `DayPaymentList.vue`: filters, Confirm all, rows with a ⋯ menu
    - `DayReceiptList.vue`: PDF and Copy image, drawn off-screen like the receipt page
    - `FollowUpList.vue`
    - `DayTimeline.vue`: what and who filters, Show more
    - `AgreementPicker.vue`
    - `dayModel.js`: API mapping, timeline building with Confirm-all batches, filters, `chunk`
  - `stores/dayStore.js`: loads the day; refreshes keep it on screen and the older timeline pages; a newer answer wins. `connect()` follows payment actions anywhere: a confirm shows at once and rolls back if refused, a delete hides the row, and other changes refresh quietly.
  - `stores/toConfirmStore.js`: the badge count. It refreshes every 2 min while visible, on focus and after payment changes. Owner only.
  - tests: `tests/unit/features/today.test.js` (21)
- Changed:
  - `router/index.js`: with the API on, `/` is Today (lazy) and `/receipts` the receipt page, and a refused permission lands on Today. Browser-only routes are untouched.
  - `AppTopBar.vue`: Today comes first, with the owner's amber badge (99+ cap, spoken as "Today, N payments to confirm").
  - `api/endpoints.js`: `dayApi`
  - `agreementsStore.search()`: for the picker; it leaves the Agreements list alone
  - `lib/time.js`: `formatDayLabel`, `formatClock`, `formatDayAndClock`
  - `PaymentConfirmChip` and `ConfirmReviewDialog`: use `formatDayAndClock` (English output unchanged)
  - en and km locales (`nav.today`, `nav.todayBadge`, `today.*`)
  - `tests/unit/routerAuth.test.js` and `LoginPage.test.js`: updated on purpose, since `/` and the after-sign-in screen are now Today (decision 8). Two new router tests.

**The screen**

| Part | Owner | Staff |
|---|---|---|
| Top bar | **Today** first, with the to-confirm count from every day | Today first, no badge |
| Header | ‹ Friday, 11 December 2026 › · Today · Yesterday · 📅 (no future days) · "Updated N min ago ⟳". `?date=` holds a past day; a future or broken date falls back to today. Following today crosses midnight on its own. | Same |
| Quick actions | New receipt · Record payment (picker: active agreements, search by number, name, phone or model) · New agreement | Same |
| Totals | Recorded · To confirm (with **Review**) · Receipts · Follow up (today only). Method chips with amounts and to-confirm counts, which filter the list. | "The owner checks these." in place of Review |
| Payments | Newest first: time, amount (riel too), method, slips, agreement link, ledger line, back-dated tag, status. Confirm on the row. ⋯ menu: Open agreement, Share confirmation, Edit, Un-confirm, Delete. Filters All / To confirm / Received. **Confirm all** (following the method chip) asks first and lists what it will confirm, then sends 100 per request and reports changed, already-confirmed or deleted payments. | No Confirm. On a confirmed row: a lock, and Add slip in the menu instead of Edit and Delete. |
| Other days | A banner "N payments from other days ($X) are still to confirm, the oldest from …" with Review them (all days, oldest first) | – |
| Receipts | By printed date, with PDF and Copy image | Same |
| Follow up | Late, then due soon, each with + Payment; other attention counts link to `/agreements?attention=…` | Same |
| Activity | All activity and receipts; a Confirm all shows as one line ("Owner confirmed 2 payments · $70.00"). Filters for what and who, Show more. | Same |
| Phone (< 768 px) | Section tabs (`?tab=`), a sticky "Review N to confirm" bar, and the row status and buttons under the details | Tabs |
| Offline | "You're offline. Receipts still work…", with the last day kept and actions that need the server turned off. New receipt becomes the main button. It refreshes when the connection is back. | Same |

**How it differs from the plan above**
1. **Review from the card or the sticky bar covers the whole day.** That matches the card's count. Confirm all follows the list's method chip.
2. **The Confirm all dialog lists the payments** (time, agreement, buyer, method, amount; the first 6, then "+ N more"), so the owner sees what is being confirmed.
3. **On phones, a row's status and buttons go on their own line** under the details. Side by side, they cut the agreement line to "AGR-0001 · Sokha · iPh…".
4. **Khmer day names are written out** (`formatDayLabel`), and times use a 24-hour clock in both languages. Edge and Chrome on Windows have no Khmer date data and printed "Friday, December 11, 2026" and "04:32 PM" in the Khmer screen. The confirm chip tooltip and the review dialog use the same helper; English reads exactly as before.

**Verification**
- Vitest: **396 passed** (373 + 23), en/km parity included. Build OK.
- Pest is unchanged at 367 (no API change in 8d).
- Browser, on the isolated pair (API 8012 on the test DB, app 5175), with an owner and a staff browser and four seeded agreements (one late, payments moved to yesterday and 3 days ago). **74 checks passed** with no page errors or Vue warnings:
  - landing on Today
  - badge 5 → 4 → 2 → gone → 1
  - totals, method chips, rows, receipt, follow-up, the other-days banner, timeline
  - confirming one row
  - Confirm all ABA: one server batch, one timeline line
  - un-confirm with a reason
  - Review with the agreement link, and Review them across days, oldest first
  - Yesterday and back, a `?date=` deep link, a future date
  - + Payment from Follow up
  - the picker
  - Edit and Open agreement from the menu
  - `#/receipts`
  - staff: no badge, Confirm or banner; the lock and Add slip; kept out of Team, landing on Today
  - offline and back
  - no sideways scroll at 1280, 1024, 800 and 390 px in English and Khmer
  - phone tabs and sticky bar
- Browser-only build (app 5176, no API): `#/`, `#/receipts` and `#/today` all show the receipt page with no top bar and no API calls.
- Screenshots in the scratchpad `shots-8d/`.
- Cleanup: the test servers are stopped. No slips were uploaded in this run.
