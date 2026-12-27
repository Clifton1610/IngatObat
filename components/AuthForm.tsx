"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { Alert, Button, Field, inputClass } from "./ui";
import { IconPill } from "./icons";

export function AuthForm({ mode, demo = false }: { mode: "login" | "register"; demo?: boolean }) {
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isRegister = mode === "register";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage(null);
    const body = isRegister ? form : { email: form.email, password: form.password };
    const res = await api(isRegister ? "/api/auth/register" : "/api/auth/login", { body });
    if (res.ok) {
      window.location.href = "/hari-ini";
      return;
    }
    setErrors(res.error.fields ?? {});
    setMessage(res.error.message);
    setBusy(false);
  }

  async function tryDemo() {
    setBusy(true);
    setMessage(null);
    const res = await api("/api/auth/demo", { body: {} });
    if (res.ok) {
      window.location.href = "/hari-ini";
      return;
    }
    setMessage(res.error.message);
    setBusy(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-white">
          <IconPill className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-bold">IngatObat</h1>
        <p className="mt-1 text-slate-600">Pengingat minum obat yang tidak bergantung pada chat.</p>
      </div>

      <form onSubmit={submit} className="space-y-4" noValidate>
        {message && <Alert tone="danger">{message}</Alert>}
        {isRegister && (
          <Field label="Nama" htmlFor="name" error={errors.name}>
            <input id="name" className={inputClass} autoComplete="name" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </Field>
        )}
        <Field label="Email" htmlFor="email" error={errors.email}>
          <input id="email" type="email" className={inputClass} autoComplete="email" inputMode="email" value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </Field>
        <Field label="Kata sandi" htmlFor="password" error={errors.password} hint={isRegister ? "Minimal 8 karakter." : undefined}>
          <input id="password" type="password" className={inputClass}
            autoComplete={isRegister ? "new-password" : "current-password"} value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        </Field>
        <Button type="submit" block disabled={busy}>
          {busy ? "Memproses…" : isRegister ? "Daftar" : "Masuk"}
        </Button>
      </form>

      <p className="mt-6 text-center text-slate-600">
        {isRegister ? "Sudah punya akun? " : "Belum punya akun? "}
        <Link href={isRegister ? "/masuk" : "/daftar"} className="font-semibold text-brand-700 underline underline-offset-4">
          {isRegister ? "Masuk" : "Daftar"}
        </Link>
      </p>
      {!isRegister && demo && (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
          <Button type="button" variant="secondary" block onClick={tryDemo} disabled={busy}>
            Coba akun demo
          </Button>
          <p className="mt-2 text-sm text-slate-600">
            Akun bersama berisi contoh data. Data direset setiap hari; jangan masukkan data pribadi.
          </p>
        </div>
      )}
    </main>
  );
}
