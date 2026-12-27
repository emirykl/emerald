"use client";

import { type AppInfo, EmeraldApiError } from "emerald-sdk";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { t } from "@/lib/messages";
import { useScan } from "@/lib/use-scan";
import { Gem } from "./Gem";
import { RunProgress } from "./RunProgress";
import { Button, ErrorNote, errorText } from "./ui";

const CUSTOM = "custom";

export function ScanForm({ info }: { info: AppInfo }) {
  const scan = useScan();
  const [choice, setChoice] = useState(
    (info.contracts.find((contract) => contract.scenarioId.endsWith("silent-accrual")) ?? info.contracts[0])?.contractId ?? CUSTOM,
  );
  const [customId, setCustomId] = useState("");
  const [account, setAccount] = useState("");
  const accountInput = useRef<HTMLInputElement>(null);
  const contractInput = useRef<HTMLInputElement>(null);

  const entry = info.contracts.find((contract) => contract.contractId === choice);
  const known = entry && entry.sampleHolder === account.trim() ? entry : null;
  const invalid = scan.error instanceof EmeraldApiError && scan.error.body.code === "INVALID_ADDRESS" ? scan.error : null;
  const badField = invalid?.body.field;

  useEffect(() => {
    if (badField === "account") accountInput.current?.focus();
    if (badField === "contractId") contractInput.current?.focus();
    // `invalid` is listed so that a second attempt with the same bad field moves the focus again.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [badField, invalid]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void scan.start({
      network: info.network,
      account: account.trim(),
      contractId: entry?.contractId ?? customId.trim(),
      ...(known ? { baselineId: known.baselineId } : {}),
    });
  }

  return (
    <>
      <section className="hero dark">
        <div className="stack">
          <h1>{t.scan.heading[0]}<br />{t.scan.heading[1]}</h1>
          <p>{t.scan.intro}</p>
        </div>
        <Gem state={scan.busy ? "scanning" : "idle"} />
      </section>
      {scan.busy ? (
        <RunProgress run={scan.run} onCancel={scan.cancel} />
      ) : (
        <form className="card stack" onSubmit={submit} noValidate aria-label={t.scan.form}>
          <div><span className="tag">{t.network[info.network]}</span></div>
          {scan.cancelled && <p role="status">{t.run.cancelled}</p>}
          {scan.error && !invalid ? <ErrorNote error={scan.error} /> : null}
          <div className="fields">
            <div className="field">
              <label htmlFor="contract">{t.scan.contract}</label>
              <select id="contract" value={choice} onChange={(event) => setChoice(event.target.value)}>
                {info.contracts.map((contract) => (
                  <option key={contract.contractId} value={contract.contractId}>{contract.label} · {t.lab.names[contract.scenarioId] ?? contract.scenarioId}</option>
                ))}
                <option value={CUSTOM}>{t.scan.custom}</option>
              </select>
            </div>
            {!entry && (
              <div className="field">
                <label htmlFor="contract-id">{t.scan.contractId}</label>
                <input
                  id="contract-id" placeholder="C…" ref={contractInput} value={customId} required autoComplete="off" spellCheck={false} autoCapitalize="characters"
                  aria-invalid={badField === "contractId"} aria-describedby="contract-note"
                  onChange={(event) => setCustomId(event.target.value)}
                />
                {badField === "contractId" && <p id="contract-note" className="field-error">{errorText(invalid)}</p>}
              </div>
            )}
            <div className="field full">
              <label htmlFor="account">{t.scan.account}</label>
              <input
                id="account" placeholder="G… or C…" ref={accountInput} value={account} required autoComplete="off" spellCheck={false} autoCapitalize="characters"
                aria-invalid={badField === "account"} aria-describedby="account-note"
                onChange={(event) => setAccount(event.target.value)}
              />
              {badField === "account" && <p id="account-note" className="field-error">{errorText(invalid)}</p>}
              {entry && !known && (
                <div><button type="button" className="link" onClick={() => setAccount(entry.sampleHolder)}>{t.scan.useSample}</button></div>
              )}
            </div>
          </div>
          {account.trim() && !known && <p className="notice small">{t.scan.baselineNew}</p>}
          <div className="row">
            <Button type="submit" look="primary">{t.scan.submit}</Button>
            <Link className="link" href="/reports/sample-silent-accrual">{t.scan.openSample}</Link>
          </div>
        </form>
      )}
    </>
  );
}
