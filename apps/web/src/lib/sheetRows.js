// Rows of the cost and contract sheet, shared by the PDF and the QR page.
export const SHEET_ROWS = [
  ['পদ', d => d.job], ['নিয়োগকর্তা', d => d.employer], ['দেশ', d => d.country],
  ['মাসিক মূল বেতন', d => [d.salary, d.currency].filter(Boolean).join(' ')],
  ['দৈনিক কাজের ঘণ্টা', d => d.hours], ['সাপ্তাহিক ছুটি', d => d.weekly_off], ['ওভারটাইম', d => d.overtime],
  ['চুক্তির মেয়াদ (মাস)', d => d.months], ['থাকার ব্যবস্থা', d => d.accommodation], ['খাবার', d => d.food],
  ['যাতায়াত', d => d.transport], ['চিকিৎসা ও বীমা', d => d.medical], ['বেতন থেকে কর্তন', d => d.deductions],
]
export const EXTRA_ROWS = [['নিয়োগকর্তা যে খরচ দেবেন', d => d.employer_pays], ['ভিসা না হলে টাকা ফেরতের নিয়ম', d => d.refund]]
export const NOT_STATED = 'উল্লেখ নেই'
