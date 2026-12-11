"use client";

import {
  useEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import Link from "next/link";
import { ChevronRight, X } from "lucide-react";

export type AccentTone =
  | "slate"
  | "teal"
  | "emerald"
  | "amber"
  | "rose"
  | "indigo";

const TONE_STYLES: Record<
  AccentTone,
  { bar: string; badge: string; iconWrap: string; value: string; dot: string }
> = {
  slate: {
    bar: "bg-[#64748B]",
    badge: "bg-[#F5F7FA] text-[#172033] border-[#E5EAF0]",
    iconWrap: "bg-[#F5F7FA] text-[#64748B] border border-[#E5EAF0]",
    value: "text-[#172033]",
    dot: "bg-[#64748B]",
  },
  teal: {
    bar: "bg-[#16856B]",
    badge: "bg-[#16856B]/10 text-[#16856B] border-[#16856B]/25",
    iconWrap: "bg-[#16856B]/10 text-[#16856B] border border-[#16856B]/20",
    value: "text-[#172033]",
    dot: "bg-[#16856B]",
  },
  emerald: {
    bar: "bg-[#16A36A]",
    badge: "bg-[#16A36A]/10 text-[#128053] border-[#16A36A]/25",
    iconWrap: "bg-[#16A36A]/10 text-[#16A36A] border border-[#16A36A]/20",
    value: "text-[#128053]",
    dot: "bg-[#16A36A]",
  },
  amber: {
    bar: "bg-[#E5A13A]",
    badge: "bg-[#E5A13A]/15 text-[#9A6310] border-[#E5A13A]/35",
    iconWrap: "bg-[#E5A13A]/15 text-[#B57514] border border-[#E5A13A]/25",
    value: "text-[#9A6310]",
    dot: "bg-[#E5A13A]",
  },
  rose: {
    bar: "bg-[#DC5252]",
    badge: "bg-[#DC5252]/10 text-[#B83737] border-[#DC5252]/25",
    iconWrap: "bg-[#DC5252]/10 text-[#DC5252] border border-[#DC5252]/20",
    value: "text-[#B83737]",
    dot: "bg-[#DC5252]",
  },
  indigo: {
    bar: "bg-[#101B2D]",
    badge: "bg-[#101B2D]/8 text-[#101B2D] border-[#101B2D]/20",
    iconWrap: "bg-[#101B2D]/8 text-[#101B2D] border border-[#101B2D]/15",
    value: "text-[#101B2D]",
    dot: "bg-[#101B2D]",
  },
};

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <span key={`${item.label}-${idx}`} className="inline-flex items-center gap-1">
            {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-[#718096]/70" />}
            {item.href && !isLast ? (
              <Link
                href={item.href}
                className="font-medium text-[#718096] hover:text-[#172033] transition-colors"
              >
                {item.label}
              </Link>
            ) : (
              <span
                className={isLast ? "font-semibold text-[#172033]" : "text-[#718096]"}
                aria-current={isLast ? "page" : undefined}
              >
                {item.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  breadcrumbs,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  breadcrumbs?: BreadcrumbItem[];
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-[#E5EAF0] pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="space-y-1.5 min-w-0">
        {breadcrumbs && breadcrumbs.length > 0 ? <Breadcrumbs items={breadcrumbs} /> : null}
        {eyebrow ? (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#16856B]/20 bg-[#16856B]/8 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#16856B]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#16856B]" />
            {eyebrow}
          </div>
        ) : null}
        <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#172033] break-words">
          {title}
        </h1>
        {description ? (
          <p className="max-w-2xl text-xs sm:text-sm text-[#718096] leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">{actions}</div>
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
    <div className="group relative overflow-hidden rounded-xl border border-[#E5EAF0] bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(16,27,45,0.04)] transition-all duration-150 hover:border-[#CBD5E1] hover:shadow-[0_4px_12px_-4px_rgba(16,27,45,0.08)]">
      <div className={`absolute inset-x-0 top-0 h-[3px] ${styles.bar}`} />
      <div className="flex items-start justify-between gap-3 pt-0.5">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#718096] truncate">
            {label}
          </p>
          <p
            className={`mt-1.5 font-display text-xl sm:text-2xl font-bold tracking-tight tabular-nums break-words ${styles.value}`}
          >
            {value}
          </p>
          {hint ? (
            <p className="mt-1 text-xs text-[#718096] leading-snug">{hint}</p>
          ) : null}
          {typeof progressPct === "number" ? (
            <div
              className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F5F7FA]"
              role="progressbar"
              aria-valuenow={Math.max(0, Math.min(100, progressPct))}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full rounded-full ${styles.bar} transition-all duration-300`}
                style={{ width: `${Math.max(2, Math.min(100, progressPct))}%` }}
              />
            </div>
          ) : null}
        </div>
        {icon ? (
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${styles.iconWrap}`}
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
      className={`overflow-hidden rounded-xl border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(16,27,45,0.04)] ${className}`}
    >
      {title || action ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EAF0] bg-[#FFFFFF] px-4 sm:px-5 py-3.5">
          <div className="min-w-0">
            {title ? (
              <h2 className="font-display text-sm font-bold tracking-tight text-[#172033]">
                {title}
              </h2>
            ) : null}
            {subtitle ? (
              <p className="mt-0.5 text-xs text-[#718096] leading-snug">{subtitle}</p>
            ) : null}
          </div>
          {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
        </div>
      ) : null}
      <div className={noPadding ? "" : "p-4 sm:p-5"}>{children}</div>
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

type ButtonVariant = "primary" | "dark" | "secondary" | "danger" | "ghost";
type ButtonSize = "sm" | "md" | "lg";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[#16856B] text-white hover:bg-[#126d57] active:bg-[#0f5c49] shadow-[0_1px_2px_rgba(22,133,107,0.25)]",
  dark:
    "bg-[#101B2D] text-white hover:bg-[#1a2b46] active:bg-[#0b1320] shadow-[0_1px_2px_rgba(16,27,45,0.2)]",
  secondary:
    "bg-white text-[#172033] border border-[#E5EAF0] hover:bg-[#F5F7FA] hover:border-[#CBD5E1]",
  danger:
    "bg-[#DC5252] text-white hover:bg-[#c54141] active:bg-[#b03434] shadow-[0_1px_2px_rgba(220,82,82,0.25)]",
  ghost:
    "bg-transparent text-[#64748B] hover:bg-[#F5F7FA] hover:text-[#172033]",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
  md: "h-10 px-4 text-xs sm:text-sm rounded-lg gap-2",
  lg: "h-11 px-5 text-sm rounded-xl gap-2",
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center font-semibold transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none active:scale-[0.99] ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Input({
  label,
  error,
  className = "",
  id,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string | null;
}) {
  return (
    <div className="space-y-1.5">
      {label ? (
        <label
          htmlFor={id}
          className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#718096]"
        >
          {label}
        </label>
      ) : null}
      <input
        id={id}
        {...props}
        className={`w-full rounded-lg border border-[#E5EAF0] bg-white px-3 py-2.5 text-sm text-[#172033] placeholder:text-[#718096]/70 focus:border-[#16856B] focus:outline-none focus:ring-2 focus:ring-[#16856B]/20 disabled:bg-[#F5F7FA] disabled:opacity-70 ${className}`}
      />
      {error ? <p className="text-xs text-[#DC5252]">{error}</p> : null}
    </div>
  );
}

export function Select({
  label,
  error,
  className = "",
  id,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  error?: string | null;
}) {
  return (
    <div className="space-y-1.5">
      {label ? (
        <label
          htmlFor={id}
          className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#718096]"
        >
          {label}
        </label>
      ) : null}
      <select
        id={id}
        {...props}
        className={`w-full rounded-lg border border-[#E5EAF0] bg-white px-3 py-2.5 text-sm font-medium text-[#172033] focus:border-[#16856B] focus:outline-none focus:ring-2 focus:ring-[#16856B]/20 disabled:bg-[#F5F7FA] disabled:opacity-70 ${className}`}
      >
        {children}
      </select>
      {error ? <p className="text-xs text-[#DC5252]">{error}</p> : null}
    </div>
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
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E5EAF0] bg-[#F5F7FA]/60 px-6 py-10 text-center">
      {icon ? (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#E5EAF0] bg-white text-[#16856B] shadow-xs">
          {icon}
        </div>
      ) : null}
      <p className="font-display text-sm font-bold text-[#172033]">{title}</p>
      {description ? (
        <p className="mt-1 max-w-md text-xs text-[#718096] leading-relaxed">{description}</p>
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#101B2D]/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-modal-in w-full ${maxWidth} max-h-[92vh] overflow-y-auto rounded-t-2xl border border-[#E5EAF0] bg-white shadow-2xl sm:rounded-xl`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[#E5EAF0] bg-white px-5 py-4">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#172033]">{title}</h3>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-[#718096]">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#718096] transition-colors hover:bg-[#F5F7FA] hover:text-[#172033]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "danger",
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: ButtonVariant;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal title={title} onClose={() => (busy ? null : onCancel())} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-[#718096] leading-relaxed">{description}</p>
        {children}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Please wait..." : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
