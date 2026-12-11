const decimals = (n: number) => (String(n).split('.')[1] ?? '').length

/** Rounded for reading: fewer decimals for big numbers, with at least `atLeast`. */
export function formatNumber(n: number, atLeast = 0): string {
  const digits = Math.max(atLeast, Math.abs(n) < 1 ? 2 : Math.abs(n) < 10 ? 1 : 0)
  return n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

/** Decimals for the macro numbers: the results screen (macro cards, hero line, Balance notes) and the share card. */
export const MACRO_DECIMALS = { kcal: 0, protein: 1, fiber: 1, carbs: 1, fat: 1 } as const

const MAX_DIGITS = 4

/**
 * A value and its target for the results table. The target shows exactly. The value gets at
 * least the target's decimals, and more if rounding would make a missed target look met; past
 * that it reads "under <target>".
 */
export function formatAgainstTarget(value: number, target: number): { value: string; target: string } {
  const t = formatNumber(target, decimals(target))
  let digits = decimals(target)
  let shown = formatNumber(value, digits)
  while (value < target && Number(shown.replaceAll(',', '')) >= target && digits < MAX_DIGITS) {
    digits++
    shown = formatNumber(value, digits)
  }
  if (value < target && Number(shown.replaceAll(',', '')) >= target) shown = `under ${t}`
  return { value: shown, target: t }
}
