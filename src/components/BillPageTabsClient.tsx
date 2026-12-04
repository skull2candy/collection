"use client";

import { useState } from "react";
import { FileText, PlusCircle } from "lucide-react";
import { BillGeneratorClient } from "@/components/BillGeneratorClient";
import { BillsListClient, type GeneratedBillListItem } from "@/components/BillsListClient";

export function BillPageTabsClient({
  buildings,
  units,
  bills,
  initialUnitId,
  initialTab = "generate",
}: {
  buildings: Array<{ id: string; name: string; code: string }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  units: any[];
  bills: GeneratedBillListItem[];
  initialUnitId?: string;
  initialTab?: "generate" | "all";
}) {
  const [activeTab, setActiveTab] = useState<"generate" | "all">(initialTab);
  const activeCount = bills.filter((b) => b.status !== "void").length;

  return (
    <div className="space-y-5">
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-2 grid grid-cols-2 gap-2 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab("generate")}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
            activeTab === "generate"
              ? "bg-sky-600 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <PlusCircle className="w-4 h-4" />
          Generate Bill
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("all")}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
            activeTab === "all"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <FileText className="w-4 h-4" />
          All Generated Bills ({activeCount})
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
