import { readdir, readFile } from "node:fs/promises";
import { PGlite, types } from "@electric-sql/pglite";
import pg from "pg";

// The columns depend on the query. Callers name the ones they read.
// oxlint-disable-next-line typescript/no-explicit-any
export type Row = Record<string, any>;
export type Query = <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]>;

export interface Db {
  query: Query;
  tx<T>(work: (query: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** PostgreSQL when a URL is given, otherwise in-process Postgres (PGlite). */
export async function openDb(url: string | null): Promise<Db> {
  const db = url ? postgres(url) : await embedded();
  await migrate(db);
  return db;
}

function postgres(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // An idle client losing its connection must not crash the process.
  pool.on("error", (error) => console.error("postgres pool error:", error.message));
  return {
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    async tx(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(async (sql, params) => (await client.query(sql, params)).rows);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function embedded(): Promise<Db> {
  const lite = await PGlite.create({ parsers: { [types.NUMERIC]: (value: string) => value } });
  return {
    query: async <T extends Row>(sql: string, params?: unknown[]) => (await lite.query<T>(sql, params)).rows,
    tx: (work) => lite.transaction((t) => work(async <T extends Row>(sql: string, params?: unknown[]) => (await t.query<T>(sql, params)).rows)),
    close: () => lite.close(),
  };
}

async function migrate(db: Db) {
  const dir = new URL("../migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  await db.tx(async (query) => {
    await query("SELECT pg_advisory_xact_lock(610610)");
    await query("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)");
    const done = new Set((await query("SELECT name FROM migrations")).map((row) => row.name));
    for (const name of files.filter((file) => !done.has(file))) {
      for (const statement of splitSql(await readFile(new URL(name, dir), "utf8"))) {
        await query(statement);
      }
      await query("INSERT INTO migrations (name) VALUES ($1)", [name]);
    }
  });
}

/** Migrations contain plain DDL: no semicolons inside strings or functions. */
function splitSql(text: string): string[] {
  return text
    .replace(/--.*$/gm, "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
}
