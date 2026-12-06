import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { env } from './env.ts';
import { migrations } from './migrations.ts';

mkdirSync(dirname(env.dbPath), { recursive: true });
export const db = new DatabaseSync(env.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

type Row = Record<string, unknown>;

export function one<T = Row>(sql: string, ...params: SQLInputValue[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}
export function all<T = Row>(sql: string, ...params: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}
export function run(sql: string, ...params: SQLInputValue[]) {
  return db.prepare(sql).run(...params);
}

/** Runs fn in a transaction. node:sqlite is synchronous, so nothing interleaves. */
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const nowIso = () => new Date().toISOString();

export function migrate() {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const done = new Set(all<{ id: number }>('SELECT id FROM schema_migrations').map((r) => r.id));
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    // Rebuilding a table that others reference needs foreign keys off (SQLite only allows that outside a transaction).
    if (m.rebuildsTables) db.exec('PRAGMA foreign_keys = OFF');
    try {
      tx(() => {
        db.exec(m.sql);
        if (m.rebuildsTables && all('PRAGMA foreign_key_check').length) throw new Error(`Migration ${m.id} broke foreign keys`);
        run('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)', m.id, m.name, nowIso());
      });
    } finally {
      if (m.rebuildsTables) db.exec('PRAGMA foreign_keys = ON');
    }
    console.log(`Applied migration ${m.id} ${m.name}`);
  }
}
