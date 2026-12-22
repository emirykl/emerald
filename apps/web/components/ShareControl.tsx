"use client";

import { useState } from "react";
import { t } from "@/lib/messages";
import { api } from "@/lib/use-scan";
import { Button, CopyId, ErrorNote } from "./ui";

/** Creating a link needs its own confirmation. */
export function ShareControl({ reportId, initiallyShared }: { reportId: string; initiallyShared: boolean }) {
  const [asking, setAsking] = useState(false);
  const [shared, setShared] = useState(initiallyShared);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function attempt(work: () => Promise<void>) {
    setError(null);
    try {
      await work();
      setAsking(false);
    } catch (reason) {
      setError(reason);
    }
  }
  const create = () =>
    attempt(async () => {
      const { token } = await api.share(reportId);
      setUrl(`${location.origin}/s/${token}`);
      setShared(true);
    });
  const revoke = () =>
    attempt(async () => {
      await api.revokeShare(reportId);
      setUrl(null);
      setShared(false);
    });

  return (
    <div className="stack" aria-live="polite">
      {asking ? (
        <div className="card stack">
          <p>{t.actions.shareText}</p>
          <div className="row">
            <Button onClick={create}>{t.actions.shareConfirm}</Button>
            <button type="button" className="link" onClick={() => setAsking(false)}>{t.actions.shareCancel}</button>
          </div>
        </div>
      ) : (
        <div className="row">
          {url ? (
            <><a href={url}>{t.actions.shareReady}</a><CopyId name={t.actions.shareReady} value={url} /></>
          ) : (
            <button type="button" className="link" onClick={() => setAsking(true)}>{t.actions.share}</button>
          )}
          {shared && <button type="button" className="link" onClick={revoke}>{t.actions.revoke}</button>}
        </div>
      )}
      {error ? <ErrorNote error={error} /> : null}
    </div>
  );
}
