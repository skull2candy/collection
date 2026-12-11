"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

type ToastTone = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, "id">) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

const TONE_MAP: Record<
  ToastTone,
  { border: string; iconWrap: string; icon: typeof CheckCircle2 }
> = {
  success: {
    border: "border-[#16A36A]/30",
    iconWrap: "bg-[#16A36A]/10 text-[#16A36A]",
    icon: CheckCircle2,
  },
  error: {
    border: "border-[#DC5252]/30",
    iconWrap: "bg-[#DC5252]/10 text-[#DC5252]",
    icon: XCircle,
  },
  warning: {
    border: "border-[#E5A13A]/40",
    iconWrap: "bg-[#E5A13A]/15 text-[#B57514]",
    icon: AlertTriangle,
  },
  info: {
    border: "border-[#16856B]/30",
    iconWrap: "bg-[#16856B]/10 text-[#16856B]",
    icon: Info,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, "id">) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const value = useMemo(() => ({ pushToast }), [pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="pointer-events-none fixed bottom-20 right-4 left-4 sm:left-auto sm:bottom-5 sm:right-5 z-[60] flex flex-col gap-2 sm:w-96"
      >
        {toasts.map((t) => {
          const style = TONE_MAP[t.tone];
          const Icon = style.icon;
          return (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto animate-modal-in flex items-start gap-3 rounded-xl border ${style.border} bg-white p-3.5 shadow-[0_10px_30px_-8px_rgba(16,27,45,0.18)]`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${style.iconWrap}`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#172033]">{t.title}</p>
                {t.description ? (
                  <p className="mt-0.5 text-[11px] text-[#718096] leading-snug">
                    {t.description}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="rounded-md p-1 text-[#718096] hover:bg-[#F5F7FA] hover:text-[#172033]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
