# Plan: Phase 7 — List alignment, payment schedule, next payment date, model & price auto-fill

> Status: **7a–7d all done** (2026-12-11, see §12). Follows Phases 0–6 in `plan-agreements-payments.md`.
> Decisions from the 2026-12-11 questions are in §1. Small open items, each with a proposed default, are in §11.

---

## 0. Summary

1. **Fix the list's column alignment.** Every row will share one column layout and the list gets a header row. The whole row highlights on hover, including the "+ Payment" area.
2. **Payment schedule on each agreement**, for example every 1 day, every 7 days, every 2 weeks or every 1 month. **Team only:** it is never printed and the buyer never sees it. It can still be changed after approval.
3. **Next payment date**, worked out by the server: the last payment date (or the approval date if there is no payment yet) plus the schedule. It feeds:
   - two new list columns, **Schedule** and **Next payment**
   - two dashboard chips, **Payment late** and **Due within 2 days**, which filter the list
   - a **Next payment** sort, most late first
   - a **Set** button in the list, for agreements that have no schedule yet
4. **Model and price auto-fill** in the agreement form. Focusing Model lists recently used models with their last price, and typing filters them. Picking one fills the model and the price. The clause 5 swap dialog gets the same field.

Nothing changes in the agreement text, PDF, image, buyer page or confirmation image. Existing agreements have no schedule, so their counts, badges and sorting stay exactly as they are until you set one.

---

## 1. Decisions (2026-12-11)

| # | Question | Decision |
|---|---|---|
| 1 | Who sees the schedule and next date? | **Team only.** Shown in the list, detail page and dashboard. Not printed and not on the buyer page or confirmation image, so clause 1 ("pay what you can, no end date") and the wording versions stay as they are. Editable after approval. |
| 2 | How the next date is worked out | **From the last payment.** Next = latest of (last payment date, approval date) + the schedule. Paying early or late moves the next date. |
| 3 | Expected amount per payment? | **No, dates only.** Any payment counts. "Late" means no payment by the next date. |
| 4 | Extras | **Yes:** Payment late / Due within 2 days chips plus a "Next payment" sort, and a **Set** button in the list. **No:** promised-date override and a copy-reminder message (can be added later). |

---

## 2. What's there today, and how it shapes the plan

- **Why the columns drift.** In `AgreementListRow.vue` each `<li>` is its own CSS grid: `sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto_auto]`. An `auto` column takes the width of *that row's* text, so "Last paid yesterday" (AGR-0006) or a longer amount widens the amount column in that row only. The two `fr` columns to its left shrink and shift. Rows don't share column widths, so they can't line up.
- **Hover stops short.** The hover background sits on the `RouterLink`, but "+ Payment" is a sibling outside it (AGR-0009 in the screenshot).
- **A row's link can't hold buttons.** The row is one big `<a>`, and a "Set" button can't go inside a link. The row has to be restructured anyway (§4.2).
- **Patterns to reuse:**
  - **Clause rules.** `AgreementLifecycle` already computes clause 4 and delivery flags twice: in PHP for one agreement, and in SQL for filters and counts, with a test keeping the two in agreement. The schedule flags follow the same pattern.
  - **Suggestions.** `BuyerNameInput.vue` already suggests past buyers from the API, with arrow keys, Enter and Esc. Model auto-fill will share that logic.
  - **Editing.** `UpdateAgreement` only changes the fields that are sent. App tabs left open from before this update will send no schedule, and that won't clear one.
  - **Duplicating.** "Duplicate" already exists on the detail page and copies everything. It will copy the schedule too.
- **Width.** The list sits in `max-w-5xl` (1024 px), which is too narrow for two more columns. The list page goes to `max-w-6xl` (1152 px); other pages stay as they are.

---

## 3. Payment schedule: rules

### 3.1 Fields (on `agreements`)

| Field | Type | Rules |
|---|---|---|
| `payment_every` | smallint, null | 1–365 for days, 1–52 for weeks, 1–12 for months |
| `payment_unit` | `day` \| `week` \| `month`, null | Both fields set, or both empty (no schedule). A DB check enforces it. |

