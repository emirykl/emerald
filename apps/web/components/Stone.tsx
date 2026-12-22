"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { drawStone } from "@/lib/stone";

/** Canvas that stays invisible until its first frame, so the still image below shows through. */
export function Stone({ backdrop = false, speed = 1 }: { backdrop?: boolean; speed?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pace = useRef(speed);
  const still = useReducedMotion() ?? false;
  const [ready, setReady] = useState(false);
  useEffect(() => { pace.current = speed; }, [speed]);
  useEffect(() => {
    const stop = drawStone(canvas.current!, { backdrop, still }, () => pace.current);
    setReady(stop !== null);
    return () => stop?.();
  }, [backdrop, still]);
  return <canvas ref={canvas} className={backdrop ? "backdrop-canvas" : "gem-canvas"} data-ready={ready} aria-hidden="true" />;
}
