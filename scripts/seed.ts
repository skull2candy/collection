import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { parseNovemberWorkbooks } from "../src/lib/excel/novemberImporter";
import { confirmImportBatch } from "../src/lib/services/importService";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const envText = readFileSync(envPath, "utf8");
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const STAFF_ACCOUNTS = [
  { email: "admin@building.local", password: "Password@123", fullName: "Building Admin", role: "admin" },
  { email: "billing@building.local", password: "Password@123", fullName: "Billing Staff", role: "billing_staff" },
  { email: "collector@building.local", password: "Password@123", fullName: "Field Collector", role: "collector" },
];

async function main() {
  const { data: existing, error: listErr } = await admin.auth.admin.listUsers();
  if (listErr) throw listErr;

  let adminId = "";
  for (const s of STAFF_ACCOUNTS) {
    let user = existing.users.find((u) => u.email === s.email);
    if (!user) {
      const { data, error } = await admin.auth.admin.createUser({
        email: s.email,
        password: s.password,
        email_confirm: true,
        user_metadata: { full_name: s.fullName },
      });
      if (error || !data.user) throw error;
      user = data.user;
    }
    const { error: pErr } = await admin.from("profiles").upsert({
      id: user.id,
      email: s.email,
      full_name: s.fullName,
      role: s.role,
      is_active: true,
    });
    if (pErr) throw pErr;
    if (s.role === "admin") adminId = user.id;
    console.log(`Staff ready: ${s.email} (${s.role})`);
  }

  const sampleDir = path.resolve(process.cwd(), "sample-workbooks");
  const files = [
    "54 A Kailasha Electricity.xlsx",
    "Ryhan Square C Block.xlsx",
    "Square A Maintenance.xlsx",
    "London 3.xlsx",
  ].map((name) => ({
    fileName: name,
    buffer: readFileSync(path.join(sampleDir, name)),
  }));

  const preview = await parseNovemberWorkbooks(files, "2026-11");
  console.log("Parsed reconciliation:", preview.reconciliation);

  const result = await confirmImportBatch(admin, preview, adminId);
  console.log("Supabase import result:", result);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
