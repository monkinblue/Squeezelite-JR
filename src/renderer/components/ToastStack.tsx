import React from 'react';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = useApp();

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed right-5 bottom-[104px] z-50 flex max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => {
        const toneClasses =
          toast.tone === 'success'
            ? 'border-emerald-500/35 bg-[#121a16]/95 text-emerald-100'
            : toast.tone === 'error'
              ? 'border-rose-500/40 bg-[#1c1114]/95 text-rose-100'
              : toast.tone === 'warning'
                ? 'border-amber-500/35 bg-[#1c1810]/95 text-amber-100'
                : 'border-white/12 bg-[#16161b]/95 text-zinc-100';

        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'error'
              ? AlertCircle
              : toast.tone === 'warning'
                ? TriangleAlert
                : Info;

        const iconColor =
          toast.tone === 'success'
            ? 'text-emerald-400'
            : toast.tone === 'error'
              ? 'text-rose-400'
              : toast.tone === 'warning'
                ? 'text-amber-400'
                : 'text-sky-400';

        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-md transition-all ${toneClasses}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold leading-snug">{toast.title}</p>
              {toast.detail ? (
                <p className="mt-0.5 text-[11px] leading-snug text-zinc-300/85">{toast.detail}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label={`Dismiss notification: ${toast.title}`}
              className="rounded-md p-0.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default ToastStack;
