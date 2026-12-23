// One column layout for the agreements list, shared by its header and every row (Phase 7 plan,
// §4.1). Each track is either a fixed size or a share of the space left: none is `auto`, so one
// row's text can't widen a column and push the other rows' columns out of line. Below `md`, rows
// are cards and these don't apply.
//   md–xl (768–1279 px): agreement | model & progress | next payment (schedule under it) | amount | +
//   xl (1280 px and up): agreement | model & progress | schedule | next payment | amount | + Payment
// The last column is wider when a row also has "⋯" (Buyer cancels, plan-for-review C4).
// Tailwind finds the classes here, so keep each one a whole, literal string.
const WITH_ACTION =
  'md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9rem_8.5rem_3rem] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_7.5rem_9rem_8.5rem_8rem]'
const WITH_ACTION_AND_MENU =
  'md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9rem_8.5rem_5.5rem] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_7.5rem_9rem_8.5rem_10.5rem]'
const WITHOUT_ACTION =
  'md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9rem_8.5rem] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_7.5rem_9rem_8.5rem]'

// `withAction`: keep the last column for "+ Payment" (on every row once any row has one).
// `withMenu`: make it room for "⋯" too (on every row once any row has one).
export function listGridClass(withAction, withMenu = false) {
  if (withMenu) return WITH_ACTION_AND_MENU
  return withAction ? WITH_ACTION : WITHOUT_ACTION
}
