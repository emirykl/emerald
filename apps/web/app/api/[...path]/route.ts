import { apiUrl } from "@/lib/api-url";

/** Same-origin passage to the API, so the session cookie stays first-party. */
const REQUEST_HEADERS = ["content-type", "cookie", "idempotency-key", "x-forwarded-for"];
const RESPONSE_HEADERS = ["content-type", "content-disposition", "retry-after", "cache-control"];

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: Request, { params }: Context): Promise<Response> {
  const { path } = await params;
  const failure = (status: number, code: string) =>
    Response.json({ code, message: code }, { status, headers: { "cache-control": "no-store" } });
  if (path[0] !== "v1" || path.includes("..")) return failure(404, "NOT_FOUND");

  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = request.method !== "GET" && request.headers.has("content-type");
  let upstream: Response;
  try {
    upstream = await fetch(`${apiUrl()}/${path.map(encodeURIComponent).join("/")}`, {
      method: request.method,
      headers,
      body: hasBody ? await request.text() : undefined,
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
