import { IconAlert, IconCheck, IconClock, IconSkip } from "./icons";

/** Dose status shown with color AND icon AND text (never color alone). */
const STATUS: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  pending: { label: "Menunggu", className: "bg-slate-100 text-slate-700 border-slate-300", icon: <IconClock className="h-4 w-4" /> },
  snoozed: { label: "Ditunda", className: "bg-amber-50 text-amber-900 border-amber-300", icon: <IconClock className="h-4 w-4" /> },
  taken: { label: "Diminum", className: "bg-emerald-50 text-emerald-900 border-emerald-300", icon: <IconCheck className="h-4 w-4" /> },
  skipped: { label: "Dilewati", className: "bg-slate-100 text-slate-700 border-slate-300", icon: <IconSkip className="h-4 w-4" /> },
  missed: { label: "Terlewat", className: "bg-rose-50 text-rose-900 border-rose-300", icon: <IconAlert className="h-4 w-4" /> },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.pending;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm font-semibold ${s.className}`}>
      {s.icon}
      {s.label}
    </span>
  );
}

export const STATUS_LABELS = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label]));
