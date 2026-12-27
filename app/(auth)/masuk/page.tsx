import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";
import { demoEnabled } from "@/lib/demo";

export const metadata: Metadata = { title: "Masuk" };
// Read DEMO_ACCOUNT at request time, not at build time.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <AuthForm mode="login" demo={demoEnabled()} />;
}
