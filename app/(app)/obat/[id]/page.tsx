"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { MedicationView } from "@/lib/services/medications";
import { api } from "@/lib/client/api";
import { MedicationForm } from "@/components/MedicationForm";
import { Alert, Button, PageHeader, Spinner } from "@/components/ui";

export default function EditMedicationPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [med, setMed] = useState<MedicationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    api<{ medication: MedicationView }>(`/api/medications/${id}`).then((r) =>
      r.ok ? setMed(r.data.medication) : setError(r.error.message),
    );
  }, [id]);

  async function remove() {
    const r = await api(`/api/medications/${id}`, { method: "DELETE" });
    if (r.ok) {
      router.push("/obat");
      router.refresh();
    } else setError(r.error.message);
  }

  return (
    <>
      <Link href="/obat" className="mb-2 inline-flex min-h-11 items-center font-semibold text-brand-700">← Kembali</Link>
      <PageHeader title="Ubah obat" />
      {error && <Alert tone="danger">{error}</Alert>}
      {!med && !error && <Spinner />}
      {med && (
        <>
          <MedicationForm medication={med} />
          <div className="mt-8 border-t border-slate-200 pt-6">
            {!confirmDelete ? (
              <Button variant="secondary" block onClick={() => setConfirmDelete(true)} className="text-rose-700">Hapus obat</Button>
            ) : (
              <Alert tone="warning" title={`Hapus ${med.name}?`}>
                Pengingat berikutnya akan dihentikan. Riwayat dosis tetap disimpan untuk laporan kepatuhan.
                <div className="mt-3 flex gap-2">
                  <Button variant="danger" onClick={remove}>Ya, hapus</Button>
                  <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Batal</Button>
                </div>
              </Alert>
            )}
          </div>
        </>
      )}
    </>
  );
}
