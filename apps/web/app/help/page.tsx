import type { Metadata } from "next";
import { t } from "@/lib/messages";

export const metadata: Metadata = { title: t.nav.help };

export default function HelpPage() {
  return (
    <>
      <h1>{t.help.title}</h1>
      <div className="card stack" style={{ maxWidth: "76ch", gap: 28 }}>
        {t.help.sections.map(([title, text]) => <section key={title}><h2>{title}</h2><p>{text}</p></section>)}
      </div>
    </>
  );
}
