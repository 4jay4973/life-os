"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Wallet, CreditCard, CalendarHeart } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/expenses", label: "Expenses", icon: Wallet },
  { href: "/bills", label: "Recurring", icon: CreditCard },
  { href: "/events", label: "Events", icon: CalendarHeart },
];

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[390px] bg-crisp-white/95 backdrop-blur border-t border-slate-border px-4 py-2 z-40"
    >
      <ul className="grid grid-cols-4 gap-1">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <li key={href}>
              <Link
                href={href}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[12px] font-medium transition-colors ${
                  active
                    ? "text-emerald-deep bg-emerald-tint/60 font-semibold"
                    : "text-slate-muted hover:text-deep-slate hover:bg-slate-track"
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.25 : 1.75} />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
