import { randomBytes, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { StrKey } from "@stellar/stellar-sdk";
import {
  type ApiError,
  type AppInfo,
  type Manifest,
  type Report,
  type ReportEnvelope,
  type ReportListItem,
  type Run,
  type ScanRequest,
  type SharedSummary,
  type TokenInfo,
  shortId,
} from "emerald-sdk";
import { schema } from "emerald-sdk/schema";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { strToU8, zipSync } from "fflate";
import type { BundleFile, Engine } from "./engine.ts";
import type { Sample } from "./samples.ts";
import { type Source, SourceError } from "./sources/types.ts";
import { type RunRow, sha256, type Store } from "./store.ts";

const SESSION = "emerald_session";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export type ServerOptions = {
  store: Store;
  source: Source;
  engine: Engine;
  samples: Map<string, Sample>;
  info: AppInfo;
  networkId: string;
  scansPerMinute: number;
  trustProxy: number;
  clientHeader: string | null;
  secureCookie: boolean;
  log: (entry: Record<string, unknown>) => void;
};

class HttpError extends Error {
  readonly status: number;
  readonly body: ApiError;
  constructor(status: number, code: string, message: string, extra: Partial<ApiError> = {}) {
    super(message);
    this.status = status;
    this.body = { code, message, ...extra };
  }
}

const notFound = () => new HttpError(404, "NOT_FOUND", "Not found, expired, or not yours");

/** Null when usable as a holder, otherwise the reason it is refused. */
function accountProblem(value: string): string | null {
  if (StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value)) return null;
  if (/^M[A-Z2-7]{68}$/.test(value)) return "MUXED_ACCOUNT";
  if (/^W[A-Z2-7]{68}$/.test(value)) return "MUXED_CONTRACT";
  if (/^S[A-Z2-7]{55}$/.test(value)) return "SECRET_KEY";
  return "MALFORMED";
}

const toRun = (run: RunRow): Run => ({
  runId: run.id,
  status: run.status,
  phase: run.phase,
  reportId: run.report_id ?? null,
  errorCode: run.error_code,
  pages: run.pages,
  createdAt: new Date(run.created_at).toISOString(),
});

const reportOf = (files: BundleFile[]): Report =>
  JSON.parse(files.find((file) => file.name === "report.json")!.content);

const listItem = (report: Report, access: "sample" | "owner"): ReportListItem => ({
  reportId: report.reportId,
  status: report.status,
  tokenId: report.tokenId,
  tokenLabel: report.tokenLabel,
  toLedger: report.toLedger,
  deltaRaw: report.deltaRaw,
  decimals: report.decimals,
  createdAt: report.createdAt,
  access,
  networkId: report.network.id,
});

const redact = (report: Report): SharedSummary => ({
  status: report.status,
  reasonCodes: report.reasonCodes,
  holderShort: shortId(report.holder),
  tokenId: report.tokenId,
  tokenLabel: report.tokenLabel,
  fromLedger: report.fromLedger,
  toLedger: report.toLedger,
  decimals: report.decimals,
  indexedRaw: report.indexedRaw,
  contractRaw: report.contractRaw,
  deltaRaw: report.deltaRaw,
  networkPassphrase: report.network.passphrase,
  ruleVersion: report.ruleVersion,
  reportDigest: report.reportDigest,
  createdAt: report.createdAt,
});

