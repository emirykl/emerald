import type {
  ApiError,
  AppInfo,
  ReplayResult,
  ReportEnvelope,
  ReportListItem,
  Run,
  ScanRequest,
  SharedSummary,
  TokenInfo,
} from "./types.ts";

export class EmeraldApiError extends Error {
  readonly status: number;
  readonly body: ApiError;
  /** Seconds, when the server asked for a delay. */
  readonly retryAfter: number | null;

  constructor(status: number, body: ApiError, retryAfter: number | null) {
    super(`${body.code}: ${body.message}`);
    this.name = "EmeraldApiError";
    this.status = status;
    this.body = body;
    this.retryAfter = retryAfter;
  }
}

type Options = { baseUrl?: string; headers?: Record<string, string>; fetch?: typeof fetch };
type Call = { method?: string; body?: unknown; signal?: AbortSignal; headers?: Record<string, string> };

export function createClient({ baseUrl = "", headers = {}, fetch: send = fetch }: Options = {}) {
  async function call<T>(path: string, init: Call = {}): Promise<T> {
    const response = await send(`${baseUrl}/v1${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...headers,
        ...init.headers,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
      cache: "no-store",
    });
    if (response.ok) {
      return (response.status === 204 ? undefined : await response.json()) as T;
    }
    const fallback: ApiError = { code: "UNAVAILABLE", message: `HTTP ${response.status}` };
    const body = (await response.json().catch(() => fallback)) as ApiError;
    const retry = Number(response.headers.get("retry-after"));
    throw new EmeraldApiError(
      response.status,
      typeof body?.code === "string" ? body : fallback,
      Number.isFinite(retry) && retry > 0 ? retry : null,
    );
  }
  const id = encodeURIComponent;

  return {
    info: (signal?: AbortSignal) => call<AppInfo>("/info", { signal }),
    startScan: (body: ScanRequest, idempotencyKey: string, signal?: AbortSignal) =>
      call<Run>("/scans", {
        method: "POST",
        body,
        signal,
        headers: { "idempotency-key": idempotencyKey },
      }),
    getRun: (runId: string, signal?: AbortSignal) => call<Run>(`/scans/${id(runId)}`, { signal }),
    cancelRun: (runId: string) => call<Run>(`/scans/${id(runId)}/cancel`, { method: "POST" }),
    listReports: (signal?: AbortSignal) => call<ReportListItem[]>("/reports", { signal }),
    getReport: (reportId: string, signal?: AbortSignal) =>
      call<ReportEnvelope>(`/reports/${id(reportId)}`, { signal }),
    share: (reportId: string) =>
      call<{ token: string }>(`/reports/${id(reportId)}/share`, { method: "POST" }),
    revokeShare: (reportId: string) =>
      call<void>(`/reports/${id(reportId)}/share`, { method: "DELETE" }),
    getShared: (token: string, signal?: AbortSignal) =>
      call<SharedSummary>(`/shared/${id(token)}`, { signal }),
    replaySample: (sampleId: string, signal?: AbortSignal) =>
      call<ReplayResult>("/replays", { method: "POST", body: { sampleId }, signal }),
    inspectToken: (contractId: string, signal?: AbortSignal) =>
      call<TokenInfo>(`/tokens/${id(contractId)}`, { signal }),
    bundleUrl: (reportId: string) => `${baseUrl}/v1/reports/${id(reportId)}/bundle`,
    testUrl: (reportId: string) => `${baseUrl}/v1/reports/${id(reportId)}/test`,
  };
}

export type EmeraldClient = ReturnType<typeof createClient>;
