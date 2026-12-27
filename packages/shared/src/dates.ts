/** Business dates are YYYY-MM-DD in Asia/Kolkata (section 4.1). */
export function istDate(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Adds whole months. Month ends are clamped: 31 Jan + 1 month = 28 Feb (29 in a leap year). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d, last))).toISOString().slice(0, 10);
}

/** New access end date after a plan payment: counts from today or the current end date, whichever is later. */
export function extendAccess(accessUntil: string, today: string, months: number): string {
  return addMonths(accessUntil > today ? accessUntil : today, months);
}
