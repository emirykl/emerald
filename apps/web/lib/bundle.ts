import type { Manifest, Report } from "@emerald/sdk";
import { strFromU8, unzip } from "fflate";

const LIMIT = 10 * 1024 * 1024;
const NAMES = ["report.json", "observations.json", "events.ndjson"] as const;

export type LocalBundle = { ok: true; report: Report } | { ok: false; reason: "big" | "bad" };

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Checks file digests in the browser. It does not recompute the result. */
export async function readLocalBundle(file: Blob): Promise<LocalBundle> {
  if (file.size > LIMIT) return { ok: false, reason: "big" };
  try {
    const packed = new Uint8Array(await file.arrayBuffer());
    let total = 0;
    const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
      unzip(
        packed,
        {
          filter: (entry) => {
            total += entry.originalSize;
            if (total > LIMIT) throw new RangeError("too large");
            return true;
          },
        },
        (error, data) => (error ? reject(error) : resolve(data)),
      ),
    );
    const files = new Map(Object.entries(entries).map(([name, data]) => [name.split("/").pop()!, data]));
    const manifest = JSON.parse(strFromU8(files.get("manifest.json")!)) as Manifest;
    if (manifest.files.map((entry) => entry.name).join() !== NAMES.join()) return { ok: false, reason: "bad" };
    for (const { name, sha256 } of manifest.files) {
      const digest = hex(await crypto.subtle.digest("SHA-256", files.get(name)! as BufferSource));
      if (digest !== sha256) return { ok: false, reason: "bad" };
    }
    const report = JSON.parse(strFromU8(files.get("report.json")!)) as Report;
    if (!["MATCH", "MISMATCH", "INCONCLUSIVE"].includes(report.status)) return { ok: false, reason: "bad" };
    return { ok: true, report };
  } catch (error) {
    return { ok: false, reason: error instanceof RangeError ? "big" : "bad" };
  }
}
