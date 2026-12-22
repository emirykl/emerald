"use client";

import { formatLedger, type ReportEnvelope } from "@emerald/sdk";
import { AnimatePresence, motion } from "motion/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { t } from "@/lib/messages";
import { api, useScan } from "@/lib/use-scan";
import { type Step, TONE, toSteps } from "@/lib/view";
import { BalanceDiff } from "./BalanceDiff";
import { EvidenceSheet } from "./EvidenceSheet";
import { Gem } from "./Gem";
import type { Range } from "./LedgerSeries";
import { RecordConsent } from "./RecordConsent";
import { RunProgress } from "./RunProgress";
import { ShareControl } from "./ShareControl";
import { StepsTable } from "./StepsTable";
import { Button, CopyId, ErrorNote, useAmounts } from "./ui";
import { VerdictHeader } from "./VerdictHeader";

const LedgerSeries = dynamic(() => import("./LedgerSeries"), { ssr: false, loading: () => <div className="chart" /> });

/** Ledger range from the address bar, so back and forward restore it. */
function useRange(steps: Step[]): [Range, (range: Range) => void] {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [from, to] = [Number(params.get("from")), Number(params.get("to"))];
  const valid = from < to && steps.some((s) => s.ledger === from) && steps.some((s) => s.ledger === to);
  return [
    valid ? { from, to } : null,
    (range) => router.replace(range ? `${path}?from=${range.from}&to=${range.to}` : path, { scroll: false }),
  ];
}

