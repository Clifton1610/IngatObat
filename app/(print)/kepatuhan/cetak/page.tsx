import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { getAdherenceSummary, statusLabel } from "@/lib/services/adherence";
import { listMedications } from "@/lib/services/medications";
import { getProfile, PROFILE_FIELD_LABELS } from "@/lib/services/profile";
import { formatWibLongDate } from "@/lib/time";
import { PrintButton } from "@/components/PrintButton";

export const metadata: Metadata = { title: "Ringkasan kepatuhan" };
export const dynamic = "force-dynamic";

const pct = (v: number | null) => (v === null ? "–" : `${v}%`);
const SEX: Record<string, string> = { male: "Laki-laki", female: "Perempuan" };

/** Printable adherence summary for clinicians/caregivers (server-rendered). */
export default async function PrintPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/masuk");
  const days = (await searchParams).days === "7" ? 7 : 30;
  const [s, meds, profile] = await Promise.all([getAdherenceSummary(user.id, days), listMedications(user.id), getProfile(user.id)]);

  return (
    <main className="mx-auto max-w-2xl bg-white p-6 text-sm text-slate-900">
      <div className="no-print mb-4 flex gap-2">
        <PrintButton />
        <a href="/kepatuhan" className="inline-flex min-h-11 items-center px-3 font-semibold text-brand-700">← Kembali</a>
      </div>
      <h1 className="text-xl font-bold">Ringkasan Kepatuhan Minum Obat</h1>
      <p className="text-slate-600">
        {user.name} · Periode {formatWibLongDate(s.from)} – {formatWibLongDate(s.to)} (WIB)
      </p>

      <h2 className="mt-5 border-b pb-1 font-bold">Data pasien</h2>
      <p className="mt-1">
        Usia: {profile.age ?? "–"} · Jenis kelamin: {profile.sex ? SEX[profile.sex] : "–"} · Berat: {profile.weightKg ? `${profile.weightKg} kg` : "–"}
      </p>
      <p>Alergi: {profile.allergies.join(", ") || "tidak dicatat"} · Intoleransi: {profile.intolerances.join(", ") || "tidak dicatat"}</p>
      {profile.missingFields.length > 0 && (
        <p className="text-slate-500">Belum diisi: {profile.missingFields.map((f) => PROFILE_FIELD_LABELS[f]).join(", ")}</p>
      )}

      <h2 className="mt-5 border-b pb-1 font-bold">Kepatuhan</h2>
      <table className="mt-2 w-full text-left">
        <tbody>
          <tr><td className="py-0.5">Periode ini ({days} hari)</td><td className="font-bold">{pct(s.overall.percent)}</td></tr>
          <tr><td className="py-0.5">7 hari terakhir</td><td>{pct(s.last7.percent)}</td></tr>
          <tr><td className="py-0.5">30 hari terakhir</td><td>{pct(s.last30.percent)}</td></tr>
          <tr><td className="py-0.5">Hari beruntun patuh</td><td>{s.streakDays}</td></tr>
          <tr><td className="py-0.5">Diminum / dilewati / terlewat</td><td>{s.overall.taken} / {s.overall.skipped} / {s.overall.missed}</td></tr>
        </tbody>
      </table>

      <h2 className="mt-5 border-b pb-1 font-bold">Obat aktif</h2>
      <table className="mt-2 w-full text-left">
        <thead><tr className="text-slate-500"><th>Obat</th><th>Dosis</th><th>Jam (WIB)</th><th>Kepatuhan</th></tr></thead>
        <tbody>
          {meds.map((m) => {
            const c = s.perMedication.find((p) => p.medicationId === m.id)?.counts;
            return (
              <tr key={m.id} className="border-t">
                <td className="py-1">{m.name} {m.strength}</td>
                <td>{m.quantityPerDose} {m.unit}{m.instructions ? `, ${m.instructions}` : ""}</td>
                <td>{m.timesOfDay.join(", ")}</td>
                <td>{pct(c?.percent ?? null)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2 className="mt-5 border-b pb-1 font-bold">Dosis terlewat / dilewati</h2>
      {s.missed.length === 0 ? <p className="mt-1">Tidak ada.</p> : (
        <table className="mt-2 w-full text-left">
          <tbody>
            {s.missed.map((m) => (
              <tr key={m.id} className="border-t">
                <td className="py-1">{m.date} {m.time}</td><td>{m.medicationName}</td><td>{statusLabel(m.status)}</td><td>{m.skipReason ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p className="mt-6 text-xs text-slate-500">
        Dibuat oleh IngatObat dari catatan mandiri pasien. Bukan rekam medis resmi; mohon dikonfirmasi langsung dengan pasien.
      </p>
    </main>
  );
}
