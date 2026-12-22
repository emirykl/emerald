"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { t } from "@/lib/messages";
import { GemMark } from "./Gem";
import { Stone } from "./Stone";

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const tabs = [
    ["/scan", t.nav.scan],
    ["/reports", t.nav.reports],
    ["/lab", t.nav.lab],
  ] as const;

  return (
    <>
      <div className="backdrop" aria-hidden="true"><Stone backdrop /></div>
      <a className="skip" href="#main">{t.skip}</a>
      <header className="top">
        <div className="wrap">
          <Link className="brand" href="/scan"><GemMark />Emerald</Link>
          <nav className="tabs" aria-label={t.nav.label}>
            {tabs.map(([href, label]) => {
              const current = path.startsWith(href);
              return (
                <Link key={href} href={href} aria-current={current ? "page" : undefined}>
                  {label}
                  {current && <motion.span className="tab-mark" layoutId="tab" transition={{ duration: 0.18 }} />}
                </Link>
              );
            })}
          </nav>
          <Link className="top-link" href="/help">{t.nav.help}</Link>
        </div>
      </header>
      <main id="main" className="wrap page" tabIndex={-1}>{children}</main>
    </>
  );
}
