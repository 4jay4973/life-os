export type RecurrenceCycle = "weekly" | "monthly" | "quarterly" | "yearly" | "one_time";

/**
 * Returns today's date (YYYY-MM-DD) in the user's local timezone
 * to avoid UTC off-by-one errors between 00:00 and 05:30 IST.
 */
export function getLocalTodayIso(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function clampDate(year: number, monthIndex: number, day: number): string {
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const clamped = Math.min(Math.max(1, day), daysInMonth);
  return new Date(Date.UTC(year, monthIndex, clamped)).toISOString().slice(0, 10);
}

export function advanceDueDate(currentDueIso: string, cycle: RecurrenceCycle, dueDay: number): string | null {
  if (cycle === "one_time") return null;

  const d = new Date(`${currentDueIso}T00:00:00Z`);
  if (cycle === "weekly") {
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  }

  const monthsToAdd = cycle === "monthly" ? 1 : cycle === "quarterly" ? 3 : 12;
  const targetMonth = d.getUTCMonth() + monthsToAdd;
  const targetYear = d.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  return clampDate(targetYear, normalizedMonth, dueDay);
}

export function computeInitialDueDate(startDateIso: string, dueDay: number, todayIso?: string): string {
  const start = new Date(`${startDateIso}T00:00:00Z`);
  const today = todayIso ? new Date(`${todayIso}T00:00:00Z`) : new Date();

  const startYM = start.getUTCFullYear() * 12 + start.getUTCMonth();
  const todayYM = today.getUTCFullYear() * 12 + today.getUTCMonth();

  if (startYM < todayYM) {
    return clampDate(today.getUTCFullYear(), today.getUTCMonth(), dueDay);
  }
  return clampDate(start.getUTCFullYear(), start.getUTCMonth(), dueDay);
}

export function estimateElapsedInstallments(startDateIso: string, todayIso: string): number {
  const start = new Date(`${startDateIso}T00:00:00Z`);
  const today = new Date(`${todayIso}T00:00:00Z`);
  const diffMonths =
    (today.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (today.getUTCMonth() - start.getUTCMonth());
  return Math.max(0, diffMonths);
}

export function computeEmiEndDate(startDateIso: string, totalInstallments: number): string {
  const d = new Date(`${startDateIso}T00:00:00Z`);
  const targetMonth = d.getUTCMonth() + Math.max(0, totalInstallments - 1);
  const targetYear = d.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  return clampDate(targetYear, normalizedMonth, d.getUTCDate());
}

export function computeInstallmentCount(startDateIso: string, endDateIso: string): number {
  const start = new Date(`${startDateIso}T00:00:00Z`);
  const end = new Date(`${endDateIso}T00:00:00Z`);
  const months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth()) +
    1;
  return Math.max(1, months);
}

export function monthlyEquivalent(amount: number, cycle: RecurrenceCycle): number {
  switch (cycle) {
    case "weekly":
      return amount * 4.33;
    case "monthly":
      return amount;
    case "quarterly":
      return amount / 3;
    case "yearly":
      return amount / 12;
    default:
      return 0;
  }
}

/**
 * Returns true when a paid obligation has entered its next billing period
 * (e.g., on Jan 1 for a monthly item paid in Dec).
 */
export function shouldRolloverToNextCycle(
  nextDueDateIso: string | null,
  cycle: RecurrenceCycle,
  todayIso: string
): boolean {
  if (!nextDueDateIso || cycle === "one_time") return false;
  if (cycle === "weekly") {
    return todayIso >= nextDueDateIso;
  }
  return todayIso.slice(0, 7) >= nextDueDateIso.slice(0, 7);
}
