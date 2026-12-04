export const IST_TIMEZONE = "Asia/Kolkata";

/**
 * Return current YYYY-MM-DD date in Asia/Kolkata timezone.
 */
export function todayIST(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "12";
  const d = parts.find((p) => p.type === "day")?.value ?? "04";
  return `${y}-${m}-${d}`;
}

/**
 * Return current billing period YYYY-MM in Asia/Kolkata timezone.
 */
export function currentPeriodIST(): string {
  return todayIST().slice(0, 7);
}

/**
 * Format an ISO YYYY-MM-DD date or timestamp in Asia/Kolkata (e.g., 07 Dec 2026).
 */
export function formatDateIST(value: string | Date | null | undefined): string {
  if (!value) return "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 6, 30, 0));
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: IST_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(dt);
  }
  const dateObj = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(dateObj.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dateObj);
}

/**
 * Format billing period YYYY-MM as human label (e.g., Nov 2026).
 */
export function formatPeriodLabel(period: string): string {
  if (!/^\d{4}-\d{2}$/.test(period)) return period;
  const [y, m] = period.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 15, 6, 30, 0));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    month: "short",
    year: "numeric",
  }).format(dt);
}

/**
 * Parse spreadsheet dates like "7.12.2026" or "9.12.2026" (DD.MM.YYYY) into YYYY-MM-DD.
 */
export function parseDottedDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Compute default due date YYYY-MM-DD for a billing period YYYY-MM and dueDay in the following month.
 */
export function computeDueDateForPeriod(billingPeriod: string, dueDay: number): string {
  const [y, m] = billingPeriod.split("-").map(Number);
  const nextMonth = m === 12 ? 1 : m + 1;
  const nextYear = m === 12 ? y + 1 : y;
  const clampedDay = Math.min(Math.max(1, dueDay), 28);
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}
