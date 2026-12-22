import type { Report } from "./types.ts";

export type CompareBlock = "NO_SCENARIO" | "RULE_VERSION" | "INPUTS" | "SOURCE";

/**
 * Two releases can be compared only when both ran the same actions from the
 * same start under the same rules. Returns the reason when they cannot.
 */
export function compareBlock(a: Report, b: Report): CompareBlock | null {
  if (a.ruleVersion !== b.ruleVersion || a.schemaVersion !== b.schemaVersion) return "RULE_VERSION";
  if (!a.scenario || !b.scenario) return "NO_SCENARIO";
  if (a.network.id !== b.network.id) return "SOURCE";
  if (a.scenario.inputsDigest !== b.scenario.inputsDigest) return "INPUTS";
  return null;
}
