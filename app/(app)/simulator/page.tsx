"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MedicationView } from "@/lib/services/medications";
import { act, advance, createSimulation, isOpenSim, nextEventAt, SAMPLE_MEDICATIONS, type SimAction, type SimMedication, type SimState, type SimStatus } from "@/lib/simulator";
import { addDays, formatWibLongDate, toWibTime, wibToday, wibToUtc } from "@/lib/time";
import { MAX_SNOOZES } from "@/lib/dose-rules";
import { api } from "@/lib/client/api";
import { startAlarm, stopAlarm, unlockAlarm } from "@/lib/client/alarm";
import { AlarmOverlay } from "@/components/AlarmOverlay";
import { Alert, Button, Card, PageHeader, inputClass } from "@/components/ui";

const SPEEDS = [
  { value: 1, label: "1×", hint: "waktu nyata" },
  { value: 60, label: "60×", hint: "1 menit/detik" },
  { value: 600, label: "600×", hint: "10 menit/detik" },
];
const TICK_MS = 250;

const STATUS: Record<SimStatus, { label: string; tone: string }> = {
  upcoming: { label: "Menunggu", tone: "bg-slate-100 text-slate-700" },
  ringing: { label: "Berbunyi", tone: "bg-amber-100 text-amber-900" },
  snoozed: { label: "Ditunda", tone: "bg-sky-100 text-sky-900" },
  taken: { label: "Diminum", tone: "bg-emerald-100 text-emerald-900" },
  skipped: { label: "Dilewati", tone: "bg-slate-200 text-slate-700" },
  missed: { label: "Terlewat", tone: "bg-rose-100 text-rose-900" },
};

