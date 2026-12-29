"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { DoseView } from "@/lib/services/doses";
import { formatWibLongDate } from "@/lib/time";
import { api } from "@/lib/client/api";
import { DoseCard } from "@/components/DoseCard";
import { NotificationSetup } from "@/components/NotificationSetup";
import { DueAlarm } from "@/components/DueAlarm";
import { Alert, Button, Card, PageHeader, Spinner } from "@/components/ui";
import { IconAlert, IconPlus } from "@/components/icons";

interface TodayData {
  date: string;
  doses: DoseView[];
  lowStock: { id: string; name: string; stock: number | null; unit: string; daysLeft: number | null }[];
}

export default function TodayPage() {
  const [data, setData] = useState<TodayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api<TodayData>("/api/today");
    if (res.ok) {
      setData(res.data);
      setError(null);
    } else setError(res.error.message);
  }, []);

  useEffect(() => {
    load();
    // Refresh every minute so "missed" status and due highlights stay current.
    const t = setInterval(load, 60_000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  if (error && !data) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;

  const total = data.doses.length;
  const taken = data.doses.filter((d) => d.status === "taken").length;
  const open = data.doses.filter((d) => d.status === "pending" || d.status === "snoozed");
  const done = data.doses.filter((d) => !(d.status === "pending" || d.status === "snoozed"));

  return (
    <>
      <PageHeader title="Hari Ini" subtitle={formatWibLongDate(data.date)} />

      <section className="mb-4 rounded-2xl bg-brand-700 p-4 text-white shadow-sm" aria-label="Ringkasan dosis hari ini">
        <p className="text-sm font-semibold text-brand-100">Dosis hari ini</p>
        <p className="mt-1 text-3xl font-bold">
          {taken} <span className="text-xl font-semibold text-brand-100">dari {total} diminum</span>
        </p>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-brand-900/50" role="progressbar"
          aria-valuemin={0} aria-valuemax={total} aria-valuenow={taken} aria-label="Progres dosis hari ini">
          <div className="h-full rounded-full bg-white" style={{ width: total ? `${(taken / total) * 100}%` : "0%" }} />
        </div>
      </section>

      <div className="mb-4 space-y-3">
        <NotificationSetup compact />
        <DueAlarm doses={data.doses} onChange={(m) => { if (m) setToast(m); load(); }} />
        {data.lowStock.map((m) => (
          <Alert key={m.id} tone="warning" icon={<IconAlert className="h-5 w-5" />} title={`Stok ${m.name} hampir habis`}>
            Sisa {m.stock} {m.unit}
            {m.daysLeft !== null ? ` (cukup untuk ±${m.daysLeft} hari)` : ""}. Segera tebus ulang resep.
          </Alert>
        ))}
      </div>

      {total === 0 ? (
        <Card className="text-center">
          <p className="text-lg font-semibold">Belum ada jadwal obat hari ini</p>
          <p className="mt-1 text-slate-600">Tambahkan obat beserta jam minumnya untuk mulai menerima pengingat.</p>
          <Link href="/obat/baru" className="mt-4 inline-flex">
            <Button><IconPlus className="h-5 w-5" /> Tambah obat</Button>
          </Link>
        </Card>
      ) : (
        <div className="space-y-6">
          {open.length > 0 && (
            <section aria-labelledby="h-open" className="space-y-3">
              <h2 id="h-open" className="text-lg font-bold">Perlu dicatat ({open.length})</h2>
              {open.map((d) => <DoseCard key={d.id} dose={d} onChange={(m) => { if (m) setToast(m); load(); }} />)}
            </section>
          )}
          {done.length > 0 && (
            <section aria-labelledby="h-done" className="space-y-3">
              <h2 id="h-done" className="text-lg font-bold">Selesai ({done.length})</h2>
              {done.map((d) => <DoseCard key={d.id} dose={d} onChange={(m) => { if (m) setToast(m); load(); }} />)}
            </section>
          )}
        </div>
      )}

      {toast && (
        <div role="status" className="fixed inset-x-4 bottom-24 z-40 mx-auto max-w-md rounded-xl bg-slate-900 px-4 py-3 text-center font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </>
  );
}
