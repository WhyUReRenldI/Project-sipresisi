/**
 * Format sequence number according to rules:
 * - 1..9    -> 3 digits with leading zeroes ("001".."009")
 * - 10..99  -> 3 digits with leading zeroes ("010".."099")
 * - 100..999-> 3 digits with leading zeroes ("100".."999")
 * - 1000+   -> normal string without leading zero ("1000", "1001", etc.)
 */
export function formatSequenceNumber(num: number | string): string {
  const parsed = typeof num === 'number' ? num : parseInt(String(num), 10);
  if (isNaN(parsed) || parsed <= 0) {
    return '001';
  }
  if (parsed < 1000) {
    return String(parsed).padStart(3, '0');
  }
  return String(parsed);
}
