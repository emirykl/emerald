import Link from "next/link";
import { t } from "@/lib/messages";

export default async function NotFound() {
  return (
    <section className="stack">
      <h1>{t.errors.notFound}</h1>
      <p>{t.errors.notFoundText}</p>
      <div className="row"><Link className="btn btn-primary" href="/scan">{t.actions.newScan}</Link></div>
    </section>
  );
}
