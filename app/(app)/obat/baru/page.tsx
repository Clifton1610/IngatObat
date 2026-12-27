import type { Metadata } from "next";
import Link from "next/link";
import { MedicationForm } from "@/components/MedicationForm";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Tambah obat" };

export default function NewMedicationPage() {
  return (
    <>
      <Link href="/obat" className="mb-2 inline-flex min-h-11 items-center font-semibold text-brand-700">← Kembali</Link>
      <PageHeader title="Tambah obat" />
      <MedicationForm />
    </>
  );
}
