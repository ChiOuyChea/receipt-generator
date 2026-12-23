// Fixed Khmer wording of the documents the buyer receives (plan §5.8: documents don't follow the
// app's language). Payment notes and slips are for the team and are never printed.

export const CONFIRMATION_TEXT = {
  instalment: 'លើកទី',
  title: 'បញ្ជាក់ការបង់ប្រាក់',
  amountLabel: 'ចំនួនបង់លើកនេះ',
  rielPaid: 'បង់ជាប្រាក់រៀល',
  rate: 'អត្រា',
  number: 'លេខកិច្ចព្រមព្រៀង',
  model: 'ម៉ូដែល',
  buyer: 'អ្នកទិញ',
  paidOn: 'កាលបរិច្ឆេទបង់',
  method: 'វិធីបង់ប្រាក់',
  total: 'តម្លៃសរុប',
  totalPaid: 'បានបង់សរុប',
  remaining: 'នៅសល់',
  complete: 'បានបង់គ្រប់ចំនួន',
  deliverBy: 'ប្រគល់ទំនិញមុនថ្ងៃ',
  thanks: 'សូមអរគុណ! សូមរក្សាទុកសារនេះជាភស្តុតាង។',
  recordedBy: 'កត់ត្រាដោយ',
  clause: 'តាមចំណុចទី១ នៃកិច្ចព្រមព្រៀង',
}

export const STATEMENT_TEXT = {
  title: 'របាយការណ៍ការបង់ប្រាក់',
  number: 'លេខកិច្ចព្រមព្រៀង',
  model: 'ម៉ូដែល',
  buyer: 'អ្នកទិញ',
  approvedOn: 'ថ្ងៃយល់ព្រម',
  total: 'តម្លៃសរុប',
  count: 'ចំនួនលើកបង់',
  columns: {
    number: 'លើកទី',
    date: 'កាលបរិច្ឆេទ',
    method: 'វិធីបង់',
    amount: 'ចំនួនបង់',
    paidAfter: 'បានបង់សរុប',
    remaining: 'នៅសល់',
  },
  empty: 'មិនទាន់មានការបង់ប្រាក់',
  totalPaid: 'បានបង់សរុប',
  remaining: 'នៅសល់',
  complete: 'បានបង់គ្រប់ចំនួន',
  deliverBy: 'ប្រគល់ទំនិញមុនថ្ងៃ',
  madeOn: 'ធ្វើនៅថ្ងៃ',
  page: 'ទំព័រ ១/១',
}

// Buyer cancels (plan-for-review C2): the cancellation letter, word for word as the owner wrote it.
// Never edit this text: a change of wording is a new version (the server stores the version with
// each letter). "number" (the agreement number) is the one extra line the owner chose; the
// recorded-by footer reuses CONFIRMATION_TEXT.recordedBy. Points 3 and 5 print their spaced
// phrase in bold.
export const CANCELLATION_TEXT = {
  version: 1,
  title: 'លិខិតបញ្ជាក់ការលុបចោលការបង់រំលោះ Insta360',
  detailsHeading: 'ព័ត៌មានលម្អិត',
  buyerName: 'ឈ្មោះអ្នកទិញ៖',
  phone: 'លេខទូរស័ព្ទ៖',
  model: 'ម៉ូដែល៖',
  modelBrand: 'Insta360',
  total: 'តម្លៃសរុប៖',
  totalPaid: 'ចំនួនដែលបានបង់សរុប៖',
  requestedOn: 'ថ្ងៃស្នើសុំលុបចោល៖',
  number: 'លេខកិច្ចព្រមព្រៀង៖',
  contentHeading: 'ខ្លឹមសារ',
  greeting: 'សួស្តីបង 🙏 ខ្ញុំបានទទួលសំណើសុំលុបចោលការបង់រំលោះរបស់បងហើយ។ សូមបងអានចំណុចខាងក្រោម មុនបញ្ជាក់៖',
  points: [
    { number: '១.', text: 'ការបង់រំលោះ Insta360 នេះត្រូវបានលុបចោលតាមសំណើរបស់បង។' },
    { number: '២.', text: 'ប្រាក់ដែលបានបង់រួចទាំងអស់ មិនអាចបង្វិលត្រឡប់វិញបានទេ ដូចលក្ខខណ្ឌដែលបងបានយល់ព្រមតាំងពីដំបូង។' },
    { number: '៣.', text: 'ខ្ញុំនឹង មិនប្រគល់ទំនិញ ជូនបងទេ ព្រោះការទូទាត់មិនគ្រប់ចំនួន។', bold: 'មិនប្រគល់ទំនិញ' },
    { number: '៤.', text: 'បងមិនចាំបាច់បង់ប្រាក់ដែលនៅសល់ទៀតទេ។' },
    {
      number: '៥.',
      text: 'ការលុបចោលនេះ មិនអាចដកវិញបានទេ ប្រសិនបើបងចង់ទិញម្ដងទៀត នឹងត្រូវធ្វើកិច្ចព្រមព្រៀងថ្មី តាមតម្លៃ និងលក្ខខណ្ឌនៅពេលនោះ។',
      bold: 'មិនអាចដកវិញបានទេ',
    },
  ],
  thanks: 'សូមអរគុណបងដែលបានទុកចិត្តខ្ញុំ 🥰🙏',
}
