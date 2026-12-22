"use client";

import { createClient, EmeraldApiError, type Run, type ScanRequest } from "@emerald/sdk";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { pollInterval } from "./view";

export const api = createClient({ baseUrl: "/api" });

type Active = { network: string; run: Run; startedAt: number };

/**
 * Starts a scan and follows it. Starting another one aborts and cancels the
 * first. Results are keyed by run id, so a late answer cannot replace a newer
 * scan.
 */
export function useScan() {
  const router = useRouter();
  const [active, setActive] = useState<Active | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<unknown>(null);
  const [cancelled, setCancelled] = useState(false);
  const request = useRef<AbortController | null>(null);
  // Kept after a failed attempt: repeating the same request reuses its key.
  const key = useRef<{ body: string; value: string } | null>(null);

  const poll = useQuery({
    queryKey: ["run", active?.network, active?.run.runId, "1.0"],
    queryFn: ({ signal }) => api.getRun(active!.run.runId, signal),
    enabled: active !== null,
    initialData: active?.run,
    initialDataUpdatedAt: active?.startedAt,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchIntervalInBackground: false,
    refetchInterval: ({ state }) => {
      const error = state.error;
      if (error instanceof EmeraldApiError && error.status === 404) return false;
      const wait = error instanceof EmeraldApiError ? error.retryAfter : null;
      return pollInterval(state.data, Date.now() - (active?.startedAt ?? 0), wait);
    },
  });
  const run = active ? (poll.data ?? active.run) : null;

  const reportId = run?.status === "complete" ? run.reportId : null;
  useEffect(() => {
    if (reportId) router.push(`/reports/${reportId}`);
  }, [reportId, router]);
  useEffect(() => () => request.current?.abort(), []);

  function drop() {
    request.current?.abort();
    if (run && (run.status === "queued" || run.status === "running")) {
      void api.cancelRun(run.runId).catch(() => {});
    }
    setActive(null);
  }

  async function start(body: ScanRequest) {
    drop();
    setCancelled(false);
    setStartError(null);
    setStarting(true);
    const controller = new AbortController();
    request.current = controller;
    const text = JSON.stringify(body);
    if (key.current?.body !== text) key.current = { body: text, value: crypto.randomUUID() };
    try {
      const started = await api.startScan(body, key.current.value, controller.signal);
      key.current = null;
      if (controller.signal.aborted) return void api.cancelRun(started.runId).catch(() => {});
      setActive({ network: body.network, run: started, startedAt: Date.now() });
    } catch (error) {
      if (controller.signal.aborted) return;
      setStartError(error);
    } finally {
      if (request.current === controller) setStarting(false);
    }
  }

  function cancel() {
    drop();
    setStarting(false);
    setCancelled(true);
  }

  const failed = run?.status === "failed";
  const error =
    startError ??
    (failed ? new EmeraldApiError(200, { code: run.errorCode ?? "INTERNAL", message: "run failed" }, null) : null) ??
    (poll.error instanceof EmeraldApiError && poll.error.status === 404 ? poll.error : null);
  const busy = starting || (active !== null && !failed && run?.status !== "cancelled" && !error);
  return { start, cancel, run, busy, cancelled, error };
}