- **Editable** in Draft and Active. In Paid and closed agreements it is kept but not editable, because it no longer matters there.
- **Not required to approve.** It isn't in `REQUIRED_FIELDS` and doesn't count in the completeness meter.
- **Logged** like other corrections: "Dara changed the payment schedule: every 7 days → every 1 month".
- **Carried over** by Duplicate and by the clause 5 swap. The new agreement keeps the same schedule.
- **Shop default (gap fix):** a "Default payment schedule" setting next to the default delivery days. New agreements start with it. It starts empty, so nothing changes until you set it.

### 3.2 Next payment date (worked out by the server, never stored)

Only for **Active** agreements that have a schedule:

```
base = latest(last payment date, approval date)
next = base + payment_every × unit
       day   → + n days
       week  → + 7n days
       month → + n calendar months; if the day doesn't exist, it becomes the last day of the month
               (31 Jan + 1 month = 28 Feb, the same rule clause 4 uses)
days = next − today      (negative = late)
```

- Recording, editing or deleting a payment moves it automatically, because it is always recomputed.
- Draft: there is no date yet; it shows "Starts at approval". Paid and closed: no date.
- Shop timezone is Asia/Phnom_Penh, as for clause 4.

### 3.3 New attention flags

| Flag | When | Dashboard chip | Row badge |
|---|---|---|---|
| `payment_late` | `next < today` | "Payment late · 4" (rose) | "3 days late" |
| `payment_due_soon` | `today ≤ next ≤ today + 2` | "Due within 2 days · 3" (orange) | "Due today" / "Due tomorrow" / "Due in 2 days" |

- Added to `AgreementLifecycle::FLAGS` in both PHP and SQL, and covered by the existing consistency test. The list filter, the "Needs attention" total and the summary endpoint pick them up through the existing code.
- **Badge priority** (a row shows one badge, the most urgent): termination eligible › delivery overdue › clause 4 reminder due › awaiting reply › **payment late** › delivery due soon › **payment due soon**. Clause 4 is binding and outranks the schedule, which is only a reminder.
- Three months without payment makes an agreement both "reminder due" (clause 4) and "late". The badge shows the clause 4 flag; the Next payment column still shows "92 days late".

### 3.4 Next payment sort

`sort=next_payment` orders active agreements with a schedule by next date, most late first. Active agreements without a schedule come next, then all others. It uses the same offset pagination as the existing "Remaining" and "Inactive" sorts. The default sort stays "Recent".

---

## 4. Agreements list redesign

### 4.1 Columns

**Desktop, 1024 px and wider:**

```
 AGREEMENT                     MODEL & PROGRESS            SCHEDULE      NEXT PAYMENT    REMAINING
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
 AGR-0014  Active              Insta360 X3                 Every 7 days  Thu 18 Dec      $205.00    [+ Payment]
 Tin fy · 0975470853           ▰▱▱▱▱▱▱▱▱▱                                in 7 days       Last paid today
                               $5.00 of $210.00 · $205.00 left
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
 AGR-0006  Active  [3 days late]  Insta360 X3              Every month   Mon 8 Dec       $146.59    [+ Payment]
 Chantha · 017925546           ▰▰▰▱▱▱▱▱▱▱                                ⚠ 3 days late   Last paid 8 Nov
                               $63.41 of $210.00 · $146.59 left
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
 AGR-0013  Active              Insta360 X3                 [ Set ]       —               $205.00    [+ Payment]
 Golden · 0965980621           ▰▱▱▱▱▱▱▱▱▱                                                Last paid today
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
 AGR-0025  Draft               Insta360 X3                 Every 7 days  Starts at       $210.00
 Sokha · 098588823                                                       approval        Updated 2h ago
```

- **Track sizes are fixed and shared by the header and every row:** `minmax(0,1.3fr) minmax(0,1fr) 7.5rem 9rem 8.5rem 8rem`. No column is `auto`, so a row's text can never move another row's columns. The template is one constant in the code, used by both the header and the rows.
- Amounts are right-aligned with tabular figures, and dates use a fixed format (`Thu 18 Dec`), so columns stay straight.
- **Late:** "3 days late" in rose with a ⚠ icon, so colour isn't the only signal. **Due soon** ("Today", "Tomorrow", "in 2 days") is orange; anything later is muted.
- The schedule reads "Every day", "Every 7 days", "Every 2 weeks", "Every month", "Every 3 months". Weeks are written as days when that reads better (1 week shows "Every 7 days", matching how you described it).
- **Set** (only on Active rows without a schedule) opens the Set schedule dialog (§5.3). On other rows without a schedule the cell shows "—".
- The chevron goes; the header row plus whole-row hover make it clear the row opens.