export function ReportView({ envelope, registryId }: { envelope: ReportEnvelope; registryId: string | null }) {
  const { report } = envelope;
  const amounts = useAmounts(report);
  const steps = toSteps(report);
  const [range, setRange] = useRange(steps);
  const [open, setOpen] = useState<Step | null>(null);
  const scan = useScan();
  const ledger = (value: number) => formatLedger(value, "en");
  const visible = range ? steps.filter((step) => step.ledger >= range.from && step.ledger <= range.to) : steps;
  const { coverage } = report;
  const date = (value: string) => new Date(value).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

  if (scan.busy) return <RunProgress run={scan.run} onCancel={scan.cancel} />;
  return (
    <AnimatePresence initial={false} mode="wait">
      <motion.div
        key={report.reportId} className="stack" style={{ gap: 40 }}
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.14 } }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
        <section className="panel stack">
          <div className="row between" style={{ flexWrap: "nowrap", alignItems: "start" }}>
            <VerdictHeader report={report} />
            <div className="report-gem"><Gem state={TONE[report.status]} /></div>
          </div>
          <BalanceDiff report={report} />
          {steps.length > 1 && (
            <figure className="stack" style={{ gap: 8 }}>
              <figcaption className="row between">
                <h2>{t.chart.title}</h2>
                <label className="row small">
                  {t.chart.range}
                  <select
                    className="select" style={{ width: "auto", minHeight: 44 }}
                    value={range ? `${range.from}-${range.to}` : ""}
                    onChange={(event) => {
                      const [from, to] = event.target.value.split("-").map(Number);
                      setRange(from && to ? { from, to } : null);
                    }}
                  >
                    <option value="">{t.chart.all}</option>
                    {steps.slice(1).map((step, index) => (
                      <option key={step.ledger} value={`${steps[index]!.ledger}-${step.ledger}`}>{ledger(steps[index]!.ledger)} – {ledger(step.ledger)}</option>
                    ))}
                  </select>
                </label>
              </figcaption>
              <LedgerSeries steps={steps} range={range} onRange={setRange} format={(raw) => amounts.number(raw)} />
              <div className="legend muted">
                <span><i />{t.cards.contract}</span>
                <span className="dashed"><i />{t.cards.index}</span>
              </div>
            </figure>
          )}
        </section>

        {scan.error ? <ErrorNote error={scan.error} /> : null}
        <section className="card stack">
          <div className="row">
            <a className="btn btn-primary" href={api.bundleUrl(report.reportId)} download aria-describedby="bundle-note">{t.actions.bundle}</a>
            {envelope.testAvailable && <a className="btn btn-plain" href={api.testUrl(report.reportId)} download>{t.actions.test}</a>}
            {envelope.nextBaselineId && (
              <Button
                onClick={() =>
                  void scan.start({
                    network: report.source.kind === "fixture" ? "fixture" : "testnet",
                    account: report.holder,
                    contractId: report.tokenId,
                    baselineId: envelope.nextBaselineId!,
                  })
                }
              >
                {t.actions.remeasure}
              </Button>
            )}
            <Link className="link" href="/scan">{t.actions.newScan}</Link>
          </div>
          <p id="bundle-note" className="small muted">
            {t.actions.bundleNote} {envelope.expiresAt && t.actions.expires(date(envelope.expiresAt))}
          </p>
          {envelope.access === "owner" && <ShareControl reportId={report.reportId} initiallyShared={envelope.shared} />}
        </section>

        <section className="card stack">
          <h2>{t.steps.title}</h2>
          <StepsTable report={report} steps={visible} onOpen={setOpen} />
        </section>

        {report.status === "MISMATCH" && (
          <section className="card stack">
            <h2>{t.causes.title}</h2>
            <div className="cols">
              <div><h3>{t.causes.model}</h3><p>{t.causes.modelText}</p></div>
              <div><h3>{t.causes.indexing}</h3><p>{t.causes.indexingText}</p></div>
            </div>
          </section>
        )}

        <details className="card">
          <summary><h2>{t.evidence.title}</h2></summary>
          <dl className="facts num">
            <div><dt>{t.evidence.source}</dt><dd>{report.source.id}</dd></div>
            <div><dt>{t.evidence.network}</dt><dd>{report.network.passphrase}</dd></div>
            <div><dt>{t.evidence.time}</dt><dd>{date(report.createdAt)}</dd></div>
            <div><dt>{t.evidence.token}</dt><dd><CopyId name={t.evidence.token} value={report.tokenId} /></dd></div>
            <div><dt>{t.evidence.holder}</dt><dd><CopyId name={t.evidence.holder} value={report.holder} /></dd></div>
            {report.fromLedger !== null && report.toLedger !== null && (
              <div><dt>{t.evidence.range}</dt><dd>{t.evidence.rangeValue(ledger(report.fromLedger), ledger(report.toLedger))}</dd></div>
            )}
            <div><dt>{t.evidence.baseline}</dt><dd>{report.baselineRaw === null ? t.cards.unknown : amounts.number(report.baselineRaw)}</dd></div>
            <div>
              <dt>{t.evidence.code}</dt>
              <dd>
                {report.codeHashes.length === 0 && t.cards.unknown}
                {report.codeHashes.map((hash) => <CopyId key={hash} name={t.evidence.code} value={hash} />)}
                {report.codeHashes.length > 1 && <p>{t.evidence.codeChanged}</p>}
              </dd>
            </div>
            <div><dt>{t.evidence.counts}</dt><dd>{report.counts.applied}</dd></div>
            <div>
              <dt>{t.evidence.gaps}</dt>
              <dd>{coverage.gaps.length ? coverage.gaps.map((gap) => (gap.from === gap.to ? ledger(gap.from) : `${ledger(gap.from)} – ${ledger(gap.to)}`)).join(", ") : t.evidence.noGaps}</dd>
            </div>
            {coverage.readErrors.length > 0 && (
              <div><dt>{t.evidence.errors}</dt><dd className="mono">{coverage.readErrors.map((entry) => `${entry.code}: ${entry.detail}`).join("; ")}</dd></div>
            )}
            <div><dt>{t.evidence.rules}</dt><dd>{report.ruleVersion}</dd></div>
            <div><dt>{t.evidence.digest}</dt><dd><CopyId name={t.evidence.digest} value={report.reportDigest} /></dd></div>
          </dl>
        </details>
        {registryId && <RecordConsent report={report} registryId={registryId} />}
        <AnimatePresence>
          {open && (
            <EvidenceSheet
              key="sheet" step={open} report={report} onClose={() => setOpen(null)}
              previous={steps[steps.findIndex((step) => step.ledger === open.ledger) - 1]}
            />
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
