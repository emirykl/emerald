import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { Providers } from "@/components/Providers";
import { t } from "@/lib/messages";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: t.title, template: `%s · ${t.title}` },
  description: t.description,
};
export const viewport: Viewport = { themeColor: "#03221a", colorScheme: "dark" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Render per request. A page built in advance cannot carry the nonce from proxy.ts.
  await connection();
  return (
    <html lang="en">
      <body>
        <Providers><AppShell>{children}</AppShell></Providers>
      </body>
    </html>
  );
}
