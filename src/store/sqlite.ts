import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const require = createRequire(import.meta.url);
const originalEmitWarning = process.emitWarning;

process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
  const name =
    typeof warning === "object" && warning && "name" in warning
      ? String(warning.name)
      : typeof args[0] === "string"
        ? args[0]
        : "";
  const message =
    typeof warning === "string"
      ? warning
      : warning instanceof Error
        ? warning.message
        : "";

  if (
    name === "ExperimentalWarning" &&
    message.includes("SQLite is an experimental feature")
  ) {
    return;
  }

  return Reflect.apply(originalEmitWarning, process, [warning, ...args]);
}) as typeof process.emitWarning;

function loadSqlite(): typeof import("node:sqlite") {
  return require("node:sqlite") as typeof import("node:sqlite");
}

const { DatabaseSync } = loadSqlite();

export type SqliteDatabase = DatabaseSyncType;

export function openDatabase(path: string): SqliteDatabase {
  return new DatabaseSync(path);
}

export function pragma(db: SqliteDatabase, statement: string): void {
  db.exec(`PRAGMA ${statement}`);
}

export function withTransaction<T>(
  db: SqliteDatabase,
  fn: () => T,
): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback failures and surface the original error.
    }
    throw error;
  }
}
