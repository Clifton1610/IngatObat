import { BottomNav } from "@/components/BottomNav";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <main className="pb-nav mx-auto max-w-lg px-4 pt-6">{children}</main>
      <BottomNav />
    </>
  );
}
