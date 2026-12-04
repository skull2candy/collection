import { calculateElectricityPaise } from "@/lib/money";
import type { BillingMode } from "@/types/domain";

export interface ElectricitySlabTier {
  upToUnits: number | null; // Cumulative upper bound (e.g., 100 => 0..100). null = unlimited above previous.
  ratePaise: number;
}

export interface SlabBreakdownLine {
  label: string;
  units: number;
  ratePaise: number;
  amountPaise: number;
}

export interface BillCalculationInput {
  billingMode: BillingMode;
  maintenanceEligible: boolean;
  maintenanceRatePaise: number;
  electricityEligible: boolean;
  electricityRatePaise: number;
  freeElectricityUnits?: number;
  electricitySlabs?: ElectricitySlabTier[] | null;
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
  freeUnitsApplied: number;
  chargeableUnits: number | null;
  slabBreakdown: SlabBreakdownLine[];
  electricityAmountPaise: number;
  maintenanceAmountPaise: number;
  adjustmentPaise: number;
  totalCurrentPaise: number;
  needsReview: boolean;
  reviewReasons: string[];
}

export function calculateElectricityWithSlabs(
  unitsConsumed: number,
  flatRatePaise: number,
  freeElectricityUnits = 0,
  electricitySlabs?: ElectricitySlabTier[] | null
): {
  freeUnitsApplied: number;
  chargeableUnits: number;
  electricityAmountPaise: number;
  slabBreakdown: SlabBreakdownLine[];
} {
  const safeUnits = Math.max(0, Math.round(unitsConsumed));

  if (Array.isArray(electricitySlabs) && electricitySlabs.length > 0) {
    const sorted = [...electricitySlabs].sort((a, b) => {
      if (a.upToUnits === null) return 1;
      if (b.upToUnits === null) return -1;
      return a.upToUnits - b.upToUnits;
    });

    let remaining = safeUnits;
    let prevBound = 0;
    let freeUnitsApplied = 0;
    let chargeableUnits = 0;
    let electricityAmountPaise = 0;
    const slabBreakdown: SlabBreakdownLine[] = [];

    for (const tier of sorted) {
      if (remaining <= 0) break;
      const cap =
        tier.upToUnits === null ? remaining : Math.max(0, tier.upToUnits - prevBound);
      const tierUnits = Math.min(remaining, cap);
      if (tierUnits > 0) {
        const amt = calculateElectricityPaise(tierUnits, tier.ratePaise);
        const label =
          tier.upToUnits === null
            ? `Above ${prevBound} units`
            : `${prevBound + 1}–${tier.upToUnits} units${tier.ratePaise === 0 ? " (Free)" : ""}`;
        slabBreakdown.push({
          label,
          units: tierUnits,
          ratePaise: tier.ratePaise,
          amountPaise: amt,
        });
        if (tier.ratePaise === 0) freeUnitsApplied += tierUnits;
        else chargeableUnits += tierUnits;
        electricityAmountPaise += amt;
        remaining -= tierUnits;
      }
      if (tier.upToUnits !== null) prevBound = Math.max(prevBound, tier.upToUnits);
    }

    // Any remaining units beyond the highest bounded tier use the flat rate
    if (remaining > 0) {
      const amt = calculateElectricityPaise(remaining, flatRatePaise);
      slabBreakdown.push({
        label: `Above ${prevBound} units`,
        units: remaining,
        ratePaise: flatRatePaise,
        amountPaise: amt,
      });
      chargeableUnits += remaining;
      electricityAmountPaise += amt;
    }

    return { freeUnitsApplied, chargeableUnits, electricityAmountPaise, slabBreakdown };
  }

  const freeAllowance = Math.max(0, Math.round(freeElectricityUnits));
  if (freeAllowance > 0) {
    const freeUnitsApplied = Math.min(safeUnits, freeAllowance);
    const chargeableUnits = Math.max(0, safeUnits - freeAllowance);
    const electricityAmountPaise = calculateElectricityPaise(chargeableUnits, flatRatePaise);
    const slabBreakdown: SlabBreakdownLine[] = [
      {
        label: `First ${freeAllowance} units (Free)`,
        units: freeUnitsApplied,
        ratePaise: 0,
        amountPaise: 0,
      },
    ];
    if (chargeableUnits > 0) {
      slabBreakdown.push({
        label: `Over ${freeAllowance} units`,
        units: chargeableUnits,
        ratePaise: flatRatePaise,
        amountPaise: electricityAmountPaise,
      });
    }
    return { freeUnitsApplied, chargeableUnits, electricityAmountPaise, slabBreakdown };
  }

  const electricityAmountPaise = calculateElectricityPaise(safeUnits, flatRatePaise);
  return {
    freeUnitsApplied: 0,
    chargeableUnits: safeUnits,
    electricityAmountPaise,
    slabBreakdown:
      safeUnits > 0
        ? [
            {
              label: "Standard Rate",
              units: safeUnits,
              ratePaise: flatRatePaise,
              amountPaise: electricityAmountPaise,
            },
          ]
        : [],
  };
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
  let freeUnitsApplied = 0;
  let chargeableUnits: number | null = null;
  let slabBreakdown: SlabBreakdownLine[] = [];
  let electricityAmountPaise = 0;

  if (effElecEligible) {
    if (input.electricityWaived) {
      unitsConsumed =
        input.pastReading !== null && input.currentReading !== null
          ? Math.max(0, input.currentReading - input.pastReading)
          : 0;
      freeUnitsApplied = unitsConsumed;
      chargeableUnits = 0;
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

      const slabbed = calculateElectricityWithSlabs(
        unitsConsumed,
        input.electricityRatePaise,
        input.freeElectricityUnits ?? 0,
        input.electricitySlabs
      );
      freeUnitsApplied = slabbed.freeUnitsApplied;
      chargeableUnits = slabbed.chargeableUnits;
      electricityAmountPaise = slabbed.electricityAmountPaise;
      slabBreakdown = slabbed.slabBreakdown;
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
    freeUnitsApplied,
    chargeableUnits,
    slabBreakdown,
    electricityAmountPaise,
    maintenanceAmountPaise,
    adjustmentPaise: input.adjustmentPaise,
    totalCurrentPaise,
    needsReview: reviewReasons.length > 0,
    reviewReasons,
  };
}
