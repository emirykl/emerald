import { formatAmount, formatLedger, type ReportListItem } from "@emerald/sdk";
import type { Metadata } from "next";
import Link from "next/link";
import { StatusText } from "@/components/ui";
import { t } from "@/lib/messages";
import { serverApi } from "@/lib/server";

export const metadata: Metadata = { title: t.reports.title };

export default async function ReportsPage() {
  const items = await (await serverApi()).listReports();
  const own = items.filter((item) => item.access === "owner");
  const samples = items.filter((item) => item.access === "sample");

  const list = (entries: ReportListItem[]) => (
    <ul className="list">
      {entries.map((item) => (
        <li key={item.reportId}>
          <Link href={`/reports/${item.reportId}`}>
            <span className="name">{t.lab.names[item.reportId.replace("sample-", "")] ?? item.tokenLabel ?? `${item.tokenId.slice(0, 6)}…${item.tokenId.slice(-6)}`}</span>
            <StatusText status={item.status} />
            <span className="num muted">
              {item.deltaRaw !== null && `${formatAmount(item.deltaRaw, item.decimals ?? 0, "en", { sign: true })} / `}
              {item.toLedger !== null && formatLedger(item.toLedger, "en")}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <h1>{t.reports.title}</h1>
      <section className="card stack">
        <h2>{t.reports.own}</h2>
        {own.length ? list(own) : <p>{t.reports.empty} <Link href="/scan">{t.actions.newScan}</Link></p>}
      </section>
      <section className="card stack"><h2>{t.reports.samples}</h2>{list(samples)}</section>
    </>
  );
}
