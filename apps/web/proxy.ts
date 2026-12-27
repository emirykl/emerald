import { type NextRequest, NextResponse } from "next/server";

const development = process.env.NODE_ENV === "development";

/** Only scripts that carry the nonce of this response may run, and scripts those load. */
const policy = (nonce: string) =>
  [
    "default-src 'self'",
    // Development needs eval for React's error stacks.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    // Components and the motion library set style attributes, which a nonce cannot cover.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

export function proxy(request: NextRequest) {
  const csp = policy(btoa(crypto.randomUUID()));
  // Next.js reads the nonce from the request header and adds it to its scripts.
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

// Pages only. The API and files get a fixed policy in next.config.ts.
export const config = { matcher: "/((?!api/|_next/|.*\\.[a-z0-9]+$).*)" };
