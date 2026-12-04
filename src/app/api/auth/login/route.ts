import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return NextResponse.json(
      { error: "Supabase environment variables are not configured" },
      { status: 503 }
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  let email = "";
  let password = "";
  let nextPath = "/dashboard";
  const isJson = contentType.includes("application/json");

  if (isJson) {
    const body = (await request.json()) as { email?: string; password?: string; next?: string };
    email = (body.email ?? "").trim();
    password = body.password ?? "";
    if (body.next && body.next.startsWith("/")) nextPath = body.next;
  } else {
    const form = await request.formData();
    email = String(form.get("email") ?? "").trim();
    password = String(form.get("password") ?? "");
    const nextField = String(form.get("next") ?? "");
    if (nextField.startsWith("/")) nextPath = nextField;
  }

  const isHttps = request.nextUrl.protocol === "https:";
  const pendingCookies: Array<{
    name: string;
    value: string;
    options?: Record<string, unknown>;
  }> = [];

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          pendingCookies.push({
            name,
            value,
            options: {
              ...options,
              secure: isHttps,
            },
          });
        });
      },
    },
  });

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data.user) {
    const message = error?.message || "Invalid email or password";
    if (isJson) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    const failUrl = new URL("/login", request.url);
    failUrl.searchParams.set("error", message);
    return NextResponse.redirect(failUrl, 303);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", data.user.id)
    .single();

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    const message = "Your staff profile is inactive or missing.";
    if (isJson) {
      return NextResponse.json({ error: message }, { status: 403 });
    }
    const failUrl = new URL("/login", request.url);
    failUrl.searchParams.set("error", message);
    return NextResponse.redirect(failUrl, 303);
  }

  const target =
    nextPath === "/" || nextPath === "/dashboard"
      ? profile.role === "collector"
        ? "/collect"
        : "/dashboard"
      : nextPath;

  const response = isJson
    ? NextResponse.json({ ok: true, redirectTo: target })
    : NextResponse.redirect(new URL(target, request.url), 303);

  for (const c of pendingCookies) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    response.cookies.set(c.name, c.value, c.options as any);
  }

  return response;
}
