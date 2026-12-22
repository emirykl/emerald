"use client";

import type { Run, RunPhase } from "@emerald/sdk";
import { useEffect, useRef } from "react";
import { t } from "@/lib/messages";
import { Button } from "./ui";

const ORDER: RunPhase[] = ["baseline", "aligning", "events", "evaluating"];

export function RunProgress({ run, onCancel }: { run: Run | null; onCancel: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const at = run?.phase ? ORDER.indexOf(run.phase) : -1;
  return (
    <section className="card stack" aria-labelledby="progress">
      <h2 id="progress" ref={heading} tabIndex={-1}>{t.run.title}</h2>
      <p className="sr" role="status">{run?.phase ? t.phases[run.phase] : t.run.queued}</p>
      <ol className="phases">
        {ORDER.map((phase, index) => (
          <li key={phase} data-state={index < at ? "done" : index === at ? "now" : "next"} aria-current={index === at ? "step" : undefined}>
            {t.phases[phase]}
          </li>
        ))}
      </ol>
      <div className="row between">
        <span className="muted small">{at < 0 ? t.run.queued : run && run.pages > 0 ? t.run.pages(run.pages) : ""}</span>
        <Button onClick={onCancel}>{t.run.cancel}</Button>
      </div>
    </section>
  );
}
