import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const root = fileURLToPath(new URL("../..", import.meta.url));
// Responses that are not pages run nothing. Pages get their policy in proxy.ts.
const csp = "default-src 'none'; frame-ancestors 'none'";

const config: NextConfig = {
  // The container image needs a self-contained server. `next start` does not.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  outputFileTracingRoot: root,
  turbopack: { root },
  transpilePackages: ["emerald-sdk"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Report ids and share tokens must not leak to explorer sites.
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: csp }] },
      { source: "/:file*.:ext([a-z0-9]+)", headers: [{ key: "Content-Security-Policy", value: csp }] },
      { source: "/emerald.jpg", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
    ];
  },
};

export default config;
