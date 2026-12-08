"use client";

import { FileText, PlusCircle } from "lucide-react";
import { PageHeader } from "@/components/ui";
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
      <PageHeader
        eyebrow="Billing Workspace"
        title={activeTab === "generate" ? "Generate Monthly Bill" : "Generated Bills Register"}
        description="Issue single-tap maintenance & electricity bills, inspect slabs, and share WhatsApp PNG or A4 PDF invoices."
        actions={
          <div className="rounded-2xl border border-slate-200 bg-white p-1 grid grid-cols-2 gap-1 shadow-xs">
            <button
              type="button"
              onClick={() => setActiveTab("generate")}
              className={`py-2 px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                activeTab === "generate"
                  ? "bg-teal-700 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Generate
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`py-2 px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                activeTab === "all"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              All Bills
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  activeTab === "all"
                    ? "bg-slate-700 text-slate-100"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {activeCount}
              </span>
            </button>
          </div>
        }
      />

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
