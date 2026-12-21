"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconChart, IconChat, IconPill, IconToday, IconUser } from "./icons";

const TABS = [
  { href: "/hari-ini", label: "Hari Ini", Icon: IconToday },
  { href: "/obat", label: "Obat", Icon: IconPill },
  { href: "/asisten", label: "Asisten", Icon: IconChat },
  { href: "/kepatuhan", label: "Kepatuhan", Icon: IconChart },
  { href: "/profil", label: "Profil", Icon: IconUser },
];

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Navigasi utama" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {TABS.map(({ href, label, Icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${
                  active ? "text-brand-700" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className={`h-6 w-6 ${active ? "stroke-[2.5]" : ""}`} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
