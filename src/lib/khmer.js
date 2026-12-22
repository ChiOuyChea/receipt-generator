const KHMER_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩']

// 7 → "៧", 14 → "១៤" (the agreement text writes numbers in Khmer digits, like "៣ ខែ").
export function toKhmerDigits(value) {
  return String(value ?? '').replace(/\d/g, (digit) => KHMER_DIGITS[Number(digit)])
}
