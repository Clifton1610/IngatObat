"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { AdherenceSummary } from "@/lib/services/adherence";
import { formatWibShortDate } from "@/lib/time";
import { api } from "@/lib/client/api";
import { StatusBadge } from "@/components/StatusBadge";
import { Alert, Button, Card, PageHeader, Spinner } from "@/components/ui";
import { IconDownload, IconFlame } from "@/components/icons";

const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

function tone(v: number | null) {
  if (v === null) return "text-slate-500";
  if (v >= 90) return "text-emerald-800";
  if (v >= 70) return "text-amber-800";
  return "text-rose-800";
}

export default function AdherencePage() {
  const [days, setDays] = useState<7 | 30>(7);
  const [s, setS] = useState<AdherenceSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setS(null);
    api<{ summary: AdherenceSummary }>(`/api/adherence?days=${days}`).then((r) => (r.ok ? setS(r.data.summary) : setError(r.error.message)));
  }, [days]);

  return (
    <>
      <PageHeader title="Kepatuhan" subtitle="Seberapa rutin obat diminum sesuai jadwal" />

      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-200 p-1" role="tablist" aria-label="Rentang waktu">
        {([7, 30] as const).map((d) => (
          <button key={d} role="tab" aria-selected={days === d} onClick={() => setDays(d)}
            className={`min-h-11 rounded-lg font-semibold ${days === d ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>
            {d} hari
          </button>
        ))}
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {!s && !error && <Spinner />}
      {s && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <Card className="p-3 text-center">
              <p className="text-xs font-semibold text-slate-500">7 hari</p>
              <p className={`text-2xl font-bold ${tone(s.last7.percent)}`}>{pct(s.last7.percent)}</p>
            </Card>
            <Card className="p-3 text-center">
              <p className="text-xs font-semibold text-slate-500">30 hari</p>
              <p className={`text-2xl font-bold ${tone(s.last30.percent)}`}>{pct(s.last30.percent)}</p>
            </Card>
            <Card className="p-3 text-center">
              <p className="text-xs font-semibold text-slate-500">Beruntun</p>
              <p className="flex items-center justify-center gap-1 text-2xl font-bold text-orange-700">
                <IconFlame className="h-5 w-5" />{s.streakDays}
              </p>
              <p className="text-xs text-slate-500">hari</p>
            </Card>
          </div>

          <Card>
            <h2 className="mb-1 font-bold">Rincian {days} hari</h2>
            <p className="mb-3 text-sm text-slate-600">
              Diminum {s.overall.taken} · Dilewati {s.overall.skipped} · Terlewat {s.overall.missed}
            </p>
            {/* Daily bars: height = % taken; label text gives the value (not color alone). */}
            <div className={`flex h-32 items-end gap-1 ${days === 30 ? "gap-0.5" : ""}`} role="img"
              aria-label={`Grafik kepatuhan harian ${days} hari terakhir`}>
              {s.daily.map((d) => (
                <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end" title={`${d.date}: ${d.taken}/${d.total}`}>
                  <div
                    className={`w-full rounded-t ${d.total === 0 ? "bg-slate-200" : d.percent !== null && d.percent >= 100 ? "bg-emerald-600" : d.percent !== null && d.percent >= 50 ? "bg-amber-500" : "bg-rose-500"}`}
                    style={{ height: d.total === 0 ? "4%" : `${Math.max(d.percent ?? 0, 6)}%` }}
                  />
                </div>
              ))}
            </div>
            {days === 7 && (
              <div className="mt-1 flex gap-1">
                {s.daily.map((d) => (
                  <p key={d.date} className="flex-1 text-center text-xs text-slate-500">
                    {formatWibShortDate(d.date).split(" ")[0]}
                    <span className="block font-semibold text-slate-700">{d.total ? `${d.taken}/${d.total}` : "–"}</span>
                  </p>
                ))}
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">Kepatuhan = diminum ÷ (diminum + dilewati + terlewat). Dosis yang belum waktunya tidak dihitung.</p>
          </Card>

          {s.perMedication.length > 0 && (
            <Card>
              <h2 className="mb-2 font-bold">Per obat</h2>
              <ul className="divide-y divide-slate-100">
                {s.perMedication.map((m) => (
                  <li key={m.medicationId} className="flex items-center justify-between py-2">
                    <span>{m.name}</span>
                    <span className={`font-bold ${tone(m.counts.percent)}`}>{pct(m.counts.percent)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="mb-2 font-bold">Dosis terlewat & dilewati</h2>
            {s.missed.length === 0 ? (
              <p className="text-slate-600">Tidak ada. Pertahankan! 🎉</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {s.missed.slice(0, 20).map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-semibold">{m.medicationName}</p>
                      <p className="text-sm text-slate-600">
                        {formatWibShortDate(m.date)}, {m.time} WIB{m.skipReason ? ` · ${m.skipReason}` : ""}
                      </p>
                    </div>
                    <StatusBadge status={m.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h2 className="mb-1 font-bold">Bagikan ke dokter atau pendamping</h2>
            <p className="mb-3 text-sm text-slate-600">Unduh ringkasan untuk dibawa saat kontrol.</p>
            <div className="grid grid-cols-2 gap-2">
              <a href={`/api/adherence/export?days=${days}`} download>
                <Button variant="secondary" block><IconDownload className="h-5 w-5" /> CSV</Button>
              </a>
              <Link href={`/kepatuhan/cetak?days=${days}`}>
                <Button variant="secondary" block>Versi cetak</Button>
              </Link>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
