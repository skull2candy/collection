import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { parseNovemberWorkbooks, type WorkbookFileInput } from "@/lib/excel/novemberImporter";

const SAMPLE_FILES = [
  "54 A Kailasha Electricity.xlsx",
  "Ryhan Square C Block.xlsx",
  "Square A Maintenance.xlsx",
  "London 3.xlsx",
];

export async function POST(request: Request) {
  const auth = await requireApiAuth(["admin", "billing_staff"]);
  if (!auth.ok) return auth.response;

  try {
    const contentType = request.headers.get("content-type") ?? "";
    const inputs: WorkbookFileInput[] = [];
    let billingPeriod = "2026-11";

    if (contentType.includes("application/json")) {
      const body = (await request.json()) as {
        useSampleWorkbooks?: boolean;
        billingPeriod?: string;
      };
      if (body.billingPeriod) billingPeriod = body.billingPeriod;
      if (body.useSampleWorkbooks) {
        const dir = path.resolve(process.cwd(), "sample-workbooks");
        for (const name of SAMPLE_FILES) {
          const buffer = await readFile(path.join(dir, name));
          inputs.push({ fileName: name, buffer });
        }
      }
    } else {
      const formData = await request.formData();
      const periodField = formData.get("billingPeriod");
      if (typeof periodField === "string" && periodField) {
        billingPeriod = periodField;
      }
      const files = formData.getAll("files");
      for (const item of files) {
        if (item instanceof File) {
          const buffer = await item.arrayBuffer();
          inputs.push({ fileName: item.name, buffer });
        }
      }
    }

    if (inputs.length === 0) {
      return NextResponse.json(
        { error: "Please upload at least one Excel workbook (.xlsx)." },
        { status: 400 }
      );
    }

    const preview = await parseNovemberWorkbooks(inputs, billingPeriod);
    return NextResponse.json({ preview });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse workbooks";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
