FROM rust:1.97.1-slim AS engine
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
COPY contracts contracts
RUN cargo build --locked --profile cli -p emerald-engine

FROM node:24-slim AS node
WORKDIR /app
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/mcp/package.json packages/mcp/
COPY services/api/package.json services/api/
COPY apps/web/package.json apps/web/

FROM node AS web-build
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
RUN pnpm install --frozen-lockfile --filter @emerald/web...
COPY schema schema
COPY packages/sdk packages/sdk
COPY apps/web apps/web
RUN pnpm --filter @emerald/web build

FROM node:24-slim AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=web-build /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static apps/web/.next/static
COPY --from=web-build /app/apps/web/public apps/web/public
COPY apps/web/forwarded.mjs apps/web/
USER node
EXPOSE 3000
CMD ["node", "--import", "./apps/web/forwarded.mjs", "apps/web/server.js"]

# Last stage: Vercel builds the final stage of this file as the API service.
FROM node AS api
ENV NODE_ENV=production HOST=0.0.0.0 ENGINE_BIN=/usr/local/bin/emerald
RUN pnpm install --frozen-lockfile --prod --filter @emerald/api...
COPY --from=engine /src/target/cli/emerald /usr/local/bin/emerald
COPY schema schema
COPY fixtures fixtures
COPY packages/sdk packages/sdk
COPY services/api services/api
USER node
WORKDIR /app/services/api
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/main.ts"]
