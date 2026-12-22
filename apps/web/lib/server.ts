import "server-only";
import { createClient, EmeraldApiError } from "@emerald/sdk";
import { cookies } from "next/headers";
import { apiUrl } from "./api-url";

/** API client that acts as the current visitor. */
export async function serverApi() {
  return createClient({ baseUrl: apiUrl(), headers: { cookie: (await cookies()).toString() } });
}

/** Null when the server says 404. Other failures surface in the error page. */
export async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof EmeraldApiError && error.status === 404) return null;
    throw error;
  }
}
