import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import {
  isScreenshotDbConfigured,
  listScreenshotsMapByCollectionIds,
} from "@/lib/db/screenshotDb";
import { normalizeWhatsAppNumber } from "@/lib/whatsapp";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  const [
    { data: unit, error: uErr },
    { data: bills },
    { data: openingBalances },
    { data: collections },
  ] = await Promise.all([
    auth.supabase
      .from("units")
      .select(
        `
        *,
        building:buildings(*),
        billing_setup:unit_billing_setups(*),
        occupancies:unit_occupancies(
          *,
          contact:contacts(*)
        )
      `
      )
      .eq("id", id)
      .single(),
    auth.supabase
      .from("bills")
      .select("*")
      .eq("unit_id", id)
      .order("billing_period", { ascending: false }),
    auth.supabase
      .from("opening_balances")
      .select("*")
      .eq("unit_id", id)
      .order("source_period", { ascending: false }),
    auth.supabase
      .from("collections")
      .select("*, allocations:collection_allocations(*)")
      .eq("unit_id", id)
      .order("collection_date", { ascending: false }),
  ]);

  if (uErr || !unit) {
    return NextResponse.json({ error: "Unit not found" }, { status: 404 });
  }

  const cols = collections ?? [];
  let screenshotsMap: Record<string, unknown[]> = {};
  if (isScreenshotDbConfigured() && cols.length > 0) {
    try {
      screenshotsMap = await listScreenshotsMapByCollectionIds(
        cols.map((c) => c.id)
      );
    } catch {
      screenshotsMap = {};
    }
  }

  return NextResponse.json({
    unit,
    bills: bills ?? [],
    openingBalances: openingBalances ?? [],
    collections: cols.map((c) => {
      const list = screenshotsMap[c.id] ?? [];
      return {
        ...c,
        screenshot: list[0] ?? null,
        screenshots: list,
      };
    }),
  });
}

const patchUnitSchema = z.object({
  // Contact WhatsApp update (allowed for all active staff including collectors)
  updateContactPhone: z
    .object({
      contactId: z.string().uuid(),
      whatsappNumber: z.string().trim(),
      fullName: z.string().trim().min(1).optional(),
    })
    .optional(),
  // Unit profile & billing setup updates (admin & billing_staff only)
  unit: z
    .object({
      unit_type: z.enum(["flat", "shop", "combined"]).optional(),
      floor_label: z.string().trim().nullable().optional(),
      is_vacant: z.boolean().optional(),
      meter_number: z.string().trim().nullable().optional(),
      meter_note: z.string().trim().nullable().optional(),
      last_approved_reading: z.number().int().min(0).nullable().optional(),
      notes: z.string().trim().nullable().optional(),
    })
    .optional(),
  billingSetup: z
    .object({
      billing_mode: z.enum(["combined", "maintenance_only", "electricity_only", "waived"]),
      maintenance_eligible: z.boolean(),
      maintenance_rate_paise: z.number().int().min(0),
      electricity_eligible: z.boolean(),
      electricity_rate_paise: z.number().int().min(0),
      free_electricity_units: z.number().int().min(0).default(0),
      electricity_slabs_json: z
        .array(
          z.object({
            upToUnits: z.number().int().positive().nullable(),
            ratePaise: z.number().int().min(0),
          })
        )
        .nullable()
        .optional(),
      due_day: z.number().int().min(1).max(28).nullable().optional(),
      late_penalty_per_day_paise: z.number().int().min(0).optional(),
    })
    .optional(),
  upsertOccupancy: z
    .object({
      role: z.enum(["owner", "tenant"]),
      fullName: z.string().trim().min(1),
      whatsappNumber: z.string().trim().optional(),
      email: z.string().trim().optional(),
      isBillRecipient: z.boolean().default(false),
      startDate: z.string().optional(),
    })
    .optional(),
  setRecipientRole: z.enum(["owner", "tenant"]).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;

  try {
    const body = patchUnitSchema.parse(await request.json());

    if (body.updateContactPhone) {
      const normalized = normalizeWhatsAppNumber(body.updateContactPhone.whatsappNumber);
      if (!normalized && body.updateContactPhone.whatsappNumber !== "") {
        return NextResponse.json(
          { error: "Enter a valid 10-digit Indian mobile number or international WhatsApp number." },
          { status: 400 }
        );
      }

      const updates: Record<string, unknown> = {
        whatsapp_number: normalized,
      };
      if (body.updateContactPhone.fullName) {
        updates.full_name = body.updateContactPhone.fullName;
      }

      const { error } = await auth.supabase
        .from("contacts")
        .update(updates)
        .eq("id", body.updateContactPhone.contactId);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }

    const hasAdminEdits = Boolean(
      body.unit || body.billingSetup || body.upsertOccupancy || body.setRecipientRole
    );
    if (hasAdminEdits && !["admin", "billing_staff"].includes(auth.profile.role)) {
      return NextResponse.json(
        { error: "Forbidden: only admin or billing staff can modify unit billing setup or occupancies" },
        { status: 403 }
      );
    }

    if (body.unit) {
      const { error } = await auth.supabase.from("units").update(body.unit).eq("id", id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (body.billingSetup) {
      const { error } = await auth.supabase.from("unit_billing_setups").upsert(
        {
          unit_id: id,
          ...body.billingSetup,
          updated_by: auth.profile.id,
        },
        { onConflict: "unit_id" }
      );
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (body.upsertOccupancy) {
      const occ = body.upsertOccupancy;
      const wa = occ.whatsappNumber ? normalizeWhatsAppNumber(occ.whatsappNumber) : null;
      if (occ.whatsappNumber && !wa) {
        return NextResponse.json({ error: "Invalid WhatsApp number" }, { status: 400 });
      }

      // Close previous current occupancy of same role if replacing
      await auth.supabase
        .from("unit_occupancies")
        .update({
          is_current: false,
          is_bill_recipient: false,
          end_date: new Date().toISOString().slice(0, 10),
        })
        .eq("unit_id", id)
        .eq("role", occ.role)
        .eq("is_current", true);

      if (occ.isBillRecipient) {
        await auth.supabase
          .from("unit_occupancies")
          .update({ is_bill_recipient: false })
          .eq("unit_id", id)
          .eq("is_current", true);
      }

      const { data: contact, error: cErr } = await auth.supabase
        .from("contacts")
        .insert({
          full_name: occ.fullName,
          whatsapp_number: wa,
          email: occ.email || null,
        })
        .select("id")
        .single();

      if (cErr || !contact) {
        return NextResponse.json({ error: cErr?.message ?? "Failed to create contact" }, { status: 400 });
      }

      const { error: oErr } = await auth.supabase.from("unit_occupancies").insert({
        unit_id: id,
        contact_id: contact.id,
        role: occ.role,
        is_current: true,
        is_bill_recipient: occ.isBillRecipient,
        start_date: occ.startDate || new Date().toISOString().slice(0, 10),
      });
      if (oErr) {
        return NextResponse.json({ error: oErr.message }, { status: 400 });
      }
    }

    if (body.setRecipientRole) {
      await auth.supabase
        .from("unit_occupancies")
        .update({ is_bill_recipient: false })
        .eq("unit_id", id)
        .eq("is_current", true);

      const { error } = await auth.supabase
        .from("unit_occupancies")
        .update({ is_bill_recipient: true })
        .eq("unit_id", id)
        .eq("role", body.setRecipientRole)
        .eq("is_current", true);

      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update unit";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
