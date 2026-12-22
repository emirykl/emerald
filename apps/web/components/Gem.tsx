"use client";

import { motion, useReducedMotion } from "motion/react";
import { Stone } from "./Stone";

/** Octagon with cut corners, centred on (140, 105). */
function ring(halfWidth: number, halfHeight: number, cut: number): [number, number][] {
  const [l, r, t, b] = [140 - halfWidth, 140 + halfWidth, 105 - halfHeight, 105 + halfHeight];
  return [[l + cut, t], [r - cut, t], [r, t + cut], [r, b - cut], [r - cut, b], [l + cut, b], [l, b - cut], [l, t + cut]];
}
const points = (list: [number, number][]) => list.map((p) => p.join(",")).join(" ");

const RINGS = [ring(130, 95, 46), ring(104, 71, 33), ring(76, 45, 19)];
// Light falls from the upper left. One tone per side, for the outer and inner step.
const TONES = [
  ["#8fdcb9", "#3f9f7c", "#0f6b50", "#0a5540", "#08483a", "#0d6149", "#2f8d6b", "#c4f4de"],
  ["#4fb28d", "#1c7a5c", "#0b5a44", "#084838", "#0c5c46", "#147054", "#1f8062", "#7fd3ae"],
];
const FACETS = [0, 1].flatMap((step) =>
  RINGS[step]!.map((corner, i) => {
    const next = (i + 1) % 8;
    return { fill: TONES[step]![i]!, points: points([corner, RINGS[step]![next]!, RINGS[step + 1]![next]!, RINGS[step + 1]![i]!]) };
  }),
);

export type GemState = "idle" | "scanning" | "match" | "diff" | "unknown";

/** The inner face stands for the contract, the outer outline for the events. */
export function Gem({ state = "idle" }: { state?: GemState }) {
  const still = useReducedMotion();
  const outline = {
    idle: { x: 0, y: 0 },
    scanning: { x: 0, y: 0 },
    match: { x: 0, y: 0 },
    diff: { x: 9, y: 9 },
    unknown: { x: 0, y: 0 },
  }[state];
  return (
    <div className="gem" aria-hidden="true">
    <svg className="gem-still" viewBox="0 0 280 210" focusable="false">
      {FACETS.map((facet) => <polygon key={facet.points} {...facet} stroke="#0a4635" strokeWidth="0.75" />)}
      <polygon points={points(RINGS[2]!)} fill="#075e47" stroke="#aaeacc" strokeWidth="1.5" />
    </svg>
    <Stone speed={state === "scanning" ? 5 : 1} />
    <motion.svg
      className="gem-outline"
      viewBox="0 0 280 210"
      aria-hidden="true"
      focusable="false"
      initial={still ? false : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
    >
      <defs>
        <clipPath id="gem-clip"><polygon points={points(RINGS[0]!)} /></clipPath>
      </defs>
      {state === "scanning" && !still && (
        <g clipPath="url(#gem-clip)">
          <motion.rect
            y="-20" width="26" height="250" fill="#ffffff" opacity="0.45" transform="skewX(-18)"
            initial={{ x: -20 }} animate={{ x: 380 }} transition={{ duration: 1.1, ease: "easeInOut" }}
          />
        </g>
      )}
      {state !== "idle" && <motion.polygon
        points={points(ring(134, 99, 48))}
        fill="none"
        stroke={state === "diff" ? "#ffcf94" : "#bccdc4"}
        strokeWidth="2"
        strokeDasharray={state === "unknown" ? "9 8" : undefined}
        initial={false}
        animate={outline}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      />}
    </motion.svg>
    </div>
  );
}

export function GemMark() {
  return (
    <svg width="28" height="21" viewBox="0 0 280 210" aria-hidden="true" focusable="false">
      <polygon points={points(RINGS[0]!)} fill="#17a673" />
      <polygon points={points(RINGS[2]!)} fill="#c4f4de" />
    </svg>
  );
}
