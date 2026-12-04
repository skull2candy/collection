import { calculateElectricityPaise } from "@/lib/money";
import type { BillingMode } from "@/types/domain";

export interface BillCalculationInput {
  billingMode: BillingMode;
  maintenanceEligible: boolean;
  maintenanceRatePaise: number;
  electricityEligible: boolean;
  electricityRatePaise: number;
  pastReading: number | null;
  currentReading: number | null;
  meterResetConfirmed?: boolean;
  maintenanceWaived: boolean;
  electricityWaived: boolean;
  adjustmentPaise: number;
  unresolvedOpeningBalancePaise: number;
}

export interface BillCalculationResult {
  classification: BillingMode;
  unitsConsumed: number | null;
  electricityAmountPaise: number;
  maintenanceAmountPaise: number;
  adjustmentPaise: number;
  totalCurrentPaise: number;
  needsReview: boolean;
  reviewReasons: string[];
}

export function computeBillDraft(input: BillCalculationInput): BillCalculationResult {
  const reviewReasons: string[] = [];

  const effMaintEligible =
    input.billingMode !== "electricity_only" &&
    input.billingMode !== "waived" &&
    input.maintenanceEligible;
  const effElecEligible =
    input.billingMode !== "maintenance_only" &&
    input.billingMode !== "waived" &&
    input.electricityEligible;

  let unitsConsumed: number | null = null;
  let electricityAmountPaise = 0;

  if (effElecEligible) {
    if (input.electricityWaived) {
      unitsConsumed =
        input.pastReading !== null && input.currentReading !== null
          ? Math.max(0, input.currentReading - input.pastReading)
          : 0;
      electricityAmountPaise = 0;
    } else if (input.currentReading !== null) {
      const past = input.pastReading ?? 0;
      const diff = input.currentReading - past;
      if (diff < 0) {
        if (input.meterResetConfirmed) {
          unitsConsumed = input.currentReading;
          reviewReasons.push(
            `Meter reset: previous ${past} → new ${input.currentReading} (${input.currentReading} units) requires review.`
          );
        } else {
          unitsConsumed = 0;
          reviewReasons.push(
            `Backwards reading detected: current (${input.currentReading}) < previous (${past}). Requires review or meter reset confirmation.`
          );
        }
      } else {
        unitsConsumed = diff;
      }
      electricityAmountPaise = calculateElectricityPaise(
        unitsConsumed,
        input.electricityRatePaise
      );
    }
  }

  const maintenanceAmountPaise =
    effMaintEligible && !input.maintenanceWaived ? input.maintenanceRatePaise : 0;

  if (input.unresolvedOpeningBalancePaise > 0) {
    reviewReasons.push(
      `Unit has unresolved/unverified opening balance of ₹${(input.unresolvedOpeningBalancePaise / 100).toLocaleString("en-IN")}.`
    );
  }

  let classification: BillingMode;
  const hasMaint = effMaintEligible && !input.maintenanceWaived && maintenanceAmountPaise > 0;
  const hasElec = effElecEligible && !input.electricityWaived;
  if (!hasMaint && !hasElec) {
    classification = "waived";
  } else if (hasMaint && hasElec) {
    classification = "combined";
  } else if (hasMaint) {
    classification = "maintenance_only";
  } else {
    classification = "electricity_only";
  }

  const totalCurrentPaise = Math.max(
    0,
    electricityAmountPaise + maintenanceAmountPaise + input.adjustmentPaise
  );

  return {
    classification,
    unitsConsumed,
    electricityAmountPaise,
    maintenanceAmountPaise,
    adjustmentPaise: input.adjustmentPaise,
    totalCurrentPaise,
    needsReview: reviewReasons.length > 0,
    reviewReasons,
  };
}