export async function createServer(options: ServerOptions) {
  const { store, source, engine, samples, info, networkId } = options;
  const app = Fastify({
    logger: false,
    bodyLimit: 16 * 1024,
    // Trusts exactly the configured number of proxies, nearest first.
    trustProxy: (_address: string, hop: number) => hop < options.trustProxy,
    genReqId: () => randomUUID(),
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: 600,
    timeWindow: "1 minute",
    keyGenerator(request) {
      const named = options.clientHeader && request.headers[options.clientHeader];
      return typeof named === "string" && isIP(named) ? named : request.ip;
    },
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.status).send(error.body);
    const status = error.statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ code: "RATE_LIMITED", message: "Too many requests" });
    if (status < 500) return reply.code(status).send({ code: "INVALID_REQUEST", message: error.message });
    options.log({ event: "http_error", id: request.id, route: request.routeOptions.url, detail: String(error) });
    return reply.code(500).send({ code: "INTERNAL", message: "Unexpected error" });
  });
  app.setNotFoundHandler(() => {
    throw notFound();
  });
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    reply.header("x-content-type-options", "nosniff");
  });
  // Route patterns only: real URLs carry report ids and share tokens.
  app.addHook("onResponse", async (request, reply) => {
    options.log({
      event: "http",
      method: request.method,
      route: request.routeOptions.url ?? "unmatched",
      status: reply.statusCode,
      ms: Math.round(reply.elapsedTime),
    });
  });

  /** Anonymous owner. Only a hash of the cookie is ever stored. */
  function owner(request: FastifyRequest): string | null {
    const token = request.cookies[SESSION];
    return token && /^[\w-]{43}$/.test(token) ? sha256(token) : null;
  }
  function ensureOwner(request: FastifyRequest, reply: FastifyReply): string {
    const existing = owner(request);
    if (existing) return existing;
    const token = randomBytes(32).toString("base64url");
    reply.setCookie(SESSION, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: options.secureCookie,
      path: "/",
      maxAge: 30 * 24 * 3600,
    });
    return sha256(token);
  }
  const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", maxLength: 64 } } };
  type ById = { Params: { id: string } };

  async function ownedRun(request: FastifyRequest<ById>): Promise<RunRow> {
    const ownerId = owner(request);
    const { id } = request.params;
    const run = ownerId && UUID.test(id) ? await store.getRun(id, ownerId) : null;
    if (!run) throw notFound();
    return run;
  }

  async function readable(request: FastifyRequest<ById>) {
    const { id } = request.params;
    const sample = samples.get(id);
    if (sample) return { sample, files: sample.files, shared: false, observationId: null, expiresAt: null };
    const ownerId = owner(request);
    const saved = ownerId && UUID.test(id) ? await store.getReport(id, ownerId) : null;
    if (!saved) throw notFound();
    return { sample: null, ...saved };
  }

  app.get("/healthz", async () => {
    await store.ping();
    return { ok: true };
  });
  app.get("/v1/info", async () => info);
  app.get("/v1/metrics", async () => ({ network: info.network, ...(await store.metrics()) }));

  app.post<{ Body: ScanRequest }>(
    "/v1/scans",
    {
      schema: { body: schema.$defs.ScanRequest },
      config: { rateLimit: { max: options.scansPerMinute, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const { network, account, contractId, baselineId } = request.body;
      if (network !== info.network) {
        throw new HttpError(422, "NETWORK_MISMATCH", `This server reads ${info.network}`, { field: "network" });
      }
      const problem = accountProblem(account);
      if (problem) {
        throw new HttpError(422, "INVALID_ADDRESS", "Enter a G or C address", { field: "account", reason: problem });
      }
      if (!StrKey.isValidContract(contractId)) {
        throw new HttpError(422, "INVALID_ADDRESS", "Enter a contract id that starts with C", {
          field: "contractId",
          reason: "MALFORMED",
        });
      }
      const key = request.headers["idempotency-key"] ?? randomUUID();
      if (typeof key !== "string" || !/^[\w-]{8,128}$/.test(key)) {
        throw new HttpError(400, "INVALID_REQUEST", "Idempotency-Key must be 8 to 128 letters, digits, - or _");
      }
      const result = await store.createRun({
        ownerId: ensureOwner(request, reply),
        idempotencyKey: key,
        networkId,
        account,
        contractId,
        baselineId: baselineId ?? null,
      });
      switch (result.kind) {
        case "run":
          return reply.code(202).send(toRun(result.run));
        case "key_conflict":
          throw new HttpError(409, "IDEMPOTENCY_CONFLICT", "This key was used for a different request");
        case "baseline_unknown":
          throw new HttpError(422, "BASELINE_UNKNOWN", "That starting point is not available", { field: "baselineId" });
        case "queue_full":
          reply.header("retry-after", "30");
          throw new HttpError(429, "QUEUE_FULL", "The queue is full");
      }
    },
  );
  app.get<ById>("/v1/scans/:id", { schema: { params: idParams } }, async (request) => toRun(await ownedRun(request)));
  app.post<ById>("/v1/scans/:id/cancel", { schema: { params: idParams } }, async (request) => {
    const run = await ownedRun(request);
    return toRun((await store.cancelRun(run.id, run.owner_id)) ?? run);
  });

  app.get("/v1/reports", async (request): Promise<ReportListItem[]> => {
    const ownerId = owner(request);
    const own = ownerId ? await store.listReports(ownerId) : [];
    return [
      ...own.map((files) => listItem(reportOf(files), "owner")),
      ...[...samples.values()].map((sample) => listItem(sample.report, "sample")),
    ];
  });
  app.get<ById>("/v1/reports/:id", { schema: { params: idParams } }, async (request): Promise<ReportEnvelope> => {
    const found = await readable(request);
    const report = reportOf(found.files);
    return {
      report,
      access: found.sample ? "sample" : "owner",
      nextBaselineId: found.observationId,
      testAvailable: found.sample !== null && report.scenario !== null,
      shared: found.shared,
      expiresAt: found.expiresAt ? new Date(found.expiresAt).toISOString() : null,
    };
  });
  app.get<ById>("/v1/reports/:id/bundle", { schema: { params: idParams } }, async (request, reply) => {
    const { files } = await readable(request);
    const manifest = JSON.parse(files.find((file) => file.name === "manifest.json")!.content) as Manifest;
    const folder = `emerald-${manifest.reportId}`;
    const zip = zipSync(Object.fromEntries(files.map((file) => [`${folder}/${file.name}`, strToU8(file.content)])), {
      mtime: new Date(manifest.createdAt),
    });
    return reply
      .type("application/zip")
      .header("content-disposition", `attachment; filename="${folder}.zip"`)
      .send(Buffer.from(zip));
  });
  app.get<ById>("/v1/reports/:id/test", { schema: { params: idParams } }, async (request, reply) => {
    const { sample } = await readable(request);
    if (!sample?.report.scenario) {
      throw new HttpError(422, "TEMPLATE_UNSUPPORTED", "No recognized scenario. Use the evidence bundle instead.");
    }
    return reply
      .type("text/plain; charset=utf-8")
      .header("content-disposition", `attachment; filename="emerald_${sample.report.scenario.id.replaceAll("-", "_")}.rs"`)
      .send(await engine.template(sample.directory));
  });

  app.post<ById>("/v1/reports/:id/share", { schema: { params: idParams } }, async (request) => {
    const ownerId = owner(request);
    const { id } = request.params;
    const token = ownerId && UUID.test(id) ? await store.share(id, ownerId) : null;
    if (!token) throw notFound();
    return { token };
  });
  app.delete<ById>("/v1/reports/:id/share", { schema: { params: idParams } }, async (request, reply) => {
    const ownerId = owner(request);
    const { id } = request.params;
    if (!ownerId || !UUID.test(id) || !(await store.revokeShare(id, ownerId))) throw notFound();
    return reply.code(204).send();
  });
  app.get<ById>("/v1/shared/:id", { schema: { params: idParams } }, async (request) => {
    const { id } = request.params;
    const files = /^[\w-]+$/.test(id) ? await store.sharedReport(id) : null;
    if (!files) throw notFound();
    return redact(reportOf(files));
  });

  app.get<ById>(
    "/v1/tokens/:id",
    { schema: { params: idParams }, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request): Promise<TokenInfo> => {
      const { id } = request.params;
      if (!StrKey.isValidContract(id)) {
        throw new HttpError(422, "INVALID_ADDRESS", "Enter a contract id that starts with C", { field: "contractId" });
      }
      try {
        const signal = AbortSignal.timeout(30_000);
        const { events, ...activity } = await source.inspect(id, { signal, onRetry() {} });
        const kinds: Record<string, number> = {};
        for (const { kind } of await engine.normalize(events, signal)) kinds[kind] = (kinds[kind] ?? 0) + 1;
        const unsupported = (kinds.unrecognized ?? 0) + (kinds.malformed ?? 0);
        return { tokenId: id, ...activity, kinds, unsupported };
      } catch (error) {
        if (!(error instanceof SourceError)) throw error;
        if (error.code === "CONTRACT_UNKNOWN") throw notFound();
        throw new HttpError(502, error.code, "The data source could not answer");
      }
    },
  );

  // Replays committed samples only. Private bundles stay with the local CLI.
  app.post<{ Body: { sampleId: string } }>(
    "/v1/replays",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["sampleId"],
          properties: { sampleId: { type: "string", maxLength: 64 } },
        },
      },
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request) => {
      const sample = samples.get(request.body.sampleId);
      if (!sample) throw notFound();
      return engine.replay(sample.directory);
    },
  );

  return app;
}
