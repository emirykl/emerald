"use client";

import { Button } from "@/components/ui";
import { t } from "@/lib/messages";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="stack" role="alert">
      <h1>{t.errors.title}</h1>
      <p>{t.errors.codes.UNAVAILABLE}</p>
      {error.digest && <p className="small muted">{t.errors.details}: <code>{error.digest}</code></p>}
      <div className="row"><Button look="primary" onClick={() => { reset(); location.reload(); }}>{t.errors.retry}</Button></div>
    </section>
  );
}
