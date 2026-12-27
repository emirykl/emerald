import { apiUrl } from "@/lib/api-url";

/** Same-origin passage to the API, so the session cookie stays first-party. */
const REQUEST_HEADERS = ["content-type", "cookie", "idempotency-key", "x-forwarded-for"];
const RESPONSE_HEADERS = ["content-type", "content-disposition", "retry-after", "cache-control"];

/** Same limit as the API. Checked here so that a large body is never held in memory. */
const MAX_BODY = 16 * 1024;

async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > MAX_BODY) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: Request, { params }: Context): Promise<Response> {
  const { path } = await params;
  const failure = (status: number, code: string) =>
    Response.json({ code, message: code }, { status, headers: { "cache-control": "no-store" } });
  // Metrics are for the operator, who can reach the API directly.
  const hidden = path.includes(".") || path.includes("..") || path[1] === "metrics";
  if (path[0] !== "v1" || hidden) return failure(404, "NOT_FOUND");

  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // The last entry comes from the proxy nearest to this server.
  const visitor = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (visitor) headers.set("x-emerald-client", visitor);
  const hasBody = request.method !== "GET" && request.headers.has("content-type");
  const body = hasBody ? await readBody(request) : undefined;
  if (body === null) return failure(413, "INVALID_REQUEST");
  let upstream: Response;
  try {
    upstream = await fetch(`${apiUrl()}/${path.map(encodeURIComponent).join("/")}`, {
      method: request.method,
      headers,
      body,
      signal: request.signal,
      cache: "no-store",
    });
  } catch {
    return failure(502, "UNAVAILABLE");
  }
  const out = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  for (const value of upstream.headers.getSetCookie()) out.append("set-cookie", value);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { forward as DELETE, forward as GET, forward as POST };
