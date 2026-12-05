"use client";

import { FileText, PlusCircle } from "lucide-react";
import { BillGeneratorClient } from "@/components/BillGeneratorClient";
import { BillsListClient, type GeneratedBillListItem } from "@/components/BillsListClient";
import { usePersistedState } from "@/lib/hooks/usePersistedState";

export function BillPageTabsClient({
  buildings,
  units,
  bills,
  initialUnitId,
  explicitTab,
  initialTab = "generate",
}: {
  buildings: Array<{ id: string; name: string; code: string }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  units: any[];
  bills: GeneratedBillListItem[];
  initialUnitId?: string;
  explicitTab?: "generate" | "all";
  initialTab?: "generate" | "all";
}) {
  const [activeTab, setActiveTab] = usePersistedState<"generate" | "all">(
    "bill_page_tab",
    initialTab,
    explicitTab
  );
  const activeCount = bills.filter((b) => b.status !== "void").length;

  return (
    <div className="space-y-6">
      <div className="max-w-xl mx-auto rounded-2xl border border-slate-200 bg-white p-1.5 grid grid-cols-2 gap-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveTab("generate")}
          className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
            activeTab === "generate"
              ? "bg-teal-700 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <PlusCircle className="w-4 h-4" />
          Generate Bill
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("all")}
          className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
            activeTab === "all"
              ? "bg-slate-900 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <FileText className="w-4 h-4" />
          All Generated Bills
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
              activeTab === "all"
                ? "bg-slate-700 text-slate-100"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            {activeCount}
          </span>
        </button>
      </div>

      {activeTab === "generate" ? (
        <BillGeneratorClient
          buildings={buildings}
          units={units}
          initialUnitId={initialUnitId}
        />
      ) : (
        <BillsListClient buildings={buildings} bills={bills} />
      )}
    </div>
  );
}
