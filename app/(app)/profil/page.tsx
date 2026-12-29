"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ProfileView } from "@/lib/services/profile";
import { api } from "@/lib/client/api";
import { NotificationSetup } from "@/components/NotificationSetup";
import { TagInput } from "@/components/TagInput";
import { Alert, Button, Card, Field, inputClass, PageHeader, Spinner } from "@/components/ui";
import { IconAlert } from "@/components/icons";

const LABELS: Record<string, string> = {
  age: "usia",
  sex: "jenis kelamin",
  weightKg: "berat badan",
  pregnancyStatus: "status kehamilan/menyusui",
};

interface Form {
  age: string;
  sex: "" | "male" | "female";
  weightKg: string;
  allergies: string[];
  intolerances: string[];
  pregnancyStatus: "" | "none" | "pregnant" | "breastfeeding" | "not_applicable";
}

const toForm = (p: ProfileView): Form => ({
  age: p.age?.toString() ?? "",
  sex: p.sex ?? "",
  weightKg: p.weightKg?.toString() ?? "",
  allergies: p.allergies,
  intolerances: p.intolerances,
  pregnancyStatus: p.pregnancyStatus ?? "",
});

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileView | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ profile: ProfileView }>("/api/profile").then((r) => {
      if (r.ok) {
        setProfile(r.data.profile);
        setF(toForm(r.data.profile));
      }
    });
    api<{ user: { name: string; email: string } }>("/api/auth/me").then((r) => r.ok && setUser(r.data.user));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    setBusy(true);
    setErrors({});
    setMsg(null);
    const res = await api<{ profile: ProfileView }>("/api/profile", {
      method: "PUT",
      body: {
        age: f.age === "" ? null : Number(f.age),
        sex: f.sex || null,
        weightKg: f.weightKg === "" ? null : Number(f.weightKg),
        allergies: f.allergies,
        intolerances: f.intolerances,
        pregnancyStatus: f.pregnancyStatus || null,
      },
    });
    setBusy(false);
    if (res.ok) {
      setProfile(res.data.profile);
      setF(toForm(res.data.profile));
      setMsg({ tone: "success", text: "Profil disimpan." });
    } else {
      setErrors(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
    }
  }

  async function logout() {
    await api("/api/auth/logout", { body: {} });
    window.location.href = "/masuk";
  }

  if (!f || !profile) return <Spinner />;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF({ ...f, [k]: v });

  return (
    <>
      <PageHeader title="Profil" subtitle={user ? `${user.name} · ${user.email}` : undefined} />

      {profile.missingFields.length > 0 && (
        <div className="mb-4">
          <Alert tone="warning" icon={<IconAlert className="h-5 w-5" />} title="Data profil belum lengkap">
            Belum diisi: {profile.missingFields.map((k) => LABELS[k]).join(", ")}. Asisten akan mengingatkan bila
            jawabannya bergantung pada data ini.
          </Alert>
        </div>
      )}

      <form onSubmit={save} className="space-y-4" noValidate>
        <Card className="space-y-4">
          <h2 className="font-bold">Data fisik</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Usia (tahun)" htmlFor="age" error={errors.age}>
              <input id="age" type="number" inputMode="numeric" min={0} max={120} className={inputClass} value={f.age}
                onChange={(e) => set("age", e.target.value)} />
            </Field>
            <Field label="Berat badan (kg)" htmlFor="weight" error={errors.weightKg}>
              <input id="weight" type="number" inputMode="decimal" min={1} max={400} step="0.1" className={inputClass}
                value={f.weightKg} onChange={(e) => set("weightKg", e.target.value)} />
            </Field>
          </div>
          <Field label="Jenis kelamin" htmlFor="sex" error={errors.sex}>
            <select id="sex" className={inputClass} value={f.sex} onChange={(e) => set("sex", e.target.value as Form["sex"])}>
              <option value="">Pilih…</option>
              <option value="female">Perempuan</option>
              <option value="male">Laki-laki</option>
            </select>
          </Field>
          {f.sex !== "male" && (
            <Field label="Status kehamilan / menyusui" htmlFor="preg" error={errors.pregnancyStatus}>
              <select id="preg" className={inputClass} value={f.pregnancyStatus}
                onChange={(e) => set("pregnancyStatus", e.target.value as Form["pregnancyStatus"])}>
                <option value="">Pilih…</option>
                <option value="none">Tidak hamil / tidak menyusui</option>
                <option value="pregnant">Sedang hamil</option>
                <option value="breastfeeding">Sedang menyusui</option>
                <option value="not_applicable">Tidak berlaku</option>
              </select>
            </Field>
          )}
        </Card>

        <Card className="space-y-4">
          <div>
            <h2 className="font-bold">Alergi obat</h2>
            <p className="text-sm text-slate-600">Dipakai untuk peringatan otomatis saat menambah obat.</p>
          </div>
          <TagInput id="allergies" values={f.allergies} onChange={(v) => set("allergies", v)} placeholder="mis. penisilin"
            suggestions={["Penisilin", "Sulfa", "NSAID", "Aspirin"]} />
          <div>
            <h2 className="font-bold">Intoleransi</h2>
          </div>
          <TagInput id="intolerances" values={f.intolerances} onChange={(v) => set("intolerances", v)} placeholder="mis. laktosa"
            suggestions={["Laktosa"]} />
        </Card>

        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Button type="submit" block disabled={busy}>{busy ? "Menyimpan…" : "Simpan profil"}</Button>
      </form>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-bold">Notifikasi</h2>
        <NotificationSetup />
        <p className="text-sm text-slate-500">
          Catatan: browser dan sistem operasi dapat menunda atau membatasi notifikasi (mode hemat baterai, mode fokus/jangan
          ganggu). Untuk obat yang sangat penting, gunakan juga alarm di ponsel Anda.
        </p>
      </section>

      <section className="mt-8 space-y-3 border-t border-slate-200 pt-6">
        <p className="text-sm text-slate-500">
          Data kesehatan Anda disimpan untuk fitur pengingat ini saja. Asisten AI hanya menerima data yang dibutuhkan untuk
          menjawab pertanyaan Anda.
        </p>
        <Card>
          <h2 className="text-lg font-bold">Lainnya</h2>
          <ul className="mt-1 divide-y divide-slate-100">
            {[
              ["/simulator", "Simulator alarm (WIB)", "Coba jadwal pengingat dengan jam dipercepat"],
              ["/asisten/cara-kerja", "Cara kerja asisten", "Prompt sistem, contoh masukan dan keluaran"],
              ["/bahasa", "Analisis bahasa", "Cara aplikasi memahami bahasa sehari-hari"],
            ].map(([href, title, hint]) => (
              <li key={href}>
                <Link href={href} className="flex min-h-14 flex-col justify-center py-2 hover:text-brand-800">
                  <span className="font-semibold">{title}</span>
                  <span className="text-sm text-slate-600">{hint}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Button variant="secondary" block onClick={logout}>Keluar</Button>
      </section>
    </>
  );
}
