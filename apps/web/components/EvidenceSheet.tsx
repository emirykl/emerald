"use client";

import { formatLedger, type Report } from "emerald-sdk";
import { motion } from "motion/react";
import { useEffect, useRef } from "react";
import { t } from "@/lib/messages";
import { useWide } from "@/lib/use-wide";
import { explorerTx, type Step } from "@/lib/view";
import { Button, CopyId, useAmounts } from "./ui";

const FOCUSABLE = "a[href], button:not([disabled]), [tabindex='0']";

type Props = { step: Step; previous: Step | undefined; report: Report; onClose: () => void };

export function EvidenceSheet({ step, previous, report, onClose }: Props) {
  const { number } = useAmounts(report);
  const wide = useWide();
  const sheet = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    sheet.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") return close.current();
      if (event.key !== "Tab") return;
      const items = [...(sheet.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
      const [first, last] = [items[0], items.at(-1)];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === sheet.current)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = overflow;
      opener?.focus();
    };
  }, []);

  const show = (raw: string | null) => (raw === null ? t.cards.unknown : number(raw));
  const unexplained =
    step.movements.length === 0 && step.contract !== null && previous !== undefined && previous.contract !== null && step.contract !== previous.contract;
  const offset = wide ? { x: 24 } : { y: 16 };

  return (
    <>
      <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }} />
      <motion.div
        ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabIndex={-1}
        initial={{ opacity: 0, ...offset }} animate={{ opacity: 1, x: 0, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.14 } }}
        transition={{ type: "spring", stiffness: 380, damping: 36, mass: 0.85 }}
      >
        <div className="row between">
          <h2 id="sheet-title" className="num">{t.sheet.title(formatLedger(step.ledger, "en"))}</h2>
          <Button onClick={onClose}>{t.sheet.close}</Button>
        </div>
        <dl className="facts num">
          <div><dt>{t.cards.contract}</dt><dd>{step.contract === null ? t.steps.unobserved : number(step.contract)}</dd></div>
          <div><dt>{t.cards.index}</dt><dd>{show(step.indexed)}</dd></div>
        </dl>
        {step.movements.length === 0 && !step.isStart && <p className="notice">{unexplained ? t.sheet.noEventDiff : t.sheet.noEvent}</p>}
        {step.movements.map((movement) => (
          <section key={movement.eventId}>
            <h3>{t.kinds[movement.kind]} <span className="num">{number(movement.netRaw, true)}</span></h3>
            <dl className="facts num">
              <div><dt>{t.sheet.before}</dt><dd>{show(movement.beforeRaw)}</dd></div>
              <div><dt>{t.sheet.after}</dt><dd>{show(movement.afterRaw)}</dd></div>
              {movement.from && <div><dt>{t.sheet.from}</dt><dd><CopyId name={t.sheet.from} value={movement.from} /></dd></div>}
              {movement.to && <div><dt>{t.sheet.to}</dt><dd><CopyId name={t.sheet.to} value={movement.to} /></dd></div>}
              {movement.muxedId && <div><dt>{t.sheet.muxed}</dt><dd className="mono">{movement.muxedId}</dd></div>}
              <div><dt>{t.sheet.eventId}</dt><dd className="mono">{movement.eventId}</dd></div>
              <div>
                <dt>{t.sheet.tx}</dt>
                <dd><CopyId name={t.sheet.tx} value={movement.txHash} href={explorerTx(report, movement.txHash)} /></dd>
              </div>
            </dl>
          </section>
        ))}
      </motion.div>
    </>
  );
}
