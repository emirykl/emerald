"use client";

import type { Report } from "@emerald/sdk";
import { t } from "@/lib/messages";
import { useAmounts } from "./ui";

type Values = Pick<Report, "indexedRaw" | "contractRaw" | "deltaRaw" | "decimals" | "status">;

export function BalanceDiff({ report }: { report: Values & { scenario?: unknown } }) {
  const { number } = useAmounts(report);
  const cards = [
    ["index", report.indexedRaw],
    ["contract", report.contractRaw],
    ["delta", report.deltaRaw],
  ] as const;
  return (
    <dl className="values">
      {cards.map(([name, raw]) => {
        const text = raw === null ? t.cards.unknown : number(raw, name === "delta");
        return (
          <div className="value" key={name} data-tone={name === "delta" && report.status === "MISMATCH" ? "diff" : undefined}>
            <dt className="small">{t.cards[name]}</dt>
            <dd><strong className={text.length > 13 ? "long" : undefined}>{text}</strong></dd>
          </div>
        );
      })}
    </dl>
  );
}
