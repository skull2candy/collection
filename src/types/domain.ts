export type UserRole = "admin" | "billing_staff" | "collector";
export type UnitType = "flat" | "shop" | "combined";
export type BillingMode = "combined" | "maintenance_only" | "electricity_only" | "waived";
export type ContactRole = "owner" | "tenant";
export type BillKind = "regular" | "supplementary" | "reissue";
export type BillStatus = "draft" | "issued" | "partially_paid" | "paid" | "void" | "needs_review";
export type ReviewStatus = "ok" | "needs_review" | "resolved";
export type PaymentMode = "cash" | "upi" | "bank_transfer" | "cheque";
export type CollectionStatus = "posted" | "reversed";
export type ChargeHead = "maintenance" | "electricity" | "adjustment" | "prior_dues";
export type VerificationStatus = "unverified" | "verified" | "disputed";
export type ImportLayout = "row_register" | "invoice_block";
export type ImportResolutionStatus = "ready" | "needs_review" | "resolved" | "skipped";

export type BuildingCode = "KAILASHA" | "RYHAN_C" | "SQUARE_A" | "LONDON_3" | "B_SQUARE";

export interface ValidationMessage {
  level: "error" | "warning" | "info";
  code: string;
  message: string;
  cellRef?: string;
}

export interface CellRefMap {
  unit?: string;
  past?: string;
  present?: string;
  readingRange?: string;
  units?: string;
  rate?: string;
  electricity?: string;
  maintenance?: string;
  priorDues?: string;
  total?: string;
  dueDate?: string;
  received?: string;
  vacant?: string;
  occupant?: string;
  blockRange?: string;
}

export interface ParsedImportEntry {
  sourceKey: string;
  buildingCode: BuildingCode;
  buildingName: string;
  sourceFileName: string;
  sheetName: string;
  layoutType: ImportLayout;
  rawUnitLabel: string | null;
  normalizedUnitNumber: string | null;
  unitTypeHint: UnitType;
  classification: BillingMode;
  isVacantHint: boolean;
  occupantNameHint: string | null;
  meterNote: string | null;
  pastReading: number | null;
  presentReading: number | null;
  printedUnits: number | null;
  computedUnits: number | null;
  ratePaise: number | null;
  electricityAmountPaise: number;
  maintenanceAmountPaise: number;
  priorDuesPaise: number;
  printedTotalPaise: number;
  dueDate: string | null; // YYYY-MM-DD
  latePenaltyPerDayPaise: number | null;
  receivedRaw: string | null;
  cellRefs: CellRefMap;
  validationMessages: ValidationMessage[];
  hasArithmeticMismatch: boolean;
  resolutionStatus: ImportResolutionStatus;
  rawPayload: Record<string, unknown>;
}

export interface BuildingImportPreview {
  buildingCode: BuildingCode;
  buildingName: string;
  sourceFileName: string;
  sheetName: string;
  layoutType: ImportLayout;
  entries: ParsedImportEntry[];
  missingUnitsNotice: string[];
  counts: {
    total: number;
    combined: number;
    maintenance_only: number;
    electricity_only: number;
    waived: number;
    needsReview: number;
    arithmeticMismatches: number;
  };
  totals: {
    electricityPaise: number;
    maintenancePaise: number;
    priorDuesPaise: number;
    printedTotalPaise: number;
  };
}

export interface WorkbookImportPreview {
  billingPeriod: string;
  buildings: BuildingImportPreview[];
  reconciliation: {
    totalEntries: number;
    combined: number;
    maintenance_only: number;
    electricity_only: number;
    waived: number;
    needsReview: number;
    arithmeticMismatches: number;
    totalElectricityPaise: number;
    totalMaintenancePaise: number;
    totalPriorDuesPaise: number;
    totalPrintedPaise: number;
  };
}

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  phone: string | null;
  is_active: boolean;
}
