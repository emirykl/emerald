import { formatLedger } from "@emerald/sdk";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BalanceDiff } from "@/components/BalanceDiff";
import { t } from "@/lib/messages";
import { orNull, serverApi } from "@/lib/server";

export const metadata: Metadata = { robots: { index: false } };

export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const summary = await orNull((await serverApi()).getShared((await params).token));
  if (!summary) notFound();
  return (
    <section className="panel stack">
      <p className="muted">{t.shared}</p>
      <h1>{t.status[summary.status]}</h1>
      {summary.status === "MATCH" && <p>{t.explain.match}</p>}
      <BalanceDiff report={summary} />
      <dl className="facts num">
        <div><dt>{t.evidence.holder}</dt><dd className="mono">{summary.holderShort}</dd></div>
        <div><dt>{t.evidence.token}</dt><dd className="mono">{summary.tokenId}</dd></div>
        <div><dt>{t.evidence.network}</dt><dd>{summary.networkPassphrase}</dd></div>
        {summary.fromLedger !== null && summary.toLedger !== null && (
          <div><dt>{t.evidence.range}</dt><dd>{t.evidence.rangeValue(formatLedger(summary.fromLedger, "en"), formatLedger(summary.toLedger, "en"))}</dd></div>
        )}
        <div><dt>{t.evidence.digest}</dt><dd className="mono">{summary.reportDigest}</dd></div>
      </dl>
    </section>
  );
}
