import { createClient } from "@emerald/sdk";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer, sessionFetch } from "./server.ts";

const baseUrl = process.env.EMERALD_API_URL ?? "http://127.0.0.1:4000";
await createMcpServer(createClient({ baseUrl, fetch: sessionFetch() })).connect(new StdioServerTransport());
