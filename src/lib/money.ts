const INR_FORMATTER = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const INR_STRICT_FORMATTER = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Convert a rupee value (number or string) to exact integer paise using string/decimal-safe rounding.
 */
export function rupeesToPaise(rupees: number | string | null | undefined): number {
  if (rupees === null || rupees === undefined || rupees === "") return 0;
  const cleaned = typeof rupees === "string" ? rupees.replace(/[₹,\s]/g, "") : String(rupees);
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid rupee amount: ${rupees}`);
  }
  return Math.round(parsed * 100);
}

/**
 * Convert integer paise back to rupees with fixed 2-decimal precision.
 */
export function paiseToRupees(paise: number | bigint | null | undefined): number {
  const value = typeof paise === "bigint" ? Number(paise) : (paise ?? 0);
  return Math.round(value) / 100;
}

/**
 * Format integer paise as Indian Rupee currency (e.g., ₹1,500 or ₹1,500.50).
 */
export function formatINR(paise: number | bigint | null | undefined, alwaysShowDecimals = false): string {
  const rupees = paiseToRupees(paise);
  return alwaysShowDecimals ? INR_STRICT_FORMATTER.format(rupees) : INR_FORMATTER.format(rupees);
}

/**
 * Safe fixed-precision electricity charge calculation: units * ratePaise.
 */
export function calculateElectricityPaise(units: number, ratePaise: number): number {
  if (!Number.isFinite(units) || !Number.isFinite(ratePaise)) return 0;
  return Math.max(0, Math.round(units * ratePaise));
}
