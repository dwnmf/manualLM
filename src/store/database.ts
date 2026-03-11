import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { runMigrations } from "./migrations.js";
import { openDatabase, pragma, type SqliteDatabase } from "./sqlite.js";
import { HELIOS_DIR } from "../paths.js";

const DB_PATH = join(HELIOS_DIR, "helios.db");

let _db: SqliteDatabase | null = null;

export function getDb(): SqliteDatabase {
  if (!_db) {
    mkdirSync(HELIOS_DIR, { recursive: true });
    _db = openDatabase(DB_PATH);
    pragma(_db, "journal_mode = WAL");
    pragma(_db, "busy_timeout = 5000");
    pragma(_db, "foreign_keys = ON");
    runMigrations(_db);
  }
  return _db;
}

export function closeDb(): void {
  if (_db) {
    _db.close();
    _db = null;
  }
}

export function getHeliosDir(): string {
  mkdirSync(HELIOS_DIR, { recursive: true });
  return HELIOS_DIR;
}
