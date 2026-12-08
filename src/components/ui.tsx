"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

type AccentTone = "slate" | "teal" | "emerald" | "amber" | "rose" | "indigo";

const TONE_STYLES: Record<
  AccentTone,
  { bar: string; badge: string; iconWrap: string; value: string; dot: string; glow: string }
> = {
  slate: {
    bar: "bg-gradient-to-r from-slate-700 to-slate-900",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    iconWrap: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/70",
    value: "text-slate-900",
    dot: "bg-slate-500",
    glow: "from-slate-500/8",
  },
  teal: {
    bar: "bg-gradient-to-r from-teal-500 to-teal-700",
    badge: "bg-teal-50 text-teal-800 border-teal-200",
    iconWrap: "bg-teal-50 text-teal-700 ring-1 ring-teal-200/70",
    value: "text-teal-800",
    dot: "bg-teal-500",
    glow: "from-teal-500/10",
  },
  emerald: {
    bar: "bg-gradient-to-r from-emerald-500 to-emerald-700",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    iconWrap: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70",
    value: "text-emerald-700",
    dot: "bg-emerald-500",
    glow: "from-emerald-500/10",
  },
  amber: {
    bar: "bg-gradient-to-r from-amber-400 to-amber-600",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    iconWrap: "bg-amber-50 text-amber-700 ring-1 ring-amber-200/70",
    value: "text-amber-700",
    dot: "bg-amber-500",
    glow: "from-amber-500/10",
  },
  rose: {
    bar: "bg-gradient-to-r from-rose-500 to-rose-700",
    badge: "bg-rose-50 text-rose-800 border-rose-200",
    iconWrap: "bg-rose-50 text-rose-700 ring-1 ring-rose-200/70",
    value: "text-rose-700",
    dot: "bg-rose-500",
    glow: "from-rose-500/10",
  },
  indigo: {
    bar: "bg-gradient-to-r from-indigo-500 to-indigo-700",
    badge: "bg-indigo-50 text-indigo-800 border-indigo-200",
    iconWrap: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70",
    value: "text-indigo-700",
    dot: "bg-indigo-500",
    glow: "from-indigo-500/10",
  },
};

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1.5">
        {eyebrow ? (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-200/80 bg-teal-50/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-teal-800">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
            {eyebrow}
          </div>
        ) : null}
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">
          {title}
        </h1>
        {description ? (
          <p className="max-w-2xl text-xs sm:text-sm text-slate-500 leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">{actions}</div>
      ) : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "slate",
  progressPct,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  tone?: AccentTone;
  progressPct?: number;
}) {
  const styles = TONE_STYLES[tone];
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300/90 hover:shadow-md">
      <div className={`absolute inset-x-0 top-0 h-1 ${styles.bar}`} />
      <div
        className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br ${styles.glow} to-transparent opacity-80 transition-transform duration-300 group-hover:scale-125`}
      />
      <div className="relative flex items-start justify-between gap-3 pt-0.5">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {label}
          </p>
          <p
            className={`mt-1.5 font-display text-2xl font-extrabold tracking-tight tabular-nums ${styles.value}`}
          >
            {value}
          </p>
          {hint ? (
            <p className="mt-1 text-xs text-slate-500 leading-snug">{hint}</p>
          ) : null}
          {typeof progressPct === "number" ? (
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${styles.bar} transition-all duration-500`}
                style={{ width: `${Math.max(2, Math.min(100, progressPct))}%` }}
              />
            </div>
          ) : null}
        </div>
        {icon ? (
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${styles.iconWrap}`}
          >
            {icon}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className = "",
  noPadding = false,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  noPadding?: boolean;
}) {
  return (
    <section
      className={`overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${className}`}
    >
      {title || action ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-slate-50/90 via-white to-slate-50/50 px-5 py-3.5">
          <div>
            {title ? (
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                {title}
              </h2>
            ) : null}
            {subtitle ? (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            ) : null}
          </div>
          {action ? <div className="flex items-center gap-2">{action}</div> : null}
        </div>
      ) : null}
      <div className={noPadding ? "" : "p-5"}>{children}</div>
    </section>
  );
}

export function StatusBadge({
  label,
  tone = "slate",
  dot = false,
}: {
  label: string;
  tone?: AccentTone;
  dot?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 ${TONE_STYLES[tone].badge}`}
    >
      {dot ? <span className={`h-1.5 w-1.5 rounded-full ${TONE_STYLES[tone].dot}`} /> : null}
      {label}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-12 text-center">
      {icon ? (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-teal-700 shadow-xs ring-1 ring-slate-200/80">
          {icon}
        </div>
      ) : null}
      <p className="font-display text-sm font-bold text-slate-800">{title}</p>
      {description ? (
        <p className="mt-1 max-w-md text-xs text-slate-500 leading-relaxed">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = "max-w-lg",
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-modal-in w-full ${maxWidth} max-h-[92vh] overflow-y-auto rounded-t-2xl border border-slate-200/90 bg-white shadow-2xl sm:rounded-2xl`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">{title}</h3>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