**Tablet, 768–1023 px.** Schedule moves under the next date, and "+ Payment" shows as a "+" icon with its label kept for screen readers:

```
 AGREEMENT              MODEL & PROGRESS        NEXT PAYMENT        REMAINING
 AGR-0014  Active       Insta360 X3             Thu 18 Dec          $205.00      [+]
 Tin fy · 0975470853    ▰▱▱▱▱▱▱▱                in 7 days           Last paid today
                        $5.00 of $210.00        Every 7 days
```

**Phones, below 768 px.** The card layout stays, with one new line. Small tablets from 640–767 px use it too; today they get a cramped 4-column grid.

```
 AGR-0006  Active  [3 days late]           $146.59
 Chantha · 017925546                       Last paid 8 Nov
 Insta360 X3
 ▰▰▰▱▱▱▱▱▱▱  $63.41 of $210.00 · $146.59 left
 ⏱ Next: Mon 8 Dec · 3 days late · Every month        [+]
```

### 4.2 Row structure (fixes hover and allows buttons)

- `<li>` becomes the grid and the hover target, so the whole row lights up, "+ Payment" area included.
- The agreement number is the link, stretched over the whole row with a pseudo-element, so a click anywhere still opens it. "Set" and "+ Payment" sit above that stretched link and stay separate buttons; nesting them inside the link would be invalid.
- Each cell has a screen-reader label ("Next payment: Thursday 18 December, in 7 days"). The visual header is hidden from screen readers, so they don't read it twice.

### 4.3 Dashboard, filter and sort

- Two new chips next to the existing ones: **Payment late · n** (rose) and **Due within 2 days · n** (orange). Clicking one filters the list, and clicking again clears the filter, as the other chips do today.
- The sort menu gains **Next payment** ("most late first").
- The "who to check today" flow: tap **Payment late** → the list is sorted by next payment → each row shows the buyer's phone and how many days late → "+ Payment" or open the agreement.

---

## 5. Forms and dialogs

### 5.1 Agreement editor: new "Team only" section

The editor's last section (it holds the internal note today) becomes "Team only · not printed":

```
 TEAM ONLY · NOT PRINTED
 Payment schedule
 ( None ) ( Every day ) ( Every 7 days ) ( Every 2 weeks ) ( Every month ) ( Custom… )
   Custom → Every [ 10 ] [ days ▾ ]          (days / weeks / months)
   First check 7 days after approval, then 7 days after each payment.

 Internal note
 [                                                         ]
```

- Chips work like the delivery-day presets. "Custom…" opens a number field and a unit picker.
- The hint explains the rule in plain words and changes with the choice.
- Focusing a schedule field highlights nothing in the live preview, because it isn't printed.

### 5.2 Approve dialog

A read-only line under the terms summary: "Payment schedule: every 7 days · first check Thu 18 Dec", worked out from the approval date chosen in the dialog. If there is no schedule: "No payment schedule (you can set one later)".

### 5.3 Set / Change schedule dialog (new, shared)

Opened from **Set** in the list and **Change** on the detail page:

```
 Payment schedule · AGR-0013
 ( None ) ( Every day ) ( Every 7 days ) ( Every 2 weeks ) ( Every month ) ( Custom… )

 Next payment: Thu 18 Dec — 7 days after the last payment (11 Dec)
                                                   [ Cancel ]  [ Save schedule ]
```

- Shows a live preview of the next date, computed in the app with the server's rule. The server's figure replaces it after saving.
- Saves via the existing `PUT /agreements/{id}`, which sends a version number. If someone else edited the agreement first, the dialog shows the existing "changed by someone else" message rather than overwriting.
- The toast reads "Schedule saved"; the row and dashboard counts refresh.

### 5.4 Detail page

