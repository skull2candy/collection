"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  CheckCircle2,
  Download,
  Eye,
  ImagePlus,
  IndianRupee,
  Layers,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { MultiPayPanel } from "@/components/MultiPayPanel";
import { ConfirmDialog, Modal, PageHeader, StatusBadge } from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
import { allocateLumpSumFIFO } from "@/lib/collections/multiUnitAllocator";
import { formatDateIST, formatPeriodLabel, todayIST } from "@/lib/dates";
import { usePersistedState } from "@/lib/hooks/usePersistedState";
import {
  downloadPngBlob,
  formatMeterReadingLabel,
  renderBuildingCollectedPngBlob,
  renderBuildingPendingPngBlob,
  renderReceiptPngBlob,
  shareOrDownloadPngBlob,
} from "@/lib/image/pngGenerator";
import { formatINR, rupeesToPaise } from "@/lib/money";
import type { ReceiptPdfInput } from "@/lib/pdf/generators";
import type { PendingPayerItem } from "@/lib/services/collectionService";
import { buildRegularWhatsAppChatUrl, formatDisplayPhone } from "@/lib/whatsapp";
import { compareUnitNumbers } from "@/lib/units/unitOrder";
import type { PaymentMode, UserRole } from "@/types/domain";

interface BuildingOption {
  id: string;
  name: string;
}

interface UnitOption {
  id: string;
  building_id: string;
  unit_number: string;
}

interface UnpaidBill {
  id: string;
  bill_number: string;
  billing_period: string;
  status: string;
  electricity_amount_paise: number;
  electricity_paid_paise: number;
  maintenance_amount_paise: number;
  maintenance_paid_paise: number;
  adjustment_amount_paise: number;
  adjustment_paid_paise: number;
}

interface UnpaidOpening {
  id: string;
  source_period: string;
  amount_paise: number;
  paid_paise: number;
  verification_status: string;
}

