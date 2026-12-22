"use client";

import { formatLedger, type Report } from "@emerald/sdk";
import { t } from "@/lib/messages";
import { isFirstReading } from "@/lib/view";
import { useAmounts } from "./ui";

export function VerdictHeader({ report }: { report: Report }) {
  const amounts = useAmounts(report);
  const ledger = (value: number) => formatLedger(value, "en");
  const { divergence: d, deltaRaw } = report;
  const first = isFirstReading(report);
  const origin = report.source.kind !== "fixture" && report.scenario ? t.recorded : null;

  const lines: string[] = [];
  if (first) lines.push(t.explain.first);
  else if (report.status === "MISMATCH" && deltaRaw) {
    const amount = amounts.withUnit(deltaRaw.replace("-", ""));
    lines.push(deltaRaw.startsWith("-") ? t.explain.less(amount) : t.explain.more(amount));
  } else if (report.status === "MATCH") lines.push(t.explain.match);
  if (d) {
    lines.push(d.exact ? t.explain.exact(ledger(d.firstDiffLedger)) : t.explain.range(ledger(d.lastMatchLedger), ledger(d.firstDiffLedger)));
    if (report.status === "MATCH") lines.push(t.explain.recovered);
  }

  return (
    <header className="verdict">
      <div className="row">
        {report.tokenLabel && <span className="tag">{report.tokenLabel}</span>}
        {report.toLedger !== null && <span className="tag num">{t.steps.ledger} {ledger(report.toLedger)}</span>}
        <span className="tag">{t.network[report.source.kind === "fixture" ? "fixture" : "testnet"]}</span>
      </div>
      <h1>{first ? t.firstReading : t.status[report.status]}</h1>
      <div>{lines.map((line) => <p key={line}>{line}</p>)}</div>
      {report.status === "INCONCLUSIVE" && !first && (
        <ul className="notice" aria-label={t.reasons.title} style={{ listStyle: "none" }}>
          {report.reasonCodes.map((code) => <li key={code}>{t.reasons[code]} <code className="mono muted">{code}</code></li>)}
        </ul>
      )}
      {origin && <p className="small muted">{origin}</p>}
    </header>
  );
}
