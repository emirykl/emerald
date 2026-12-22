"use client";

import { type CompareBlock, compareBlock, type ReplayResult, type Report } from "@emerald/sdk";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { type LocalBundle, readLocalBundle } from "@/lib/bundle";
import { t } from "@/lib/messages";
import { api } from "@/lib/use-scan";
import { BalanceDiff } from "./BalanceDiff";
import { Button, ErrorNote, StatusText } from "./ui";

const CI = `- name: Replay the Emerald bundle
  run: emerald replay evidence/report.json`;

export function ReplayPanel({ samples }: { samples: Report[] }) {
  const find = (id: string) => samples.find((report) => report.reportId === id) ?? samples[0]!;
  const name = (report: Report) => t.lab.names[report.scenario?.id ?? ""] ?? report.reportId;
  const [chosen, setChosen] = useState(find("sample-silent-accrual").reportId);
  const [before, setBefore] = useState(find("sample-silent-accrual").reportId);
  const [after, setAfter] = useState(find("sample-compliant-accrual").reportId);
  const [local, setLocal] = useState<LocalBundle | null>(null);

  const replay = useMutation({ mutationFn: (id: string) => api.replaySample(id) });
  const compare = useMutation({ mutationFn: (ids: [string, string]) => Promise.all(ids.map((id) => api.replaySample(id))) });

  const report = find(chosen);
  // Results belong to the scenario they were requested for.
  const result: ReplayResult | undefined = replay.variables === chosen ? replay.data : undefined;
  const pair = compare.variables?.[0] === before && compare.variables[1] === after ? compare.data : undefined;
  const block: CompareBlock | null = compareBlock(find(before), find(after));

  const picker = (id: string, label: string, value: string, set: (id: string) => void) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => set(event.target.value)}>
        {samples.map((sample) => <option key={sample.reportId} value={sample.reportId}>{name(sample)}</option>)}
      </select>
    </div>
  );

  return (
    <>
      <h1>{t.lab.title}</h1>

      <section className="panel stack">
        <div className="cols">{picker("scenario", t.lab.scenario, chosen, setChosen)}</div>
        <div><span className="tag">{report.scenario?.synthetic ? t.network.fixture : t.recorded}</span></div>
        <div className="row">
          <Button look="primary" disabled={replay.isPending} onClick={() => replay.mutate(chosen)}>
            {replay.isPending ? t.lab.running : t.lab.rerun}
          </Button>
          <a className="btn btn-plain" href={api.testUrl(chosen)} download>{t.actions.test}</a>
          <Link className="link" href={`/reports/${chosen}`}>{t.lab.openReport}</Link>
        </div>
        <div className="stack" aria-live="polite">
          <dl className="facts num">
            <div><dt>{t.lab.expected}</dt><dd>{report.scenario && <StatusText status={report.scenario.expectedStatus} />}</dd></div>
            {result && <div><dt>{t.lab.observed}</dt><dd><StatusText status={result.report.status} /></dd></div>}
            {result && <div><dt>{t.lab.exit}</dt><dd>{result.exitCode}</dd></div>}
          </dl>
          {result && <BalanceDiff report={result.report} />}
          {replay.error ? <ErrorNote error={replay.error} /> : null}
        </div>
      </section>

      <section className="card stack">
        <h2>{t.lab.compareTitle}</h2>
        <div className="cols">
          {picker("before", t.lab.before, before, setBefore)}
          {picker("after", t.lab.after, after, setAfter)}
        </div>
        <div className="row">
          <Button disabled={block !== null || compare.isPending} aria-describedby={block ? "block" : undefined} onClick={() => compare.mutate([before, after])}>
            {compare.isPending ? t.lab.running : t.lab.compare}
          </Button>
          {block && <p id="block">{t.lab.blocks[block]}</p>}
        </div>
        <div aria-live="polite">
          {pair && !block && (
            <div className="cols">
              {pair.map(({ report: side }, index) => (
                <div className="panel stack compare" key={index}>
                  <h3>{index === 0 ? t.lab.before : t.lab.after}: {name(side)}</h3>
                  <StatusText status={side.status} />
                  <BalanceDiff report={side} />
                </div>
              ))}
            </div>
          )}
          {compare.error ? <ErrorNote error={compare.error} /> : null}
        </div>
      </section>

      <div className="cols">
        <section className="card stack" style={{ alignContent: "start" }}>
          <h2>{t.lab.localTitle}</h2>
          <p>{t.lab.localText}</p>
          <div>
            <label className="btn btn-plain file">
              {t.lab.choose}
              <input
                type="file" accept=".zip,application/zip"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) setLocal(await readLocalBundle(file));
                }}
              />
            </label>
          </div>
          <div aria-live="polite">
            {local?.ok === true && (
              <div className="notice"><p>{t.lab.localOk}</p><p>{t.lab.recordedResult}: <StatusText status={local.report.status} /></p></div>
            )}
            {local?.ok === false && <p className="notice diff">{local.reason === "big" ? t.lab.localBig : t.lab.localBad}</p>}
          </div>
        </section>
        <section className="card stack" style={{ alignContent: "start" }}>
          <h2>{t.lab.ciTitle}</h2>
          <p>{t.lab.ciText}</p>
          <pre tabIndex={0}>{CI}</pre>
        </section>
      </div>
    </>
  );
}