interface ScreenshotMeta {
  id: string;
  collectionId: string;
  receiptNumber: string;
  paymentMode: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

const SCREENSHOT_MODES = new Set(["upi", "bank_transfer", "cheque"]);

function supportsPaymentScreenshot(mode: string): boolean {
  return SCREENSHOT_MODES.has(mode);
}

function getRowScreenshots(c: {
  screenshot?: ScreenshotMeta | null;
  screenshots?: ScreenshotMeta[];
}): ScreenshotMeta[] {
  if (c.screenshots && c.screenshots.length > 0) return c.screenshots;
  return c.screenshot ? [c.screenshot] : [];
}

interface CollectionRow {
  id: string;
  batch_id?: string | null;
  receipt_number: string;
  building_id?: string;
  unit_id?: string;
  collection_date: string;
  amount_paise: number;
  payment_mode: string;
  reference_number: string | null;
  collected_by_name: string;
  status: string;
  reversal_reason: string | null;
  screenshot?: ScreenshotMeta | null;
  screenshots?: ScreenshotMeta[];
  building?: { id: string; name: string; code: string } | null;
  unit?: { id: string; unit_number: string } | null;
  allocations?: Array<{
    charge_head: string;
    amount_paise: number;
    bill?: {
      bill_number: string;
      billing_period?: string;
      past_reading?: number | null;
      current_reading?: number | null;
      units_consumed?: number | null;
    } | null;
  }>;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `col-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CollectorClient({
  buildings,
  units,
  initialPendingPayers,
  initialCollectedPayments,
  screenshotDbConfigured = false,
  collectorName,
  userRole,
  initialBuildingId,
  initialUnitId,
  explicitTab,
  initialTab = "pending",
}: {
  buildings: BuildingOption[];
  units: UnitOption[];
  initialPendingPayers: PendingPayerItem[];
  initialCollectedPayments: CollectionRow[];
  screenshotDbConfigured?: boolean;
  collectorName: string;
  userRole: UserRole;
  initialBuildingId?: string;
  initialUnitId?: string;
  explicitTab?: "pending" | "collect" | "collected";
  initialTab?: "pending" | "collect" | "collected";
}) {
  const [activeTab, setActiveTab] = usePersistedState<"pending" | "collect" | "collected">(
    "collect_active_tab",
    initialTab,
    explicitTab
  );
  const [collectMode, setCollectMode] = usePersistedState<"single" | "multi">(
    "collect_entry_mode",
    "single"
  );
  const [singleLumpSum, setSingleLumpSum] = useState("");
  const [pendingPayers, setPendingPayers] = useState<PendingPayerItem[]>(initialPendingPayers);
  const [collectedPayments, setCollectedPayments] =
    useState<CollectionRow[]>(initialCollectedPayments);
  const [pendingBuildingFilter, setPendingBuildingFilter] = usePersistedState(
    "collect_pending_building",
    "all"
  );
  const [pendingRoleFilter, setPendingRoleFilter] = usePersistedState<
    "all" | "tenant" | "owner" | "overdue"
  >("collect_pending_role", "all");
  const [pendingSearch, setPendingSearch] = usePersistedState("collect_pending_search", "");
  const [collectedBuildingFilter, setCollectedBuildingFilter] = usePersistedState(
    "collect_collected_building",
    "all"
  );
  const [collectedModeFilter, setCollectedModeFilter] = usePersistedState(
    "collect_collected_mode",
    "all"
  );
  const [collectedStatusFilter, setCollectedStatusFilter] = usePersistedState<
    "posted" | "all" | "reversed"
  >("collect_collected_status", "posted");
  const [collectedSearch, setCollectedSearch] = usePersistedState(
    "collect_collected_search",
    ""
  );

  const [buildingId, setBuildingId] = usePersistedState(
    "collect_form_building",
    buildings[0]?.id || "",
    initialBuildingId
  );
  const activeBuildingId = buildings.some((b) => b.id === buildingId)
    ? buildingId
    : (buildings[0]?.id ?? "");
  const activeBuildingName = buildings.find((b) => b.id === activeBuildingId)?.name;
  const buildingUnits = useMemo(
    () =>
      units
        .filter((u) => u.building_id === activeBuildingId)
        .sort((a, b) => compareUnitNumbers(a.unit_number, b.unit_number, activeBuildingName)),
    [units, activeBuildingId, activeBuildingName]
  );
  const { pushToast } = useToast();
  const [unitId, setUnitId] = usePersistedState(
    "collect_form_unit",
    buildingUnits[0]?.id || "",
    initialUnitId
  );

  const [bills, setBills] = useState<UnpaidBill[]>([]);
  const [openings, setOpenings] = useState<UnpaidOpening[]>([]);
  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [loadingUnit, setLoadingUnit] = useState(false);

  // Per-target charge allocation input strings (in rupees)
  // Key format: `bill:<billId>:<head>` or `ob:<obId>`
  const [allocInputs, setAllocInputs] = useState<Record<string, string>>({});
  const [collectionDate, setCollectionDate] = useState(todayIST());
  const [paymentMode, setPaymentMode] = usePersistedState<PaymentMode>(
    "collect_form_mode",
    "upi"
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptResult, setReceiptResult] = useState<{
    collectionId: string;
    receiptNumber: string;
    paymentMode?: string;
    screenshot?: ScreenshotMeta | null;
    screenshots?: ScreenshotMeta[];
    screenshotWarning?: string | null;
    payload?: ReceiptPdfInput;
  } | null>(null);
  const [screenshotFiles, setScreenshotFiles] = useState<
    Array<{ id: string; file: File; previewUrl: string }>
  >([]);
  const [uploadingCollectionId, setUploadingCollectionId] = useState<string | null>(null);
  const [viewingScreenshot, setViewingScreenshot] = useState<{
    collectionId: string;
    receiptNumber: string;
    paymentMode: string;
    items: ScreenshotMeta[];
    activeIndex: number;
    version: number;
  } | null>(null);
  const [deletingScreenshot, setDeletingScreenshot] = useState(false);
  const quickUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [quickUploadTarget, setQuickUploadTarget] = useState<{
    collectionId: string;
    replaceId?: string;
  } | null>(null);
  const [exportingImage, setExportingImage] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState("");

  const activeUnitId = useMemo(
    () => (buildingUnits.some((u) => u.id === unitId) ? unitId : (buildingUnits[0]?.id ?? "")),
    [buildingUnits, unitId]
  );

  const loadUnitCharges = async (targetUnitId: string) => {
    if (!targetUnitId) return;
    setLoadingUnit(true);
    setError(null);
    try {
      const res = await fetch(`/api/units/${targetUnitId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load unit dues");
      setBills(
        ((data.bills ?? []) as UnpaidBill[]).filter((b) => b.status !== "void")
      );
      setOpenings((data.openingBalances ?? []) as UnpaidOpening[]);
      setCollections((data.collections ?? []) as CollectionRow[]);
      setAllocInputs({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dues");
    } finally {
      setLoadingUnit(false);
    }
  };

  useEffect(() => {
    if (!activeUnitId) return;
    let cancelled = false;
    fetch(`/api/units/${activeUnitId}`)
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) {
          setError(data.error || "Failed to load unit dues");
          return;
        }
        setBills(
          ((data.bills ?? []) as UnpaidBill[]).filter((b) => b.status !== "void")
        );
        setOpenings((data.openingBalances ?? []) as UnpaidOpening[]);
        setCollections((data.collections ?? []) as CollectionRow[]);
        setAllocInputs({});
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load dues");
      });
    return () => {
      cancelled = true;
    };
  }, [activeUnitId]);

  const unpaidBills = useMemo(() => {
    return bills
      .map((b) => {
        const maintRem = Math.max(0, Number(b.maintenance_amount_paise) - Number(b.maintenance_paid_paise));
        const elecRem = Math.max(0, Number(b.electricity_amount_paise) - Number(b.electricity_paid_paise));
        const adjRem = Math.max(0, Number(b.adjustment_amount_paise) - Number(b.adjustment_paid_paise));
        return {
          ...b,
          maintRem,
          elecRem,
          adjRem,
          totalRem: maintRem + elecRem + adjRem,
        };
      })
      .filter((b) => b.totalRem > 0);
  }, [bills]);

  const unpaidOpenings = useMemo(() => {
    return openings
      .map((o) => ({
        ...o,
        rem: Math.max(0, Number(o.amount_paise) - Number(o.paid_paise)),
      }))
      .filter((o) => o.rem > 0);
  }, [openings]);

  // Live allocation list & remaining preview
  const computedAllocations = useMemo(() => {
    const items: Array<{
      bill_id?: string | null;
      opening_balance_id?: string | null;
      charge_head: "maintenance" | "electricity" | "adjustment" | "prior_dues";
      amount_paise: number;
    }> = [];

    for (const b of unpaidBills) {
      for (const [head, maxPaise] of [
        ["maintenance", b.maintRem],
        ["electricity", b.elecRem],
        ["adjustment", b.adjRem],
      ] as const) {
        if (maxPaise <= 0) continue;
        const raw = allocInputs[`bill:${b.id}:${head}`];
        if (!raw) continue;
        try {
          const p = rupeesToPaise(raw);
          if (p > 0) {
            items.push({ bill_id: b.id, charge_head: head, amount_paise: p });
          }
        } catch {
          // ignore invalid partial typing
        }
      }
    }

    for (const ob of unpaidOpenings) {
      const raw = allocInputs[`ob:${ob.id}`];
      if (!raw) continue;
      try {
        const p = rupeesToPaise(raw);
        if (p > 0) {
          items.push({
            opening_balance_id: ob.id,
            charge_head: "prior_dues",
            amount_paise: p,
          });
        }
      } catch {
        // ignore
      }
    }

    const totalEnteringPaise = items.reduce((s, a) => s + a.amount_paise, 0);
    return { items, totalEnteringPaise };
  }, [unpaidBills, unpaidOpenings, allocInputs]);

  function quickFillBill(
    b: (typeof unpaidBills)[number],
    mode: "maint" | "elec" | "full"
  ) {
    const next = { ...allocInputs };
    if (mode === "maint" || mode === "full") {
      if (b.maintRem > 0) next[`bill:${b.id}:maintenance`] = String(b.maintRem / 100);
    }
    if (mode === "elec" || mode === "full") {
      if (b.elecRem > 0) next[`bill:${b.id}:electricity`] = String(b.elecRem / 100);
    }
    if (mode === "full" && b.adjRem > 0) {
      next[`bill:${b.id}:adjustment`] = String(b.adjRem / 100);
    }
    setAllocInputs(next);
  }

  function handleAddFormScreenshots(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);
    setScreenshotFiles((prev) => {
      const remainingSlots = Math.max(0, 10 - prev.length);
      const nextItems = incoming.slice(0, remainingSlots).map((file, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...prev, ...nextItems];
    });
  }

  function handleRemoveFormScreenshot(itemId: string) {
    setScreenshotFiles((prev) => {
      const target = prev.find((p) => p.id === itemId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== itemId);
    });
  }

  function clearFormScreenshots() {
    setScreenshotFiles((prev) => {
      for (const p of prev) URL.revokeObjectURL(p.previewUrl);
      return [];
    });
  }

  async function uploadScreenshotsForCollection(
    collectionId: string,
    files: File[],
    replaceId?: string
  ): Promise<{ ok: boolean; screenshots?: ScreenshotMeta[]; error?: string }> {
    if (files.length === 0) return { ok: false, error: "No image files selected" };
    setUploadingCollectionId(collectionId);
    try {
      const fd = new FormData();
      for (const f of files) {
        fd.append("file", f);
      }
      const query = replaceId ? `?replaceId=${encodeURIComponent(replaceId)}` : "";
      const res = await fetch(`/api/collections/${collectionId}/screenshot${query}`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        return { ok: false, error: json.error || "Screenshot upload failed" };
      }
      const all = (json.screenshots as ScreenshotMeta[]) ?? (json.screenshot ? [json.screenshot] : []);
      const first = all[0] ?? null;
      setCollectedPayments((prev) =>
        prev.map((row) =>
          row.id === collectionId ? { ...row, screenshot: first, screenshots: all } : row
        )
      );
      setCollections((prev) =>
        prev.map((row) =>
          row.id === collectionId ? { ...row, screenshot: first, screenshots: all } : row
        )
      );
      setReceiptResult((prev) =>
        prev && prev.collectionId === collectionId
          ? { ...prev, screenshot: first, screenshots: all, screenshotWarning: null }
          : prev
      );
      setViewingScreenshot((prev) =>
        prev && prev.collectionId === collectionId
          ? {
              ...prev,
              items: all,
              activeIndex: replaceId
                ? Math.min(prev.activeIndex, Math.max(0, all.length - 1))
                : Math.max(0, all.length - 1),
              version: Date.now(),
            }
          : prev
      );
      return { ok: true, screenshots: all };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Screenshot upload failed",
      };
    } finally {
      setUploadingCollectionId(null);
    }
  }

  async function handleDeleteScreenshot(collectionId: string, screenshotId: string) {
    setDeletingScreenshot(true);
    try {
      const res = await fetch(
        `/api/collections/${collectionId}/screenshot?screenshotId=${encodeURIComponent(screenshotId)}`,
        { method: "DELETE" }
      );
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error || "Failed to delete screenshot");
        return;
      }
      const remaining = (d.screenshots as ScreenshotMeta[]) ?? [];
      const first = remaining[0] ?? null;
      setCollectedPayments((prev) =>
        prev.map((row) =>
          row.id === collectionId ? { ...row, screenshot: first, screenshots: remaining } : row
        )
      );
      setCollections((prev) =>
        prev.map((row) =>
          row.id === collectionId ? { ...row, screenshot: first, screenshots: remaining } : row
        )
      );
      setReceiptResult((prev) =>
        prev && prev.collectionId === collectionId
          ? { ...prev, screenshot: first, screenshots: remaining }
          : prev
      );
      if (remaining.length === 0) {
        setViewingScreenshot(null);
      } else {
        setViewingScreenshot((prev) =>
          prev && prev.collectionId === collectionId
            ? {
                ...prev,
                items: remaining,
                activeIndex: Math.min(prev.activeIndex, remaining.length - 1),
                version: Date.now(),
              }
            : prev
        );
      }
    } finally {
      setDeletingScreenshot(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (computedAllocations.totalEnteringPaise <= 0) {
      setError("Enter at least one payment allocation amount.");
      return;
    }
    if (supportsPaymentScreenshot(paymentMode) && screenshotFiles.length === 0) {
      setError("At least one payment screenshot is mandatory for UPI, Bank Transfer, and Cheque payments.");
      return;
    }
    setSubmitting(true);
    setError(null);

    const reqKey = idempotencyKey || generateIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(reqKey);

    try {
      const payloadObj = {
        idempotencyKey: reqKey,
        buildingId: activeBuildingId,
        unitId: activeUnitId,
        collectionDate,
        amountPaise: computedAllocations.totalEnteringPaise,
        paymentMode,
        referenceNumber: referenceNumber.trim() || null,
        collectedByName: collectorName,
        notes: notes.trim() || null,
        allocations: computedAllocations.items,
      };

      let res: Response;
      if (supportsPaymentScreenshot(paymentMode) && screenshotFiles.length > 0) {
        const fd = new FormData();
        fd.append("payload", JSON.stringify(payloadObj));
        for (const item of screenshotFiles) {
          fd.append("file", item.file);
        }
        res = await fetch("/api/collections", {
          method: "POST",
          body: fd,
        });
      } else {
        res = await fetch("/api/collections", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloadObj),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to record payment");
        setSubmitting(false);
        return;
      }

      const savedList = (data.screenshots as ScreenshotMeta[] | undefined) ?? (data.screenshot ? [data.screenshot] : []);
      setReceiptResult({
        collectionId: data.collectionId,
        receiptNumber: data.receiptNumber,
        paymentMode,
        screenshot: savedList[0] ?? null,
        screenshots: savedList,
        screenshotWarning: null,
      });
      pushToast({
        title: `Receipt ${data.receiptNumber} recorded`,
        description: `${formatINR(computedAllocations.totalEnteringPaise)} • ${paymentMode.replace(/_/g, " ").toUpperCase()}`,
        tone: "success",
      });
      // Pre-fetch full receipt breakdown so Share PNG executes immediately inside tap gesture
      fetch(`/api/receipts/${data.collectionId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((rd) => {
          if (rd?.receipt) {
            setReceiptResult((prev) =>
              prev && prev.collectionId === data.collectionId
                ? { ...prev, payload: rd.receipt }
                : prev
            );
          }
        })
        .catch(() => {});
      setReferenceNumber("");
      setNotes("");
      setIdempotencyKey("");
      clearFormScreenshots();
      await loadUnitCharges(activeUnitId);
      fetch("/api/collections/pending")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.pendingPayers) setPendingPayers(d.pendingPayers);
        })
        .catch(() => {});
      fetch("/api/collections")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.collections) setCollectedPayments(d.collections);
        })
        .catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReverse(collectionId: string) {
    if (!reversalReason.trim()) return;
    const res = await fetch(`/api/collections/${collectionId}/reverse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reversalReason.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to reverse receipt");
      pushToast({ title: "Receipt reversal failed", description: data.error, tone: "error" });
      return;
    }
    pushToast({ title: "Receipt reversed", tone: "warning" });
    setReversingId(null);
    setReversalReason("");
    await loadUnitCharges(activeUnitId);
    fetch("/api/collections/pending")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.pendingPayers) setPendingPayers(d.pendingPayers);
      })
      .catch(() => {});
    fetch("/api/collections")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.collections) setCollectedPayments(d.collections);
      })
      .catch(() => {});
  }

  async function shareOrDownloadReceiptPng(
    collectionId: string,
    receiptNumber: string,
    mode: "share" | "download",
    preloaded?: ReceiptPdfInput
  ) {
    let payload = preloaded;
    if (!payload) {
      const resp = await fetch(`/api/receipts/${collectionId}`);
      if (!resp.ok) {
        setError("Could not load receipt details for PNG export.");
        return;
      }
      const d = await resp.json();
      payload = d.receipt as ReceiptPdfInput;
    }
    const blob = await renderReceiptPngBlob(payload);
    const fileName = `${receiptNumber}-${payload.unitNumber}.png`.replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );
    if (mode === "download") {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return;
    }
    await shareOrDownloadPngBlob(blob, fileName, `Receipt ${receiptNumber}`);
  }

  const filteredPending = useMemo(() => {
    const q = pendingSearch.trim().toLowerCase();
    return pendingPayers
      .filter((p) => {
        if (pendingBuildingFilter !== "all" && p.buildingId !== pendingBuildingFilter) return false;
        if (pendingRoleFilter === "tenant" && !p.tenant) return false;
        if (pendingRoleFilter === "owner" && !p.owner) return false;
        if (pendingRoleFilter === "overdue" && !p.isOverdue) return false;
        if (!q) return true;
        return (
          p.unitNumber.toLowerCase().includes(q) ||
          p.buildingName.toLowerCase().includes(q) ||
          (p.tenant?.name.toLowerCase().includes(q) ?? false) ||
          (p.owner?.name.toLowerCase().includes(q) ?? false) ||
          (p.tenant?.whatsapp?.includes(q) ?? false) ||
          (p.owner?.whatsapp?.includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const bCmp = a.buildingName.localeCompare(b.buildingName);
        return bCmp !== 0 ? bCmp : compareUnitNumbers(a.unitNumber, b.unitNumber, a.buildingName);
      });
  }, [pendingPayers, pendingBuildingFilter, pendingRoleFilter, pendingSearch]);

  const filteredPendingTotals = useMemo(() => {
    return filteredPending.reduce(
      (acc, p) => {
        acc.maint += p.maintenanceDuePaise;
        acc.elec += p.electricityDuePaise;
        acc.prior += p.priorDuesPaise + p.adjustmentDuePaise;
        acc.total += p.totalDuePaise;
        return acc;
      },
      { maint: 0, elec: 0, prior: 0, total: 0 }
    );
  }, [filteredPending]);

  const filteredCollected = useMemo(() => {
    const q = collectedSearch.trim().toLowerCase();
    return collectedPayments
      .filter((c) => {
        if (collectedBuildingFilter !== "all" && c.building_id !== collectedBuildingFilter) return false;
        if (collectedModeFilter !== "all" && c.payment_mode !== collectedModeFilter) return false;
        if (collectedStatusFilter !== "all" && c.status !== collectedStatusFilter) return false;
        if (!q) return true;
        return (
          c.receipt_number.toLowerCase().includes(q) ||
          (c.unit?.unit_number.toLowerCase().includes(q) ?? false) ||
          (c.building?.name.toLowerCase().includes(q) ?? false) ||
          c.collected_by_name.toLowerCase().includes(q) ||
          (c.reference_number?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const bCmp = (a.building?.name ?? "").localeCompare(b.building?.name ?? "");
        if (bCmp !== 0) return bCmp;
        const uCmp = compareUnitNumbers(
          a.unit?.unit_number ?? "",
          b.unit?.unit_number ?? "",
          a.building?.name
        );
        if (uCmp !== 0) return uCmp;
        return b.collection_date.localeCompare(a.collection_date);
      });
  }, [
    collectedPayments,
    collectedBuildingFilter,
    collectedModeFilter,
    collectedStatusFilter,
    collectedSearch,
  ]);

  const filteredCollectedTotals = useMemo(() => {
    return filteredCollected.reduce(
      (acc, c) => {
        if (c.status !== "posted") return acc;
        acc.total += Number(c.amount_paise);
        for (const a of c.allocations ?? []) {
          if (a.charge_head === "maintenance") acc.maint += Number(a.amount_paise);
          else if (a.charge_head === "electricity") acc.elec += Number(a.amount_paise);
          else acc.other += Number(a.amount_paise);
        }
        return acc;
      },
      { total: 0, maint: 0, elec: 0, other: 0 }
    );
  }, [filteredCollected]);

  const postedCount = useMemo(
    () => collectedPayments.filter((c) => c.status === "posted").length,
    [collectedPayments]
  );

  async function handleExportPendingPng(mode: "share" | "download") {
    setExportingImage(`pending:${mode}`);
    setExportNotice(null);
    setError(null);
    try {
      const selectedBuilding =
        pendingBuildingFilter === "all"
          ? "All Buildings"
          : buildings.find((b) => b.id === pendingBuildingFilter)?.name ?? "Selected Building";
      const blob = await renderBuildingPendingPngBlob({
        scopeLabel: selectedBuilding,
        generatedDateLabel: formatDateIST(todayIST()),
        rows: filteredPending.map((item) => ({
          buildingId: item.buildingId,
          buildingName: item.buildingName,
          unitNumber: item.unitNumber,
          payerLabel:
            item.tenant?.name || item.owner?.name || "Resident / Owner",
          meterReading: item.meterReading,
          isOverdue: item.isOverdue,
          isVacant: item.isVacant,
          maintenanceDuePaise: item.maintenanceDuePaise,
          electricityDuePaise: item.electricityDuePaise,
          priorDuePaise: item.priorDuesPaise + item.adjustmentDuePaise,
          totalDuePaise: item.totalDuePaise,
        })),
      });
      const slug = selectedBuilding.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const fileName = `pending-payments-${slug}-${todayIST()}.png`;
      if (mode === "download") {
        downloadPngBlob(blob, fileName);
        setExportNotice(`Downloaded ${fileName}`);
      } else {
        const out = await shareOrDownloadPngBlob(
          blob,
          fileName,
          `Pending Payments — ${selectedBuilding}`
        );
        if (out === "downloaded") {
          setExportNotice(`Downloaded ${fileName}`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate pending payments image");
    } finally {
      setExportingImage(null);
    }
  }

  async function handleExportCollectedPng(mode: "share" | "download") {
    setExportingImage(`collected:${mode}`);
    setExportNotice(null);
    setError(null);
    try {
      const selectedBuilding =
        collectedBuildingFilter === "all"
          ? "All Buildings"
          : buildings.find((b) => b.id === collectedBuildingFilter)?.name ?? "Selected Building";
      const rowsToExport =
        collectedStatusFilter === "reversed"
          ? filteredCollected
          : filteredCollected.filter((c) => c.status === "posted");

      const blob = await renderBuildingCollectedPngBlob({
        scopeLabel: selectedBuilding,
        generatedDateLabel: formatDateIST(todayIST()),
        rows: rowsToExport.map((c) => {
          let maint = 0;
          let elec = 0;
          let other = 0;
          let meterReading: string | null = null;
          for (const a of c.allocations ?? []) {
            if (a.charge_head === "maintenance") maint += Number(a.amount_paise);
            else if (a.charge_head === "electricity") elec += Number(a.amount_paise);
            else other += Number(a.amount_paise);
            if (!meterReading && a.bill) {
              meterReading = formatMeterReadingLabel(
                a.bill.past_reading,
                a.bill.current_reading,
                a.bill.units_consumed
              );
            }
          }
          return {
            buildingId: c.building_id || c.building?.id || c.building?.name || "",
            buildingName: c.building?.name ?? "Building",
            unitNumber: c.unit?.unit_number ?? "—",
            receiptNumber: c.receipt_number,
            collectionDate: c.collection_date,
            paymentMode: c.payment_mode,
            collectorName: c.collected_by_name,
            referenceNumber: c.reference_number,
            meterReading,
            maintenancePaidPaise: maint,
            electricityPaidPaise: elec,
            otherPaidPaise: other,
            totalPaidPaise: Number(c.amount_paise),
          };
        }),
      });
      const slug = selectedBuilding.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const fileName = `collected-payments-${slug}-${todayIST()}.png`;
      if (mode === "download") {
        downloadPngBlob(blob, fileName);
        setExportNotice(`Downloaded ${fileName}`);
      } else {
        const out = await shareOrDownloadPngBlob(
          blob,
          fileName,
          `Collected Payments — ${selectedBuilding}`
        );
        if (out === "downloaded") {
          setExportNotice(`Downloaded ${fileName}`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate collected payments image");
    } finally {
      setExportingImage(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Collections & Ledger"
        title={
          activeTab === "pending"
            ? "Who Needs to Pay"
            : activeTab === "collect"
              ? "Collect Payment & Issue Receipt"
              : "Collected Receipts & Proofs"
        }
        description="Track pending unit balances, collect full/partial payments with mandatory screenshots, and export PNG statements."
      />

      {/* Top Tabs: Need to Pay vs Collect Payment vs Collected */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-1.5 grid grid-cols-3 gap-1.5 shadow-xs max-w-3xl">
        <button
          type="button"
          onClick={() => setActiveTab("pending")}
          className={`py-2.5 px-2 sm:px-3 rounded-xl text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all ${
            activeTab === "pending"
              ? "bg-[#101B2D] text-white"
              : "text-[#718096] hover:bg-[#F5F7FA] hover:text-[#172033]"
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span className="truncate">Need to Pay ({pendingPayers.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("collect")}
          className={`py-2.5 px-2 sm:px-3 rounded-lg text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === "collect"
              ? "bg-[#16856B] text-white"
              : "text-[#718096] hover:bg-[#F5F7FA] hover:text-[#172033]"
          }`}
        >
          <IndianRupee className="w-4 h-4 shrink-0" />
          <span className="truncate">Collect Payment</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("collected")}
          className={`py-2.5 px-2 sm:px-3 rounded-lg text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === "collected"
              ? "bg-[#101B2D] text-white"
              : "text-[#718096] hover:bg-[#F5F7FA] hover:text-[#172033]"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="truncate">Collected ({postedCount})</span>
        </button>
      </div>

      {activeTab === "pending" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-teal-700">
                  Outstanding Dues
                </p>
                <h2 className="font-display text-lg font-extrabold tracking-tight text-slate-900 mt-0.5">
                  Tenants &amp; Owners Who Need to Pay
                </h2>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {filteredPending.length} units owing{" "}
                  <strong className="text-slate-900">{formatINR(filteredPendingTotals.total)}</strong>{" "}
                  (Maint {formatINR(filteredPendingTotals.maint)} • Elec{" "}
                  {formatINR(filteredPendingTotals.elec)}
                  {filteredPendingTotals.prior > 0
                    ? ` • Prior ${formatINR(filteredPendingTotals.prior)}`
                    : ""}
                  )
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingImage !== null}
                  onClick={() => handleExportPendingPng("share")}
                  className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 shadow-xs transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  {exportingImage === "pending:share" ? "Rendering..." : "Share Pending PNG"}
                </button>
                <button
                  type="button"
                  disabled={exportingImage !== null}
                  onClick={() => handleExportPendingPng("download")}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingImage === "pending:download" ? "Rendering..." : "Export PNG"}
                </button>
              </div>
            </div>
            {exportNotice && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                {exportNotice}
              </p>
            )}

            {/* Quick Building Filter Strip */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setPendingBuildingFilter("all")}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  pendingBuildingFilter === "all"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                All Buildings
              </button>
              {buildings.map((b) => {
                const active = pendingBuildingFilter === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setPendingBuildingFilter(active ? "all" : b.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? "bg-teal-700 text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-800"
                    }`}
                  >
                    {b.name}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={pendingRoleFilter}
                onChange={(e) =>
                  setPendingRoleFilter(e.target.value as "all" | "tenant" | "owner" | "overdue")
                }
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value="all">All Pending Units</option>
                <option value="tenant">Has Tenant</option>
                <option value="owner">Has Owner</option>
                <option value="overdue">Overdue Only</option>
              </select>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={pendingSearch}
                  onChange={(e) => setPendingSearch(e.target.value)}
                  placeholder="Search unit, tenant, owner, phone..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          {filteredPending.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
              No pending dues match the current filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPending.map((item) => {
                const tenantWa = buildRegularWhatsAppChatUrl(item.tenant?.whatsapp);
                const ownerWa = buildRegularWhatsAppChatUrl(item.owner?.whatsapp);
                return (
                  <div
                    key={item.unitId}
                    className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs hover:border-slate-300 hover:shadow-md transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/units/${item.unitId}`}
                          className="font-display text-base font-extrabold text-slate-900 hover:text-teal-700"
                        >
                          {item.buildingName} • {item.unitNumber}
                        </Link>
                        {item.isOverdue && (
                          <StatusBadge
                            label={`Overdue (${formatDateIST(item.earliestDueDate)})`}
                            tone="rose"
                            dot
                          />
                        )}
                        {item.isVacant && (
                          <StatusBadge label="Vacant" tone="amber" />
                        )}
                        {item.hasUnverifiedImported && (
                          <StatusBadge label="Unverified Import" tone="slate" />
                        )}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                        <div>
                          <span className="font-semibold text-slate-500">Tenant:</span>{" "}
                          {item.tenant ? (
                            <span className="font-semibold text-slate-900">
                              {item.tenant.name}
                              {item.recipientRole === "tenant" && (
                                <span className="ml-1 text-[10px] text-emerald-700 font-bold">
                                  (Recipient)
                                </span>
                              )}
                              {item.tenant.whatsapp && (
                                <span className="text-slate-500 font-normal">
                                  {" "}
                                  • {formatDisplayPhone(item.tenant.whatsapp)}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">None</span>
                          )}
                          {tenantWa && (
                            <a
                              href={tenantWa}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 ml-2 text-emerald-700 font-semibold hover:underline"
                            >
                              <MessageCircle className="w-3 h-3" />
                              Chat
                            </a>
                          )}
                        </div>

                        <div>
                          <span className="font-semibold text-slate-500">Owner:</span>{" "}
                          {item.owner ? (
                            <span className="font-semibold text-slate-900">
                              {item.owner.name}
                              {item.recipientRole === "owner" && (
                                <span className="ml-1 text-[10px] text-sky-700 font-bold">
                                  (Recipient)
                                </span>
                              )}
                              {item.owner.whatsapp && (
                                <span className="text-slate-500 font-normal">
                                  {" "}
                                  • {formatDisplayPhone(item.owner.whatsapp)}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">None</span>
                          )}
                          {ownerWa && (
                            <a
                              href={ownerWa}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 ml-2 text-sky-700 font-semibold hover:underline"
                            >
                              <MessageCircle className="w-3 h-3" />
                              Chat
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-3 text-xs text-slate-600 pt-0.5">
                        <span>
                          Maint: <strong>{formatINR(item.maintenanceDuePaise)}</strong>
                        </span>
                        <span>
                          Elec: <strong>{formatINR(item.electricityDuePaise)}</strong>
                        </span>
                        {item.priorDuesPaise + item.adjustmentDuePaise > 0 && (
                          <span>
                            Prior/Adj:{" "}
                            <strong>
                              {formatINR(item.priorDuesPaise + item.adjustmentDuePaise)}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                      <div className="text-left sm:text-right">
                        <p className="text-[11px] uppercase text-slate-500 font-semibold">
                          Total Due
                        </p>
                        <p className="text-xl font-extrabold text-slate-900">
                          {formatINR(item.totalDuePaise)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setBuildingId(item.buildingId);
                          setUnitId(item.unitId);
                          setActiveTab("collect");
                        }}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        Collect Now
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "collected" && (
        <div className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {error}
            </div>
          )}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-700">
                  Receipt Ledger
                </p>
                <h1 className="text-lg font-bold text-slate-900 mt-0.5">
                  Collected Payments &amp; Receipts
                </h1>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {filteredCollected.length} receipts shown • Posted Total:{" "}
                  <strong className="text-emerald-800">
                    {formatINR(filteredCollectedTotals.total)}
                  </strong>{" "}
                  (Maint {formatINR(filteredCollectedTotals.maint)} • Elec{" "}
                  {formatINR(filteredCollectedTotals.elec)}
                  {filteredCollectedTotals.other > 0
                    ? ` • Other ${formatINR(filteredCollectedTotals.other)}`
                    : ""}
                  )
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingImage !== null}
                  onClick={() => handleExportCollectedPng("share")}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 shadow-xs"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  {exportingImage === "collected:share" ? "Rendering..." : "Share Collected PNG"}
                </button>
                <button
                  type="button"
                  disabled={exportingImage !== null}
                  onClick={() => handleExportCollectedPng("download")}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingImage === "collected:download" ? "Rendering..." : "Export PNG"}
                </button>
              </div>
            </div>
            {exportNotice && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                {exportNotice}
              </p>
            )}

            {/* Quick Building Filter Strip */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setCollectedBuildingFilter("all")}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  collectedBuildingFilter === "all"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                All Buildings
              </button>
              {buildings.map((b) => {
                const active = collectedBuildingFilter === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setCollectedBuildingFilter(active ? "all" : b.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? "bg-teal-700 text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-800"
                    }`}
                  >
                    {b.name}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={collectedModeFilter}
                onChange={(e) => setCollectedModeFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value="all">All Modes</option>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
              </select>

              <select
                value={collectedStatusFilter}
                onChange={(e) =>
                  setCollectedStatusFilter(e.target.value as "posted" | "all" | "reversed")
                }
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value="posted">Posted Only</option>
                <option value="all">All (incl. Reversed)</option>
                <option value="reversed">Reversed Only</option>
              </select>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={collectedSearch}
                  onChange={(e) => setCollectedSearch(e.target.value)}
                  placeholder="Receipt #, unit, collector..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          {filteredCollected.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
              No collected payments match the current filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCollected.map((c) => (
                <div
                  key={c.id}
                  className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs hover:border-slate-300 hover:shadow-md transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 font-mono">
                        {c.receipt_number}
                      </span>
                      <StatusBadge
                        label={c.status.toUpperCase()}
                        tone={c.status === "reversed" ? "rose" : "emerald"}
                        dot={c.status !== "reversed"}
                      />
                      {c.batch_id && (
                        <StatusBadge label="Combined Batch" tone="indigo" />
                      )}
                      <span className="font-display text-xs font-bold text-slate-800">
                        {c.building?.name ?? ""} • {c.unit?.unit_number ?? ""}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500">
                      {formatDateIST(c.collection_date)} • {c.payment_mode.toUpperCase()} •{" "}
                      Collector: <strong className="text-slate-700">{c.collected_by_name}</strong>
                      {c.reference_number ? ` • Ref: ${c.reference_number}` : ""}
                    </p>

                    {c.allocations && c.allocations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {c.allocations.map((a, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium"
                          >
                            {a.charge_head.replace(/_/g, " ")}: {formatINR(a.amount_paise)}
                            {a.bill?.bill_number ? ` (${a.bill.bill_number})` : ""}
                          </span>
                        ))}
                      </div>
                    )}

                    {c.reversal_reason && (
                      <p className="text-xs text-rose-700">Reversed: {c.reversal_reason}</p>
                    )}
                  </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="text-lg font-extrabold text-slate-900 mr-1 tabular-nums">
                      {formatINR(c.amount_paise)}
                    </span>
                    {supportsPaymentScreenshot(c.payment_mode) && (() => {
                      const items = getRowScreenshots(c);
                      return items.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setViewingScreenshot({
                              collectionId: c.id,
                              receiptNumber: c.receipt_number,
                              paymentMode: c.payment_mode,
                              items,
                              activeIndex: 0,
                              version: Date.now(),
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {items.length > 1 ? `Screenshots (${items.length})` : "Screenshot"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={uploadingCollectionId === c.id}
                          onClick={() => {
                            setQuickUploadTarget({ collectionId: c.id });
                            quickUploadInputRef.current?.click();
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1 disabled:opacity-50"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingCollectionId === c.id ? "Uploading..." : "Add Proof"}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => shareOrDownloadReceiptPng(c.id, c.receipt_number, "share")}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      Share PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => shareOrDownloadReceiptPng(c.id, c.receipt_number, "download")}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                    >
                      PNG
                    </button>
                    <a
                      href={`/api/receipts/${c.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                    >
                      PDF
                    </a>
                    {c.status === "posted" &&
                      (userRole === "admin" || userRole === "billing_staff") && (
                        <button
                          type="button"
                          onClick={() => setReversingId(c.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reverse
                        </button>
                      )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "collect" && (
        <>
          {/* Single Unit vs Multi-Month / Multi-Unit Switcher */}
          <div className="inline-flex flex-wrap rounded-xl border border-[#E5EAF0] bg-white p-1 gap-1 shadow-xs">
            <button
              type="button"
              onClick={() => setCollectMode("single")}
              className={`rounded-lg px-4 py-2 text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                collectMode === "single"
                  ? "bg-[#16856B] text-white"
                  : "text-[#718096] hover:bg-[#F5F7FA] hover:text-[#172033]"
              }`}
            >
              <IndianRupee className="w-3.5 h-3.5" />
              Single Unit Payment
            </button>
            <button
              type="button"
              onClick={() => setCollectMode("multi")}
              className={`rounded-lg px-4 py-2 text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                collectMode === "multi"
                  ? "bg-[#101B2D] text-white"
                  : "text-[#718096] hover:bg-[#F5F7FA] hover:text-[#172033]"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Multi-Month / Multi-Unit Pay
            </button>
          </div>

          {collectMode === "multi" ? (
            <MultiPayPanel
              buildings={buildings}
              units={units}
              pendingPayers={pendingPayers}
              collectorName={collectorName}
              screenshotDbConfigured={screenshotDbConfigured}
              onShareOrDownloadReceiptPng={(cid, rnum, m) =>
                shareOrDownloadReceiptPng(cid, rnum, m)
              }
              onBatchRecorded={async () => {
                await loadUnitCharges(activeUnitId);
                fetch("/api/collections/pending")
                  .then((r) => (r.ok ? r.json() : null))
                  .then((d) => {
                    if (d?.pendingPayers) setPendingPayers(d.pendingPayers);
                  })
                  .catch(() => {});
                fetch("/api/collections")
                  .then((r) => (r.ok ? r.json() : null))
                  .then((d) => {
                    if (d?.collections) setCollectedPayments(d.collections);
                  })
                  .catch(() => {});
              }}
            />
          ) : (
            <>
          {/* Receipt Success Banner */}
      {receiptResult && (
        <div className="bg-emerald-900 text-white rounded-2xl p-5 shadow-md space-y-3">
          <div className="flex items-center gap-2 text-emerald-300 text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5" />
            Payment Recorded — Receipt {receiptResult.receiptNumber}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() =>
                shareOrDownloadReceiptPng(
                  receiptResult.collectionId,
                  receiptResult.receiptNumber,
                  "share",
                  receiptResult.payload
                )
              }
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
            >
              <Share2 className="w-4 h-4" />
              Share Receipt PNG (WhatsApp)
            </button>
            <button
              type="button"
              onClick={() =>
                shareOrDownloadReceiptPng(
                  receiptResult.collectionId,
                  receiptResult.receiptNumber,
                  "download",
                  receiptResult.payload
                )
              }
              className="px-4 py-2.5 rounded-xl bg-white text-slate-900 font-semibold text-xs flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Download Receipt PNG
            </button>
            <a
              href={`/api/receipts/${receiptResult.collectionId}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl border border-emerald-400/50 text-white font-semibold text-xs"
            >
              Printable A4 PDF
            </a>
            {receiptResult.paymentMode && supportsPaymentScreenshot(receiptResult.paymentMode) && (() => {
              const items = getRowScreenshots(receiptResult);
              return items.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setViewingScreenshot({
                      collectionId: receiptResult.collectionId,
                      receiptNumber: receiptResult.receiptNumber,
                      paymentMode: receiptResult.paymentMode ?? "upi",
                      items,
                      activeIndex: 0,
                      version: Date.now(),
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-emerald-800/80 border border-emerald-400/50 text-emerald-100 font-semibold text-xs flex items-center gap-1.5"
                >
                  <Eye className="w-4 h-4" />
                  {items.length > 1
                    ? `View Screenshots (${items.length})`
                    : "View Uploaded Screenshot"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={uploadingCollectionId === receiptResult.collectionId}
                  onClick={() => {
                    setQuickUploadTarget({ collectionId: receiptResult.collectionId });
                    quickUploadInputRef.current?.click();
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-800/80 border border-emerald-400/50 text-emerald-100 font-semibold text-xs flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" />
                  {uploadingCollectionId === receiptResult.collectionId
                    ? "Uploading..."
                    : "Upload Payment Screenshot"}
                </button>
              );
            })()}
          </div>
          {receiptResult.screenshotWarning && (
            <p className="text-xs bg-amber-500/20 border border-amber-300/40 text-amber-100 rounded-xl px-3 py-2">
              {receiptResult.screenshotWarning}
            </p>
          )}
        </div>
      )}

      {/* Collector Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-5"
      >
        <div className="border-b border-slate-100 pb-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-700">
            Payment Entry
          </p>
          <h2 className="font-display text-xl font-extrabold text-slate-900 mt-0.5">
            Record Unit Payment
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Select property &amp; unit, allocate Maintenance / Electricity, attach screenshots (if UPI/Bank/Cheque), and issue receipt.
          </p>
        </div>

        {/* One-tap Building Selector Strip */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {buildings.map((b) => {
            const active = activeBuildingId === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  const nextUnit = units.find((u) => u.building_id === b.id);
                  setBuildingId(b.id);
                  setUnitId(nextUnit?.id ?? "");
                }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? "bg-teal-700 text-white shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-300 hover:text-teal-800"
                }`}
              >
                {b.name}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Building
            </label>
            <select
              value={activeBuildingId}
              onChange={(e) => {
                const nextBuildingId = e.target.value;
                const nextUnit = units.find((u) => u.building_id === nextBuildingId);
                setBuildingId(nextBuildingId);
                setUnitId(nextUnit?.id ?? "");
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium"
            >
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Flat / Unit
            </label>
            <select
              value={activeUnitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium"
            >
              {buildingUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.unit_number}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingUnit ? (
          <p className="text-sm text-slate-500 py-4">Loading unpaid charges...</p>
        ) : unpaidBills.length === 0 && unpaidOpenings.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
            No unpaid charges outstanding for this unit.
          </div>
        ) : (
          <div className="space-y-4">
            {/* Multi-Month Auto-Fill & Lump-Sum Split Strip */}
            {(unpaidBills.length > 0 || unpaidOpenings.length > 0) && (() => {
              const totalUnitDue =
                unpaidBills.reduce((s, x) => s + x.totalRem, 0) +
                unpaidOpenings.reduce((s, x) => s + x.rem, 0);
              const uObj = buildingUnits.find((u) => u.id === activeUnitId);
              return (
                <div className="rounded-xl border border-teal-200/90 bg-teal-50/60 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-teal-950 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                      {unpaidBills.length > 1
                        ? `Multi-Month Dues (${unpaidBills.length} unpaid bills • ${formatINR(totalUnitDue)})`
                        : `Total Unit Balance: ${formatINR(totalUnitDue)}`}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next: Record<string, string> = {};
                          for (const x of unpaidBills) {
                            if (x.maintRem > 0) next[`bill:${x.id}:maintenance`] = String(x.maintRem / 100);
                            if (x.elecRem > 0) next[`bill:${x.id}:electricity`] = String(x.elecRem / 100);
                            if (x.adjRem > 0) next[`bill:${x.id}:adjustment`] = String(x.adjRem / 100);
                          }
                          for (const ob of unpaidOpenings) {
                            if (ob.rem > 0) next[`ob:${ob.id}`] = String(ob.rem / 100);
                          }
                          setAllocInputs(next);
                        }}
                        className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1 text-[11px] font-bold text-white"
                      >
                        Fill All ({formatINR(totalUnitDue)})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAllocInputs({});
                          setSingleLumpSum("");
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  {unpaidBills.length + unpaidOpenings.length > 1 && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min={1}
                        step="0.01"
                        value={singleLumpSum}
                        onChange={(e) => setSingleLumpSum(e.target.value)}
                        placeholder="Enter lump sum ₹ to auto-split oldest month first..."
                        className="flex-1 px-3 py-1.5 rounded-lg border border-teal-300 bg-white text-xs font-bold text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          let lump = 0;
                          try {
                            lump = rupeesToPaise(singleLumpSum || "0");
                          } catch {
                            lump = 0;
                          }
                          if (lump <= 0) return;
                          const allocated = allocateLumpSumFIFO({
                            bills: unpaidBills.map((x) => ({
                              id: x.id,
                              unitId: activeUnitId,
                              buildingId: activeBuildingId,
                              buildingName: activeBuildingName ?? "Building",
                              unitNumber: uObj?.unit_number ?? "Unit",
                              billNumber: x.bill_number,
                              billingPeriod: x.billing_period,
                              maintRem: x.maintRem,
                              elecRem: x.elecRem,
                              adjRem: x.adjRem,
                              totalRem: x.totalRem,
                            })),
                            openings: unpaidOpenings.map((ob) => ({
                              id: ob.id,
                              unitId: activeUnitId,
                              buildingId: activeBuildingId,
                              buildingName: activeBuildingName ?? "Building",
                              unitNumber: uObj?.unit_number ?? "Unit",
                              sourcePeriod: ob.source_period,
                              verificationStatus: ob.verification_status,
                              rem: ob.rem,
                            })),
                            lumpSumPaise: lump,
                            priority: "oldest_first",
                          });
                          setAllocInputs(allocated.inputs);
                        }}
                        className="rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-[11px] font-bold text-white shrink-0"
                      >
                        Split Oldest Month First
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
            {unpaidBills.map((b) => {
              const maintPay = (() => {
                try {
                  return rupeesToPaise(allocInputs[`bill:${b.id}:maintenance`] || "0");
                } catch {
                  return 0;
                }
              })();
              const elecPay = (() => {
                try {
                  return rupeesToPaise(allocInputs[`bill:${b.id}:electricity`] || "0");
                } catch {
                  return 0;
                }
              })();
              const adjPay = (() => {
                try {
                  return rupeesToPaise(allocInputs[`bill:${b.id}:adjustment`] || "0");
                } catch {
                  return 0;
                }
              })();

              return (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 text-sm">
                        {b.bill_number} ({formatPeriodLabel(b.billing_period)})
                      </span>
                      <span className="ml-2 text-xs text-slate-500">
                        Total Due: {formatINR(b.totalRem)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {b.maintRem > 0 && (
                        <button
                          type="button"
                          onClick={() => quickFillBill(b, "maint")}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-100"
                        >
                          Maint {formatINR(b.maintRem)}
                        </button>
                      )}
                      {b.elecRem > 0 && (
                        <button
                          type="button"
                          onClick={() => quickFillBill(b, "elec")}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-100"
                        >
                          Elec {formatINR(b.elecRem)}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => quickFillBill(b, "full")}
                        className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700"
                      >
                        Full {formatINR(b.totalRem)}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {b.maintRem > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200 p-3">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-700">Maintenance</span>
                          <span className="text-slate-500">Due: {formatINR(b.maintRem)}</span>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={b.maintRem / 100}
                          step="0.01"
                          placeholder="0"
                          value={allocInputs[`bill:${b.id}:maintenance`] ?? ""}
                          onChange={(e) =>
                            setAllocInputs({
                              ...allocInputs,
                              [`bill:${b.id}:maintenance`]: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Remaining after payment:{" "}
                          <strong className="text-slate-800">
                            {formatINR(Math.max(0, b.maintRem - maintPay))}
                          </strong>
                        </p>
                      </div>
                    )}

                    {b.elecRem > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200 p-3">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-700">Electricity</span>
                          <span className="text-slate-500">Due: {formatINR(b.elecRem)}</span>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={b.elecRem / 100}
                          step="0.01"
                          placeholder="0"
                          value={allocInputs[`bill:${b.id}:electricity`] ?? ""}
                          onChange={(e) =>
                            setAllocInputs({
                              ...allocInputs,
                              [`bill:${b.id}:electricity`]: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Remaining after payment:{" "}
                          <strong className="text-slate-800">
                            {formatINR(Math.max(0, b.elecRem - elecPay))}
                          </strong>
                        </p>
                      </div>
                    )}

                    {b.adjRem > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200 p-3">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-700">Adjustment</span>
                          <span className="text-slate-500">Due: {formatINR(b.adjRem)}</span>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={b.adjRem / 100}
                          step="0.01"
                          placeholder="0"
                          value={allocInputs[`bill:${b.id}:adjustment`] ?? ""}
                          onChange={(e) =>
                            setAllocInputs({
                              ...allocInputs,
                              [`bill:${b.id}:adjustment`]: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Remaining:{" "}
                          <strong>{formatINR(Math.max(0, b.adjRem - adjPay))}</strong>
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {unpaidOpenings.map((ob) => (
              <div
                key={ob.id}
                className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Prior Dues ({ob.source_period})
                  </p>
                  <p className="text-xs text-amber-800">
                    Status: {ob.verification_status} • Remaining: {formatINR(ob.rem)}
                  </p>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={ob.rem / 100}
                  step="0.01"
                  placeholder="Enter ₹"
                  value={allocInputs[`ob:${ob.id}`] ?? ""}
                  onChange={(e) =>
                    setAllocInputs({ ...allocInputs, [`ob:${ob.id}`]: e.target.value })
                  }
                  className="w-full sm:w-40 px-3 py-2 rounded-lg border border-amber-300 bg-white text-sm font-bold"
                />
              </div>
            ))}

            {/* Payment metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Collection Date (IST)
                </label>
                <input
                  type="date"
                  required
                  value={collectionDate}
                  onChange={(e) => setCollectionDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Payment Mode
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as PaymentMode;
                    setPaymentMode(nextMode);
                    if (!supportsPaymentScreenshot(nextMode)) {
                      clearFormScreenshots();
                    }
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Reference / UTR / Cheque #
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Optional ref #"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            {supportsPaymentScreenshot(paymentMode) && (
              <div
                className={`rounded-xl border border-dashed p-3.5 space-y-3 ${
                  screenshotFiles.length > 0
                    ? "border-emerald-300 bg-emerald-50/40"
                    : "border-rose-300 bg-rose-50/40"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                        screenshotFiles.length > 0
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <span>
                          {paymentMode === "upi"
                            ? "UPI Payment Screenshots *"
                            : paymentMode === "bank_transfer"
                              ? "Bank Transfer Screenshots / Slips *"
                              : "Cheque Photos / Deposit Slips *"}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            screenshotFiles.length > 0
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {screenshotFiles.length > 0
                            ? `${screenshotFiles.length} Attached`
                            : "Required"}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Upload 1 to 10 screenshots • PNG, JPG, WEBP up to 5 MB each
                        {!screenshotDbConfigured ? " (active when deployed on Vercel)" : ""}
                      </p>
                    </div>
                  </div>
                  {screenshotFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={clearFormScreenshots}
                      className="text-xs font-semibold text-rose-700 hover:underline"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors">
                  <ImagePlus className="w-4 h-4 text-teal-700" />
                  <span>
                    {screenshotFiles.length > 0
                      ? "Add More Payment Screenshots (up to 10)"
                      : "Select Payment Screenshot(s) (Required)"}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif"
                    className="sr-only"
                    onChange={(e) => {
                      handleAddFormScreenshots(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>

                {screenshotFiles.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {screenshotFiles.map((item, idx) => (
                      <div
                        key={item.id}
                        className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 space-y-1"
                      >
                        <button
                          type="button"
                          onClick={() => handleRemoveFormScreenshot(item.id)}
                          aria-label={`Remove screenshot ${item.file.name}`}
                          className="absolute right-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-rose-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.previewUrl}
                          alt={`Selected screenshot ${idx + 1}`}
                          className="h-28 w-full object-cover rounded-lg bg-slate-50"
                        />
                        <p className="truncate px-1 text-[10px] font-medium text-slate-600">
                          #{idx + 1} • {item.file.name} ({Math.max(1, Math.round(item.file.size / 1024))} KB)
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Collection notes (optional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />

            <button
              type="submit"
              disabled={
                submitting ||
                computedAllocations.totalEnteringPaise <= 0 ||
                (supportsPaymentScreenshot(paymentMode) && screenshotFiles.length === 0)
              }
              className="w-full min-h-11 py-3 rounded-lg bg-[#16856B] hover:bg-[#126D58] disabled:opacity-50 text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors"
            >
              <IndianRupee className="w-5 h-5" />
              {submitting
                ? "Recording..."
                : supportsPaymentScreenshot(paymentMode) && screenshotFiles.length === 0
                  ? `Upload ${paymentMode.replace(/_/g, " ").toUpperCase()} Screenshot to Record`
                  : `Record Payment (${formatINR(computedAllocations.totalEnteringPaise)}) & Generate Receipt`}
            </button>
          </div>
        )}
      </form>

      {/* Unit Recent Receipts */}
      {collections.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
            Recent Receipts for Unit
          </h2>
          <div className="divide-y divide-slate-100">
            {collections.map((c) => (
              <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {c.receipt_number}{" "}
                    <span
                      className={`ml-1.5 px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                        c.status === "reversed"
                          ? "bg-rose-100 text-rose-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {c.status}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDateIST(c.collection_date)} • {c.payment_mode.toUpperCase()} •{" "}
                    {c.collected_by_name}
                    {c.reference_number ? ` • Ref: ${c.reference_number}` : ""}
                  </p>
                  {c.reversal_reason && (
                    <p className="text-xs text-rose-700 mt-0.5">
                      Reversed: {c.reversal_reason}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900 mr-1 tabular-nums">
                    {formatINR(c.amount_paise)}
                  </span>
                  {supportsPaymentScreenshot(c.payment_mode) && (() => {
                    const items = getRowScreenshots(c);
                    return items.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setViewingScreenshot({
                            collectionId: c.id,
                            receiptNumber: c.receipt_number,
                            paymentMode: c.payment_mode,
                            items,
                            activeIndex: 0,
                            version: Date.now(),
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {items.length > 1 ? `Screenshots (${items.length})` : "Screenshot"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={uploadingCollectionId === c.id}
                        onClick={() => {
                          setQuickUploadTarget({ collectionId: c.id });
                          quickUploadInputRef.current?.click();
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1 disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingCollectionId === c.id ? "Uploading..." : "Add Proof"}
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => shareOrDownloadReceiptPng(c.id, c.receipt_number, "share")}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    Share PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => shareOrDownloadReceiptPng(c.id, c.receipt_number, "download")}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    PNG
                  </button>
                  <a
                    href={`/api/receipts/${c.id}/pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    PDF
                  </a>
                  {c.status === "posted" &&
                    (userRole === "admin" || userRole === "billing_staff") && (
                      <button
                        type="button"
                        onClick={() => setReversingId(c.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reverse
                      </button>
                    )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
            </>
          )}
        </>
      )}

      {/* Hidden multi-file picker for Add More / Replace on any UPI/Bank/Cheque receipt */}
      <input
        ref={quickUploadInputRef}
        type="file"
        multiple={!quickUploadTarget?.replaceId}
        accept="image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif"
        className="hidden"
        onChange={async (e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          const target = quickUploadTarget;
          e.target.value = "";
          if (picked.length === 0 || !target) return;
          const out = await uploadScreenshotsForCollection(
            target.collectionId,
            target.replaceId ? [picked[0]] : picked,
            target.replaceId
          );
          if (!out.ok) {
            setError(out.error ?? "Failed to upload payment screenshot");
          }
        }}
      />

      {viewingScreenshot && (() => {
        const activeItem =
          viewingScreenshot.items[viewingScreenshot.activeIndex] ??
          viewingScreenshot.items[0];
        if (!activeItem) return null;
        const imgUrl = `/api/collections/${viewingScreenshot.collectionId}/screenshot?screenshotId=${encodeURIComponent(activeItem.id)}&v=${viewingScreenshot.version}`;

        return (
          <Modal
            title={`Payment Screenshots — ${viewingScreenshot.receiptNumber} (${viewingScreenshot.activeIndex + 1} of ${viewingScreenshot.items.length})`}
            subtitle={`${viewingScreenshot.paymentMode.replace(/_/g, " ").toUpperCase()} • ${activeItem.fileName} (${Math.max(
              1,
              Math.round(activeItem.sizeBytes / 1024)
            )} KB)`}
            onClose={() => setViewingScreenshot(null)}
            maxWidth="max-w-2xl"
          >
            <div className="space-y-4">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2 flex items-center justify-center min-h-[240px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imgUrl}
                  alt={`Payment proof for ${viewingScreenshot.receiptNumber}`}
                  className="max-h-[55vh] w-full object-contain rounded-lg"
                />
              </div>

              {viewingScreenshot.items.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {viewingScreenshot.items.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setViewingScreenshot((prev) =>
                          prev ? { ...prev, activeIndex: idx } : prev
                        )
                      }
                      className={`shrink-0 overflow-hidden rounded-lg border-2 p-0.5 transition-all ${
                        idx === viewingScreenshot.activeIndex
                          ? "border-teal-600 ring-2 ring-teal-200"
                          : "border-slate-200 opacity-75 hover:opacity-100"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/collections/${viewingScreenshot.collectionId}/screenshot?screenshotId=${encodeURIComponent(item.id)}&v=${viewingScreenshot.version}`}
                        alt={item.fileName}
                        className="h-14 w-14 object-cover rounded"
                      />
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`${imgUrl}&download=1`}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                  <button
                    type="button"
                    disabled={uploadingCollectionId === viewingScreenshot.collectionId}
                    onClick={() => {
                      setQuickUploadTarget({
                        collectionId: viewingScreenshot.collectionId,
                        replaceId: activeItem.id,
                      });
                      quickUploadInputRef.current?.click();
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Replace This
                  </button>
                  <button
                    type="button"
                    disabled={uploadingCollectionId === viewingScreenshot.collectionId}
                    onClick={() => {
                      setQuickUploadTarget({
                        collectionId: viewingScreenshot.collectionId,
                      });
                      quickUploadInputRef.current?.click();
                    }}
                    className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {uploadingCollectionId === viewingScreenshot.collectionId
                      ? "Uploading..."
                      : "Add More"}
                  </button>
                </div>
                {viewingScreenshot.items.length > 1 && (
                  <button
                    type="button"
                    disabled={deletingScreenshot}
                    onClick={() =>
                      handleDeleteScreenshot(viewingScreenshot.collectionId, activeItem.id)
                    }
                    className="px-3.5 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {deletingScreenshot ? "Deleting..." : "Remove This"}
                  </button>
                )}
              </div>
            </div>
          </Modal>
        );
      })()}

      {reversingId && (
        <ConfirmDialog
          title="Reverse Receipt"
          description="Reversing restores the unpaid balance on the linked bill. Enter a mandatory audit reason below."
          confirmLabel="Confirm Reversal"
          confirmVariant="danger"
          onConfirm={() => {
            if (reversalReason.trim().length >= 3) {
              void handleReverse(reversingId);
            }
          }}
          onCancel={() => {
            setReversingId(null);
            setReversalReason("");
          }}
        >
          <input
            type="text"
            value={reversalReason}
            onChange={(e) => setReversalReason(e.target.value)}
            placeholder="e.g., Cheque bounced / Wrong unit selected"
            className="w-full min-h-10 px-3 py-2 rounded-lg border border-[#E5EAF0] text-sm text-[#172033] focus:outline-none focus:ring-2 focus:ring-[#16856B]"
          />
          {reversalReason.trim().length < 3 && (
            <p className="text-[11px] text-[#718096]">Minimum 3 characters required.</p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
