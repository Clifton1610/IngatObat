"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { MedicationView } from "@/lib/services/medications";
import { formatWibShortDate } from "@/lib/time";
import { api } from "@/lib/client/api";
import { Alert, Button, Card, PageHeader, Spinner } from "@/components/ui";
import { IconAlert, IconPlus } from "@/components/icons";

export default function MedicationsPage() {
  const [meds, setMeds] = useState<MedicationView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ medications: MedicationView[] }>("/api/medications").then((r) =>
      r.ok ? setMeds(r.data.medications) : setError(r.error.message),
    );
  }, []);

  return (
    <>
      <PageHeader
        title="Obat"
        subtitle="Daftar obat dan jadwal minum"
        action={
          <Link href="/obat/baru">
            <Button aria-label="Tambah obat"><IconPlus className="h-5 w-5" /> Tambah</Button>
          </Link>
        }
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {!meds && !error && <Spinner />}
      {meds && meds.length === 0 && (
        <Card className="text-center">
          <p className="text-lg font-semibold">Belum ada obat</p>
          <p className="mt-1 text-slate-600">Tambahkan obat pertama Anda, atau minta bantuan di tab Asisten.</p>
        </Card>
      )}
      <ul className="space-y-3">
        {meds?.map((m) => (
          <li key={m.id}>
            <Link href={`/obat/${m.id}`} className="block rounded-2xl focus-visible:outline-offset-4">
              <Card className="transition-colors hover:border-brand-500">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-bold">
                      {m.name} {m.strength && <span className="font-medium text-slate-600">{m.strength}</span>}
                    </h2>
                    <p className="text-slate-700">
                      {m.quantityPerDose} {m.unit} · {m.timesOfDay.join(", ")} WIB
                    </p>
                    {m.instructions && <p className="text-sm text-slate-500">{m.instructions}</p>}
                    <p className="mt-1 text-sm text-slate-500">
                      Mulai {formatWibShortDate(m.startDate)}
                      {m.endDate ? ` · sampai ${formatWibShortDate(m.endDate)}` : " · tanpa tanggal selesai"}
                    </p>
                  </div>
                  {m.stock !== null && (
                    <div className={`shrink-0 rounded-xl px-2.5 py-1 text-center text-sm font-semibold ${m.lowStock ? "bg-amber-100 text-amber-950" : "bg-slate-100 text-slate-700"}`}>
                      {m.lowStock && <IconAlert className="mx-auto h-4 w-4" />}
                      <span className="block">Stok {m.stock}</span>
                      {m.daysLeft !== null && <span className="block text-xs font-medium">±{m.daysLeft} hari</span>}
                    </div>
                  )}
                </div>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
