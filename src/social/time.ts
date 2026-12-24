const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** Local midnight at the start of the day holding t, moved by a number of days (safe across clock changes). */
function startOfDay(t: number, days = 0): number {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime()
}

/**
 * A feed time: "just now", "5 min ago", "3 h ago", "yesterday", then "Dec 12",
 * or "Dec 12, 2025" in another year. Local time; a time ahead of now counts as just now.
 */
export function formatWhen(t: number, now: number, locale = 'en-US'): string {
  const ago = now - t
  if (ago < MINUTE) return 'just now'
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} min ago`
  if (ago < 24 * HOUR) return `${Math.floor(ago / HOUR)} h ago`
  if (t >= startOfDay(now, -1)) return 'yesterday'
  const otherYear = new Date(t).getFullYear() !== new Date(now).getFullYear()
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: otherYear ? 'numeric' : undefined }).format(t)
}

/** The full date and time, for a hover title. */
export function exactWhen(t: number, locale = 'en-US'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(t)
}
