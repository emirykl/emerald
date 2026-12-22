"use client";

import { recordCommand, type Report } from "@emerald/sdk";
import { useState } from "react";
import { t } from "@/lib/messages";

/** Shows the command only after consent. The page itself sends nothing. */
export function RecordConsent({ report, registryId }: { report: Report; registryId: string }) {
  const [agreed, setAgreed] = useState(false);
  const command = recordCommand(report, registryId);
  if (!command) return null;
  return (
    <details className="card">
      <summary><h2>{t.record.title}</h2></summary>
      <p>{t.record.text}</p>
      <label className="consent">
        <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
        {t.record.consent}
      </label>
      <div className="stack" aria-live="polite">
        {agreed && <><p>{t.record.run}</p><pre tabIndex={0}>{command}</pre></>}
      </div>
    </details>
  );
}
