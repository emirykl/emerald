"use client";

import { formatLedger, type Report } from "@emerald/sdk";
import { t } from "@/lib/messages";
import type { Step } from "@/lib/view";
import { useAmounts } from "./ui";

export function StepsTable({ report, steps, onOpen }: { report: Report; steps: Step[]; onOpen: (step: Step) => void }) {
  const { number } = useAmounts(report);
  const show = (raw: string | null, missing: string) => (raw === null ? missing : number(raw));
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">{t.steps.ledger}</th>
          <th scope="col">{t.steps.event}</th>
          <th scope="col">{t.steps.net}</th>
          <th scope="col">{t.cards.index}</th>
          <th scope="col">{t.cards.contract}</th>
          <th scope="col">{t.steps.result}</th>
          <th scope="col" className="end">{t.steps.details}</th>
        </tr>
      </thead>
      <tbody>
        {steps.map((step) => {
          const net = step.movements.reduce((sum, movement) => sum + BigInt(movement.netRaw), 0n).toString();
          const differs = step.delta !== null && step.delta !== "0";
          const ledger = formatLedger(step.ledger, "en");
          return (
            <tr key={step.ledger}>
              <td data-label={t.steps.ledger}>{ledger}</td>
              <td data-label={t.steps.event}>
                {step.isStart ? t.steps.start : step.movements.map((m) => t.kinds[m.kind]).join(", ") || t.steps.none}
              </td>
              <td data-label={t.steps.net}>{step.movements.length ? number(net, true) : "–"}</td>
              <td data-label={t.cards.index}>{show(step.indexed, t.steps.unknown)}</td>
              <td data-label={t.cards.contract}>{show(step.contract, t.steps.unobserved)}</td>
              <td data-label={t.steps.result}>
                <span className="status" data-tone={differs ? "diff" : step.delta === null ? "unknown" : "match"}>
                  {step.delta === null ? t.steps.unknown : differs ? number(step.delta, true) : t.steps.equal}
                </span>
              </td>
              <td className="end">
                <button type="button" className="link" aria-label={t.steps.open(ledger)} onClick={() => onOpen(step)}>{t.steps.details}</button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
