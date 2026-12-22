import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Observations, RawEvent, Report } from "@emerald/sdk";
import type { BundleFile } from "./engine.ts";

export type Sample = {
  id: string;
  directory: string;
  report: Report;
  observations: Observations;
  events: RawEvent[];
  files: BundleFile[];
};

const FILES = ["report.json", "observations.json", "events.ndjson", "manifest.json"];

/** Loads every committed bundle under `fixtures/`, keyed by report id. */
export async function loadSamples(root: string): Promise<Map<string, Sample>> {
  const samples = new Map<string, Sample>();
  const entries = await readdir(root, { withFileTypes: true });
  for (const { name } of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const directory = join(root, name);
    const files = await Promise.all(
      FILES.map(async (file) => ({ name: file, content: await readFile(join(directory, file), "utf8") })),
    );
    const [report, observations, events] = files.map((file) => file.content);
    const parsed = JSON.parse(report!) as Report;
    samples.set(parsed.reportId, {
      id: parsed.reportId,
      directory,
      report: parsed,
      observations: JSON.parse(observations!) as Observations,
      events: events!.split("\n").filter(Boolean).map((line) => JSON.parse(line) as RawEvent),
      files,
    });
  }
  return samples;
}