export default function SimulatorPage() {
  const [source, setSource] = useState<"mine" | "sample">("mine");
  const [myMeds, setMyMeds] = useState<SimMedication[] | null>(null);
  const [date, setDate] = useState(() => wibToday());
  const [startTime, setStartTime] = useState("06:55");
  const [sim, setSim] = useState<SimState | null>(null);
  const [speed, setSpeed] = useState(60);
  const [running, setRunning] = useState(false);
  const [alarmQueue, setAlarmQueue] = useState<string[]>([]);
  const alarmId = alarmQueue[0] ?? null;
  const [message, setMessage] = useState<string | null>(null);
  const simRef = useRef<SimState | null>(null);
  simRef.current = sim;

  useEffect(() => {
    api<{ medications: MedicationView[] }>("/api/medications").then((r) => {
      const meds = r.ok ? r.data.medications.filter((m) => !m.archived) : [];
      setMyMeds(meds.map((m) => ({ ...m })));
      if (!meds.length) setSource("sample");
    });
  }, []);

  const meds = useMemo(() => (source === "sample" || !myMeds?.length ? SAMPLE_MEDICATIONS(date) : myMeds), [source, myMeds, date]);
  const endOfRun = useMemo(() => wibToUtc(addDays(date, 1), "01:00"), [date]);

  const ring = useCallback((state: SimState, before: number) => {
    const fresh = state.log.slice(before).filter((e) => e.kind === "alarm");
    if (fresh.length) {
      // Several doses can ring in the same minute: show them one after another.
      setAlarmQueue((q) => [...q, ...fresh.map((e) => e.doseId).filter((id) => !q.includes(id))]);
      setRunning(false);
      startAlarm();
    }
  }, []);

  // The clock: move simulated time forward, stopping exactly at each alarm.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const cur = simRef.current;
      if (!cur) return;
      const target = new Date(Math.min(cur.now.getTime() + TICK_MS * speed, endOfRun.getTime()));
      const next = nextEventAt(cur);
      const stopAt = next && next.getTime() <= target.getTime() ? next : target;
      const updated = advance(cur, stopAt);
      setSim(updated);
      ring(updated, cur.log.length);
      if (stopAt.getTime() >= endOfRun.getTime()) {
        setRunning(false);
        setMessage("Simulasi hari ini selesai.");
      }
    }, TICK_MS);
    return () => clearInterval(t);
  }, [running, speed, endOfRun, ring]);

  useEffect(() => () => stopAlarm(), []);

  function start() {
    unlockAlarm(); // needs this tap to allow sound later
    const s = createSimulation(meds, date, startTime);
    setSim(s);
    setAlarmQueue([]);
    setMessage(s.doses.length ? null : "Tidak ada jadwal pada tanggal ini.");
    setRunning(s.doses.length > 0);
  }

  function jump() {
    if (!sim) return;
    const next = nextEventAt(sim);
    if (!next) return setMessage("Tidak ada kejadian lagi hari ini.");
    const updated = advance(sim, next);
    setSim(updated);
    ring(updated, sim.log.length);
  }

  function doAction(id: string, action: SimAction) {
    if (!sim) return;
    const r = act(sim, id, action);
    if (r.error) setMessage(r.error);
    else setMessage(null);
    setSim(r.state);
    if (id === alarmId) dismissAlarm();
  }

  function dismissAlarm() {
    const rest = alarmQueue.slice(1);
    setAlarmQueue(rest);
    if (!rest.length) {
      stopAlarm();
      setRunning(true);
    }
  }

  const alarmDose = sim?.doses.find((d) => d.id === alarmId) ?? null;
  const next = sim ? nextEventAt(sim) : null;

  return (
    <div className="space-y-4 pb-8">
      <PageHeader title="Simulator alarm" subtitle="Jadwal pengingat dalam WIB (UTC+7)" />
      <Alert tone="info">
        Simulasi saja: jam dipercepat, <strong>tidak ada data yang disimpan</strong> dan tidak ada notifikasi yang dikirim. Aturannya sama
        dengan pengingat sungguhan: berbunyi tepat pada jamnya, bisa ditunda 15/30 menit (maks. {MAX_SNOOZES} kali), dan tercatat terlewat
        60 menit setelahnya.
      </Alert>

      {!sim && (
        <Card className="space-y-3">
          <fieldset>
            <legend className="text-sm font-semibold">Obat yang disimulasikan</legend>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {(["mine", "sample"] as const).map((v) => (
                <label key={v} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-medium ${source === v ? "border-brand-600 bg-brand-50" : "border-slate-300"}`}>
                  <input type="radio" name="source" value={v} checked={source === v} onChange={() => setSource(v)} disabled={v === "mine" && !myMeds?.length} />
                  {v === "mine" ? `Obat saya${myMeds ? ` (${myMeds.length})` : ""}` : "Contoh (3 obat)"}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-semibold">
              Tanggal (WIB)
              <input type="date" className={inputClass} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            <label className="text-sm font-semibold">
              Mulai pukul (WIB)
              <input type="time" className={inputClass} value={startTime} onChange={(e) => e.target.value && setStartTime(e.target.value)} />
            </label>
          </div>
          <ul className="text-sm text-slate-700">
            {meds.map((m) => (
              <li key={m.id}>• {[m.name, m.strength].filter(Boolean).join(" ")}: {m.timesOfDay.join(", ")} WIB</li>
            ))}
          </ul>
          <Button block onClick={start}>Mulai simulasi</Button>
          <p className="text-xs text-slate-600">Suara alarm diizinkan oleh browser karena Anda menekan tombol ini. Nyalakan volume ponsel.</p>
        </Card>
      )}

      {sim && (
        <>
          <section className="rounded-2xl bg-slate-900 p-4 text-white" aria-live="off">
            <p className="text-sm text-slate-300">{formatWibLongDate(sim.date)}</p>
            <p className="font-mono text-5xl font-bold tabular-nums" aria-label={`Jam simulasi ${toWibTime(sim.now)} WIB`}>
              {toWibTime(sim.now)} <span className="text-xl text-slate-300">WIB</span>
            </p>
            <p className="mt-1 text-sm text-slate-300">
              {next ? `Kejadian berikutnya: ${toWibTime(next)} WIB` : "Tidak ada kejadian lagi hari ini"}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Kecepatan">
              {SPEEDS.map((s) => (
                <button key={s.value} onClick={() => setSpeed(s.value)} aria-pressed={speed === s.value}
                  className={`min-h-11 rounded-xl px-2 text-sm font-semibold ${speed === s.value ? "bg-white text-slate-900" : "bg-slate-700 text-white"}`}>
                  {s.label}<span className="block text-[11px] font-normal opacity-80">{s.hint}</span>
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Button variant="secondary" onClick={() => { unlockAlarm(); setRunning((r) => !r); }} disabled={Boolean(alarmId)}>{running ? "Jeda" : "Jalan"}</Button>
              <Button variant="secondary" onClick={jump} disabled={!next || Boolean(alarmId)}>Lompat</Button>
              <Button variant="secondary" onClick={() => { stopAlarm(); setSim(null); setRunning(false); setAlarmQueue([]); setMessage(null); }}>Ulang</Button>
            </div>
          </section>

          {message && <Alert tone="warning">{message}</Alert>}

          <section aria-labelledby="h-sim-doses" className="space-y-2">
            <h2 id="h-sim-doses" className="text-lg font-bold">Jadwal ({sim.doses.length} dosis)</h2>
            {sim.doses.map((d) => (
              <div key={d.id} className={`rounded-2xl border bg-white p-3 ${d.status === "ringing" ? "border-amber-400 ring-2 ring-amber-200" : "border-slate-200"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{d.timeWib} WIB · {d.medicationName}</p>
                    <p className="text-sm text-slate-600">
                      {d.detail}
                      {d.snoozedUntil && d.status === "snoozed" ? ` · berbunyi lagi ${toWibTime(d.snoozedUntil)}` : ""}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[d.status].tone}`}>{STATUS[d.status].label}</span>
                </div>
                {isOpenSim(d.status) && d.scheduledAt.getTime() <= sim.now.getTime() + 12 * 3600_000 && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <Button onClick={() => doAction(d.id, "take")} className="px-2 text-sm">Diminum</Button>
                    <Button variant="secondary" onClick={() => doAction(d.id, "snooze15")} disabled={d.snoozeCount >= MAX_SNOOZES} className="px-2 text-sm">Tunda 15</Button>
                    <Button variant="ghost" onClick={() => doAction(d.id, "skip")} className="px-2 text-sm">Lewati</Button>
                  </div>
                )}
              </div>
            ))}
          </section>

          <section aria-labelledby="h-sim-log">
            <h2 id="h-sim-log" className="text-lg font-bold">Catatan kejadian</h2>
            {sim.log.length === 0 ? (
              <p className="text-sm text-slate-600">Belum ada kejadian.</p>
            ) : (
              <ol className="mt-1 space-y-1 text-sm">
                {[...sim.log].reverse().map((e, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-12 shrink-0 font-mono text-slate-500">{e.timeWib}</span>
                    <span>{e.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}

      <p className="text-sm text-slate-600">
        Pengingat sungguhan dikirim server setiap menit lewat notifikasi, juga saat aplikasi tertutup.{" "}
        <Link href="/hari-ini" className="font-semibold text-brand-700 underline">Kembali ke Hari Ini</Link>
      </p>

      {alarmDose && (
        <AlarmOverlay
          alarm={{
            label: `Simulasi · ${toWibTime(sim!.now)} WIB`,
            title: (alarmDose.snoozeCount ? "Pengingat ulang" : "Waktunya minum obat") + (alarmQueue.length > 1 ? ` (1 dari ${alarmQueue.length})` : ""),
            medication: alarmDose.medicationName,
            detail: alarmDose.detail,
            timeWib: alarmDose.timeWib,
          }}
          canSnooze={alarmDose.snoozeCount < MAX_SNOOZES}
          onTake={() => doAction(alarmDose.id, "take")}
          onSnooze={() => doAction(alarmDose.id, "snooze15")}
          onClose={dismissAlarm}
        />
      )}
    </div>
  );
}
