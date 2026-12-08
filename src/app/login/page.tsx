"use client";

import { useState } from "react";
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Shield,
  Sparkles,
} from "lucide-react";

const PORTFOLIO_BUILDINGS = [
  "RYHAN SQUARE A BLOCK",
  "RYHAN SQUARE B BLOCK",
  "RYHAN SQUARE C BLOCK",
  "LONDON HOUSE 3",
  "KAILASHA",
];

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("error");
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const nextParam =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next") || "/dashboard"
          : "/dashboard";

      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          next: nextParam,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign-in failed");
        setLoading(false);
        return;
      }
      window.location.assign(data.redirectTo || "/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      {/* Ambient architectural lighting */}
      <div className="pointer-events-none absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-teal-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 right-1/4 h-96 w-96 rounded-full bg-emerald-500/15 blur-3xl" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      />

      <div className="animate-fade-up relative w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 overflow-hidden rounded-3xl border border-slate-800/90 bg-slate-900/90 shadow-[0_25px_70px_-15px_rgba(0,0,0,0.7)] backdrop-blur-xl">
        {/* Left Portfolio Overview Panel */}
        <div className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950/90 p-8 text-slate-100 border-r border-slate-800/90">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-teal-300">
              <Shield className="w-3.5 h-3.5" />
              Operations Portal
            </div>
            <h2 className="font-display mt-5 text-2xl font-extrabold tracking-tight text-white">
              Building Billing &amp; Collections
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Unified electricity metering, maintenance billing, payment verification, and INR executive reporting.
            </p>

            <div className="mt-6">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-teal-300/80 mb-2.5 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" />
                Managed Properties ({PORTFOLIO_BUILDINGS.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PORTFOLIO_BUILDINGS.map((b) => (
                  <span
                    key={b}
                    className="rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 py-1 text-[10px] font-semibold tracking-wide text-slate-200"
                  >
                    {b}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 my-6 pt-6 border-t border-slate-800/80">
            {[
              "Instant bill generation with free-unit slabs & PNG sharing",
              "Mandatory payment screenshots for UPI, Bank & Cheque",
              "Real-time collector ledger & 8-sheet Excel analytics",
            ].map((point) => (
              <div key={point} className="flex items-start gap-2.5 text-xs text-slate-300">
                <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                <span>{point}</span>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-slate-400 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Currency: INR (₹) • Timezone: Asia/Kolkata
          </p>
        </div>

        {/* Right Sign-In Form */}
        <div className="lg:col-span-7 bg-white p-6 sm:p-10 flex flex-col justify-center">
          <div className="flex items-center gap-3.5 mb-7">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-500 to-teal-700 text-white flex items-center justify-center shadow-[0_6px_20px_-4px_rgba(15,118,110,0.45)]">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
                Staff Sign In
              </h1>
              <p className="text-xs text-slate-500">
                Access your assigned billing &amp; collection workspace
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {error}
            </div>
          )}

          <form
            action="/api/auth/login"
            method="POST"
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="email"
                  name="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@building.local"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 transition-shadow"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 transition-shadow"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-2.5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 rounded-xl bg-gradient-to-r from-teal-700 to-teal-600 hover:from-teal-800 hover:to-teal-700 active:scale-[0.99] disabled:opacity-60 text-white font-semibold text-sm shadow-[0_6px_18px_-4px_rgba(15,118,110,0.45)] transition-all"
            >
              {loading ? "Signing in..." : "Sign In to Workspace"}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 lg:hidden">
            <span>5 Buildings • INR Portfolio</span>
            <span>Asia/Kolkata</span>
          </div>
        </div>
      </div>
    </div>
  );
}
