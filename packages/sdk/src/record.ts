import type { Report } from "./types.ts";

export type RecordEntry = { code_hash: string; network_id: string; rule_version: string; token: string };

/**
 * What an on-chain record would contain, or null when the report cannot be
 * recorded. Every field is checked, because the values end up in a command.
 * The inspected holder is left out on purpose.
 */
export function recordEntry(report: Report): RecordEntry | null {
  const code = report.codeHashes.at(-1);
  const hex = /^[0-9a-f]{64}$/;
  const valid =
    report.source.kind === "rpc" &&
    code !== undefined &&
    hex.test(code) &&
    hex.test(report.network.id) &&
    hex.test(report.reportDigest) &&
    /^C[A-Z2-7]{55}$/.test(report.tokenId) &&
    /^\d+\.\d+$/.test(report.ruleVersion);
  if (!valid) return null;
  return { code_hash: code, network_id: report.network.id, rule_version: report.ruleVersion, token: report.tokenId };
}

/** Command for the publisher to run with their own key. Emerald never signs. */
export function recordCommand(report: Report, registryId: string): string | null {
  const entry = recordEntry(report);
  if (!entry || !/^C[A-Z2-7]{55}$/.test(registryId)) return null;
  return [
    `stellar contract invoke --id ${registryId} --source-account YOUR_KEY --network testnet`,
    `-- record --publisher YOUR_KEY --digest ${report.reportDigest}`,
    `--entry '${JSON.stringify(entry)}'`,
  ].join(" \\\n  ");
}