The Details card gains:
- **Payment schedule:** "Every 7 days", with a "Change" button on Draft and Active agreements
- **Next payment:** "Thu 18 Dec · in 7 days", rose when late

### 5.5 Model and price auto-fill

```
 Model
 [ Insta|                                          ]
 ┌──────────────────────────────────────────────────┐
 │ Insta360 X3            $210.00                    │  ← highlighted, Enter picks
 │ last AGR-0022 · 9 Dec · used 14×                  │
 │ Insta360 X4            $289.00                    │
 │ last AGR-0019 · 2 Dec · used 3×                   │
 └──────────────────────────────────────────────────┘
 Total price
 [ $210.00 ]   Filled from AGR-0022 · Undo
```

- **Focusing an empty Model field** shows the 6 most recently used models. Most of your agreements are the same model, so it usually takes one tap. Typing filters the list (case-insensitive, matches anywhere).
- **Picking one** fills the model and the price (the title follows if it's still linked to the model). If a different price was already typed, the note offers **Undo**, which puts back the old price. The note disappears once you edit the price.
- **Price source:** the most recent agreement with that model that isn't a draft (drafts may have unfinished prices), and the latest draft only if no other exists. "last AGR-0022 · 9 Dec" shows where the price came from, so an old price is easy to spot.
- Delivery days and the schedule are left alone: they come from the shop defaults, and you can change them as usual.
- Keyboard: arrows move, Enter picks, Esc closes. Free typing still works, and a new model is just typed. On phones the rows are tall enough to tap (44 px).
- No suggestions once the field is locked (after approval).
- **Swap dialog (clause 5):** the new-model field gets the same suggestions, and picking one fills the new price.
- `BuyerNameInput` and the new `ModelInput` will share one suggestions composable (search delay, out-of-order replies, keyboard), so they behave the same.

---

## 6. API and data changes (all additive)

| Area | Change |
|---|---|
| Migration | `agreements.payment_every` and `agreements.payment_unit`, both nullable, with check constraints. `shop_settings.default_payment_every` and `default_payment_unit`, both nullable. |
| Requests | Store, Update and Shop update accept `payment_every` and `payment_unit` (both or neither; ranges per unit). |
| `AgreementStatus::editableFields` | Draft and Active add both fields. |
| `AgreementResource` | Adds `payment_every`, `payment_unit`, `next_payment_on` and `next_payment_days`, plus the two new flags in `attention`. |
| Lifecycle | `payment_late` and `payment_due_soon` in PHP (`for`) and SQL (`condition`), with a shared `nextPaymentSql()`. |
| `GET /agreements` | `attention=payment_late\|payment_due_soon` and `sort=next_payment`. |
| `GET /agreements/summary` | Counts for the two new flags (automatic through `FLAGS`). |
| **New** `GET /agreements/models?search=&limit=` | Unique models (case-insensitive, trimmed), each with its latest price, the agreement it came from, its date and how many times it's been used. Uses the existing trigram index on `model`. |
| Duplicate, swap | Copy the schedule. |
| Activity | `CONTENT_FIELDS` gains the schedule. The activity list reads it as "every 7 days". |
| Export | JSON and agreements CSV gain `payment_every` and `payment_unit`; the CSV also gains `next_payment_on`. |
| Buyer page (`PublicAgreementController`) | **Must not** expose the schedule. A test checks it. |

---

## 7. Non-breaking guarantees

- **Existing agreements** have no schedule, so they get no new flags. The "Needs attention" count, the chips, the badges and the default sort stay the same until you set a schedule.
- **Printed output is unchanged:** the agreement text, wording versions, PDF and image, the blank template, the buyer page, and the confirmation and statement images. Checked by comparing an agreement's image and PDF pixel by pixel before and after.
- **App tabs left open from before the update** don't send schedule fields, and `UpdateAgreement` only changes fields that are sent, so they can't clear a schedule. A test covers this.
- **Browser-only mode** (no API) has no agreements, so receipts are untouched. Checked with the usual pixel comparison.
- Existing `attention` and `sort` values work as before.

---

## 8. Phases

Each phase ships on its own and is verified before the next one starts.

| Phase | Scope | Size |
|---|---|---|
| **7a** | **List alignment:** shared column template, header row, row restructure (whole-row hover, stretched link), `max-w-6xl`, phone cards below 768 px. No new data. | S |
| **7b** | **Model and price auto-fill:** `/agreements/models`, the shared suggestions composable, `ModelInput` in the editor and the swap dialog. | M |
| **7c** | **Schedule backend:** migration, validation, editable fields, next-date rule in PHP and SQL, flags, sort, duplicate and swap, activity, export, shop default. | M |
| **7d** | **Schedule UI:** editor section, approve-dialog line, Set/Change dialog, detail card, Schedule and Next payment columns, dashboard chips, sort option, settings field, English and Khmer text. | M |

7a comes first: it fixes what you see today and builds the column frame that 7d fills in. 7b doesn't depend on the schedule, so it can come before or after 7c.

---

## 9. Testing and verification

**Pest (API)**
- Next date for day, week and month schedules: end of month (31 Jan → 28 Feb), leap year (29 Feb 2028), base = approval vs. last payment, after a payment is deleted.
- Flag boundaries (late, due today, today + 2, today + 3), checked in PHP and SQL by the consistency test.
- Validation: both or neither, ranges per unit. The schedule is editable on Active, refused on Paid and closed.
- A PUT without schedule keys keeps the schedule. Duplicate and swap carry it over. The activity log records the change.
- `sort=next_payment` order. The summary counts. Export columns. The buyer page payload has no schedule.
- `/agreements/models`: no duplicates across different capitalization; the price comes from the latest non-draft; search; limit; deleted agreements are ignored.

**Vitest (app)**
- List row cells for each status. Header and rows use the same template string.
- Editor chips and custom entry; the hint text; the form-to-API mapping.
- Set schedule dialog preview and save; it handles a conflicting edit.
- `ModelInput`: shows recent models on focus, filters, keyboard, picking fills model and price, Undo.

**In the browser** (the isolated test API on 8012 and the app on 5175; never the dev database)
- **Alignment:** every column's left edge has the same x position in every row, measured at 1280, 1024, 800 and 390 px, in English and Khmer, light and dark.
- **Flow:** set a schedule from the list → record a payment → the next date moves → backdate a payment → "Payment late" chip → filter and sort.
- **Auto-fill:** create an agreement, pick a recent model, price filled, Undo.
- **Pixel comparison:** agreement image and PDF before and after (unchanged); browser-only receipt page (unchanged).

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| Khmer labels are longer than English in fixed-width columns | Cells wrap to 2 lines instead of truncating; checked in Khmer at every width. |
| PHP and SQL month maths disagree | One rule, a consistency test, and fixed end-of-month cases. |
| "Due within 2 days" is noisy with many daily schedules | The window is one constant (2 days, as for delivery) and easy to change. |
| A price from an old agreement is out of date | The suggestion shows its source and date; Undo; the price stays editable. |

---

## 11. Small open items (proposed defaults; say if you want otherwise)

1. **Khmer labels.** Please check:
   - Payment schedule · កាលវិភាគបង់ប្រាក់
   - Next payment · ការបង់បន្ទាប់
   - Every 7 days · រៀងរាល់ ៧ ថ្ងៃម្ដង
   - Every month · រៀងរាល់ខែ
   - 3 days late · យឺត ៣ ថ្ងៃ
   - Due today · ត្រូវបង់ថ្ងៃនេះ
   - Payment late · បង់យឺត
   - Set · កំណត់
2. **Due-soon window:** 2 days.
3. **Shop default schedule:** empty (new agreements start with no schedule until you set a default).
4. **Chips in the editor:** None, Every day, Every 7 days, Every 2 weeks, Every month, Custom.

---

## 12. Progress

### 7a: done (2026-12-11)

**List alignment**
- One column layout (`src/features/agreements/listColumns.js`), shared by the new header row (`AgreementListHeader.vue`) and every row. Tracks: `minmax(0,1.3fr) minmax(0,1fr) 8.5rem 8rem`, with no `auto` column. A row with "+ Payment" always gets the action column, even if a list forgets to ask for it.
- `AgreementListRow`:
  - The `<li>` is the grid and the hover target.
  - The agreement number is the only link, stretched over the row (`after:inset-0`); "+ Payment" sits above it (`z-[2]`).
  - Keyboard focus outlines the row and tints it.
  - The chevron is gone.
  - The amount has a screen-reader label: "Remaining" on active agreements, "Total price" otherwise.
- Phones and small tablets (below 768 px) use the card layout; the 640–767 px range used to get the cramped grid. On cards, "+ Payment" sits under the amount.
- The agreements page is `max-w-6xl`. Skeleton rows use the same grid.
- New strings: `agreements.list.columns.{agreement, model, amount}` in English and Khmer.

**Gap fixed: "+ Payment" on the customer page did nothing.** The page showed the button but never mounted the payment dialogs. It now opens the same dialogs as the list. The customer's totals reload afterwards, and the page has the column header too.

**Verified**
- Vitest 317/317, five of them new in `tests/unit/features/agreementList.test.js`:
  - the header and rows share one grid, and no column is `auto`
  - the stretched link, with the button outside it
  - the screen-reader amount label
  - the customer page's "+ Payment" opens the form
- Build passes.
- End-to-end on the isolated API (test database), 16/16:
  - On 8+ seeded rows ("last paid today / yesterday / last month", $998,765.43, a long buyer name, drafts, paid in full), every column's left and right edge matches the header on every row, at 1280, 1024 and 800 px, and in Khmer.
  - Phone cards at 390 px.
  - Hovering the "+ Payment" area lights the whole row.
  - Clicking the model text opens the agreement; "+ Payment" opens the form without navigating.
  - Tab to a row shows focus.
  - On the customer page, "+ Payment" records a payment and the owed total drops by the amount paid.


### 7b: done (2026-12-11)

**API: `GET /api/v1/agreements/models`** (`AgreementController::models`, route placed before `agreements/{agreement}`)
- One row per model, ignoring case and extra spaces. It's named the way it's written most often.
- Price, agreement number and date come from the model's latest agreement that isn't a draft. A draft's price is used only when the model has nothing else; drafts with no price are skipped.
- Each row has `uses` (how many agreements, Trash excluded) and `used_on` (approval date, else creation date).
- `search` matches anywhere in the name, with names that start with it first. `%` and `_` are plain characters.
- `except` leaves out the agreement being edited. `limit` is 1–20; the default is 6, or 8 with a search.
- Additive: no new columns, and existing endpoints are unchanged.

**App**
- `useSuggestions` (new composable): debounced search, out-of-order answers dropped, arrow/Enter/Esc. The buyer-name field now uses it; its behaviour is unchanged and the Phase 6 test still passes.
- `ModelInput.vue` (new), used for the editor's Model field and the swap dialog's New model field:
  - Focusing the empty field lists "Recent models"; typing filters from the first letter.
  - Rows show the model and price, then "AGR-xxxx · date · used N times". On phones that line wraps between its parts.
  - Picking fills the model and the price. A note under the field says "Price $X from AGR-xxxx (date)". It offers "Undo, back to $Y" only when it replaced a different price, and goes away once the price or model is edited.
  - The price isn't touched when it's locked (`fillPrice`). Nothing is fetched while the field is locked.
- A new agreement starts with the cursor in Model and the list open, but only with a mouse. On touch screens nothing pops up until you tap.
- `Dialog.vue`: Esc on an open suggestions list closes only the list; the next Esc closes the dialog. This also applies to the buyer-name field.
- New strings in English and Khmer: `agreements.form.{modelSuggestions, recentModels, modelUses, priceFilled, undoPrice}`.

**Gaps fixed**
- The swap dialog's Note box showed the raw key `lifecycle.fields.notePlaceholder.swap`. It now has real placeholder text in both languages.
- New `tests/unit/locales.test.js`: English and Khmer must have the same keys with no empty strings, and every lifecycle step with a Note box must have a placeholder.

**Verified**
- Pest 289/289, six of them new in `AgreementModelsTest`: grouping and spelling, draft rules, Trash and `except`, search order and wildcard escaping, limits and validation, sign-in required. Pint clean.
- Vitest 327/327, ten of them new: eight in `modelAutofill.test.js` and two in `locales.test.js`. Build passes.
- End-to-end on the isolated API (test database), 24/24:
  - recent list and counts; pick fills model, price, title and preview
  - typing a price clears the note; search, arrow + Enter
  - `except` sent for the draft; Undo
  - swap dialog: list, Esc order, price fill with Undo back to the old price, real placeholder
  - phone at 390 px with touch, dark: no pop-up on open, tap opens the list, nothing cut off
  - no page errors

### 7c: done (2026-12-11)

**Data** (`2026_12_11_090000_add_payment_schedule`, additive)
- New nullable columns: `agreements.payment_every` (smallint) and `payment_unit` (`day` / `week` / `month`); `shop_settings.default_payment_every` and `default_payment_unit`.
- A database check allows both empty, or a unit with a count in range: days 1–365, weeks 1–52, months 1–12.
- The check is written so it can never come out NULL. A CHECK that evaluates to NULL passes, and the first version let "7, no unit" through. A test now writes half-set and out-of-range values straight to the database and expects them refused.
- **Dev database:** migrated (batch 3). It was first migrated with the faulty check, then rolled back and re-migrated with the fix. All 23 agreements had no schedule throughout.

**Rules** (`App\Support\PaymentSchedule`, used by `AgreementLifecycle`)
- Next payment = latest of (approval, last payment that isn't deleted) + the interval, worked out only for **Active** agreements with a schedule.
  - Month steps land on the last day of a shorter month: 31 Jan → 28 Feb, 29 Feb in 2028.
  - Never stored.
- New flags in `FLAGS`, in both PHP (`for`) and SQL (`condition`), from a shared `nextPaymentSql()`:
  - `payment_late`: the next date is before today.
  - `payment_due_soon`: today ≤ next date ≤ today + 2.
- `any`, the attention filter and the summary counts pick both up through `FLAGS`. Agreements without a schedule never get them, so today's counts are unchanged; a check against the dev data shows 0 everywhere.
- The response gains `payment_every`, `payment_unit`, `next_payment_on` and `next_payment_days`.

**API**
- Store, Update and the shop update accept the pair through `PaymentSchedule::rules()`:
  - sending one without the other → 422;
  - `null, null` clears the schedule;
  - leaving both out keeps it, so tabs opened before this update can't clear it.
- Editable fields: Draft and Active gain the pair; Paid and closed keep it locked. Sending the same values back is still fine.
- `sort=next_payment` orders, in turn:
  1. active agreements with a schedule, by next date, most late first;
  2. active agreements without a schedule, longest inactive first;
  3. everything else.
  It uses numbered pages, like the other computed sorts.
- New drafts get the shop default when no schedule is sent. Duplicate and swap copy the schedule, "none" included. After a swap the new agreement counts from its approval, which is the swap date.
- Activity: a change is logged once as `changes.payment_schedule: {old, new}`, each `{every, unit}` or null. Corrections on Active agreements are logged as "corrected".
- Export: JSON adds the pair to each agreement and the shop defaults. The agreements CSV appends `payment_every`, `payment_unit` and `next_payment_on` at the **end**, so existing columns keep their positions.
- The buyer page is unchanged. A test checks it carries no schedule, next date or flags.

**Left for 7d (the app)**
- The activity list needs a label and formatting for `payment_schedule`; until then it would show the raw key. No entries can exist before 7d, because the app has no way to set a schedule yet.
- The editor sends no schedule yet (`toApiContent`), so a schedule set through the API is kept.

**Verified**
- Pest 302/302: 13 new in `PaymentScheduleTest`, plus two exact-output tests updated for the added fields (Active's `editable_fields`, the shop JSON). The new tests cover:
  - day, week and month dates, base date, deleted payments, end of month and leap year;
  - flag boundaries, plus a day-by-day PHP-vs-SQL check;
  - filter, summary and sort with pagination;
  - validation, locking, the old-tab case, the activity log, shop default, duplicate and swap;
  - export, the buyer page, and the database check.
- Pint passes. Migration rollback and re-run checked on the test database.
- Vitest 327/327, unchanged. In the browser against the new API: the 7b auto-fill check (24/24) and the 7a list check (16/16) pass again.

### 7d: done (2026-12-11)

**Where the schedule shows** (team only: never in the document, PDF, image or buyer page)
- Editor: a dashed "Team only · not printed" section at the end of the form holds the schedule picker and the internal note.
  - The picker (`PaymentScheduleField.vue`) offers None, Every day, Every 7 days, Every 2 weeks, Every month and Custom… (a count plus days, weeks or months). It never sends half a schedule.
  - Its hint explains the rule. On an active agreement it previews the next date and how it stands ("Next payment: 12-12-2026 · Due tomorrow"), and says whether it counts from approval or from the last payment.
  - Once paid or closed it shows as plain text.
  - New agreements start with the shop default.
- List (`AgreementListRow`, `listColumns.js`):
  - From 1280 px: its own Schedule column, then Next payment (date, plus "3 days late" in rose or "Due tomorrow" in orange).
  - 768–1279 px: the schedule sits under the date, and "+ Payment" is an icon with a tooltip.
  - Phones: one line under the card ("Next payment 12-12-2026 · Due tomorrow · Every 7 days").
  - Drafts with a schedule say "Starts at approval".
  - Active agreements without one get a "Set" button, above the row link.
- New badges "Payment 3 days late" and "Payment due tomorrow". Clause 4 flags (reminder due, awaiting reply) outrank them.
- Dashboard: "N payments late" (rose) and "N due within 2 days" (orange) chips, shown only when the count isn't 0. Picking one filters the list and sorts it by next payment.
- New sort "Next payment, late first".
- "Set"/"Change" dialog (`ScheduleDialog.vue`), from the list, the customer page and the detail page:
  - It previews the date and sends only the schedule.
  - If something else changed meanwhile (a payment, a phone number), it saves on the new version without bothering anyone.
  - If someone else changed the schedule, it says so and shows theirs instead of overwriting it.
- Detail page Details card: "Payment schedule" with Change/Set (draft and active), and "Next payment", in rose when late.
- Approve dialog: "Payment schedule: Every 2 weeks · first payment expected 25-12-2026 (Team only · not printed)", counted from the approval date or the first payment's date, whichever is later, or "No payment schedule (you can set one later)".
- Activity: "Payment schedule: ~~Every 7 days~~ → None".
- Shop settings, Agreement defaults: "Default payment schedule".

**Gaps fixed along the way**
- The editor's lock banner now names the payment schedule among what can still change on an active agreement. Paid agreements keep the old wording.
- The delivery-day chips ("3 days", "14 days") no longer wrap in narrow columns. The global `button { font: inherit }` rule was overriding their text size.
- The customer page is `max-w-6xl`, like the agreements page, so its rows have room for the new columns.
- `ChipGroup` can now take focus first in a dialog (opt-in `autofocus`).

**Deviations from the plan**
- Dates are DD-MM-YYYY like the rest of the app, not "Thu 18 Dec", because Khmer weekday names are missing on Windows browsers.
- The Schedule column is shown only from 1280 px. Below that, the schedule sits under the next date and "+ Payment" becomes an icon, so the columns fit at 768 px.

**Verified**
- Vitest 345/345:
  - 18 new tests in `tests/unit/features/scheduleUi.test.js`: date rules (month end, leap year), labels in both languages, API mapping, the picker, list rows and badge order, the dialog (save, conflict, quiet retry), history, and the editor.
  - The 7a list tests are updated for the new columns. Locale key parity still holds.
- Pest 302/302, unchanged. The build passes.
- In the browser (Edge, isolated API and test database):
  - New 7d check, 51/51:
    - columns line up at 1280, 1024 and 800 px, in English and in Khmer dark;
    - nothing spills from a cell, and there's no sideways scroll;
    - phone line at 390 px;
    - chips, filter and sort;
    - "Set" from the list and from the customer page;
    - a payment moves the date and the late chip goes; a backdated payment counts from its date;
    - Change to None, and the history entry;
    - the approve-dialog line;
    - the conflict;
    - the editor preview, with the document HTML identical before and after changing the schedule;
    - the shop default reaching a new agreement;
    - no Vue warnings.
  - 7a's check (updated for the new cells, 16/16) and 7b's (24/24) pass again.
