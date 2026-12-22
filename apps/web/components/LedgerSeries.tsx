"use client";

import { formatLedger } from "@emerald/sdk";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { t } from "@/lib/messages";
import { ratio, segments, type Step } from "@/lib/view";

export type Range = { from: number; to: number } | null;
type Props = { steps: Step[]; range: Range; onRange: (range: Range) => void; format: (raw: string) => string };

const HEIGHT = 232;
const PAD = { top: 24, bottom: 32, side: 12 };

/** The steps table repeats every value, so this drawing is one labelled image. */
export default function LedgerSeries({ steps, range, onRange, format }: Props) {
  const still = useReducedMotion();
  const clip = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const known = steps.flatMap((step) => [step.indexed, step.contract]).filter((raw) => raw !== null).map(BigInt);
  const min = known.reduce((a, b) => (b < a ? b : a), known[0] ?? 0n);
  const max = known.reduce((a, b) => (b > a ? b : a), known[0] ?? 0n);
  const x = (index: number) => PAD.side + (index / Math.max(steps.length - 1, 1)) * (width - 2 * PAD.side);
  const y = (raw: string) => PAD.top + (1 - ratio(BigInt(raw), min, max)) * (HEIGHT - PAD.top - PAD.bottom);

  const indexed = steps.map((step, index) => ({ ...step, index }));
  const lines = (field: "contract" | "indexed") =>
    segments(indexed, (step) => step[field] !== null).map((part) => part.map((step) => `${x(step.index)},${y(step[field]!)}`));
  const first = steps[0]!;
  const last = steps.at(-1)!;
  // On a narrow screen only the two ends are labelled.
  const every = Math.max(1, Math.ceil((steps.length * 84) / Math.max(width, 1)));

  const draw = (field: "contract" | "indexed", color: string, dash?: string) =>
    lines(field).map((points) =>
      points.length === 1 ? (
        <circle key={points[0]} cx={points[0]!.split(",")[0]} cy={points[0]!.split(",")[1]} r="4" fill={color} />
      ) : (
        <polyline key={points[0]} points={points.join(" ")} fill="none" stroke={color} strokeWidth="3" strokeDasharray={dash} strokeLinejoin="round" />
      ),
    );

  return (
    <div className="chart" ref={box}>
      {width > 0 && (
        <svg height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={t.chart.summary(formatLedger(first.ledger, "en"), formatLedger(last.ledger, "en"))}>
          <defs>
            <clipPath id={clip}>
              <motion.rect y="0" height={HEIGHT} x="0" initial={still ? false : { width: 0 }} animate={{ width }} transition={{ duration: 0.42, ease: "easeOut" }} />
            </clipPath>
          </defs>
          <line x1={PAD.side} x2={width - PAD.side} y1={HEIGHT - PAD.bottom} y2={HEIGHT - PAD.bottom} stroke="#4d7a68" />
          <text x={PAD.side} y={12}>{format(max.toString())}</text>
          {min !== max && <text x={PAD.side} y={HEIGHT - PAD.bottom - 6}>{format(min.toString())}</text>}
          {steps.slice(1).map((step, index) => {
            const from = steps[index]!.ledger;
            const active = range !== null && from >= range.from && step.ledger <= range.to;
            const only = range?.from === from && range.to === step.ledger;
            return (
              <rect
                key={step.ledger} className="band" x={x(index)} width={x(index + 1) - x(index)} y={PAD.top - 8} height={HEIGHT - PAD.top - PAD.bottom + 8}
                style={active ? { fill: "rgb(95 227 174 / 0.14)" } : undefined}
                onClick={() => onRange(only ? null : { from, to: step.ledger })}
              />
            );
          })}
          <g clipPath={`url(#${clip})`} style={{ pointerEvents: "none" }}>
            {draw("contract", "#5fe3ae")}
            {draw("indexed", "#ffb45e", "7 6")}
          </g>
          {steps.map((step, index) =>
            index === 0 || index === steps.length - 1 || (index % every === 0 && steps.length - 1 - index >= every) ? (
              <text key={step.ledger} x={x(index)} y={HEIGHT - 10} textAnchor={index === 0 ? "start" : index === steps.length - 1 ? "end" : "middle"}>
                {formatLedger(step.ledger, "en")}
              </text>
            ) : null,
          )}
        </svg>
      )}
    </div>
  );
}
