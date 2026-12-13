// A real SQLite database behind the slice of D1's API that read-only
// queries use (prepare/bind/all/first), with every file under migrations/
// applied. For code whose SQL is the point - aggregations FakeD1's
// pattern-matching can't stand in for (routes/admin.ts). Node's built-in
// node:sqlite, so no dependency.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS_DIR = new URL('../migrations/', (import.meta as ImportMeta & { url: string }).url);

type Value = string | number | null;

class Statement {
  private args: Value[] = [];
  constructor(private readonly db: DatabaseSync, private readonly sql: string) {}

  bind(...args: Value[]): Statement {
    this.args = args;
    return this;
  }

  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.args) as T[] };
  }

  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.args) as T | undefined) ?? null;
  }

  async run(): Promise<{ meta: { changes: number } }> {
    const result = this.db.prepare(this.sql).run(...this.args);
    return { meta: { changes: Number(result.changes) } };
  }
}

export class SqliteD1 {
  readonly db = new DatabaseSync(':memory:');

  constructor() {
    for (const file of readdirSync(MIGRATIONS_DIR.pathname).filter((name: string) => name.endsWith('.sql')).sort()) {
      this.db.exec(readFileSync(new URL(file, MIGRATIONS_DIR).pathname, 'utf8'));
    }
  }

  prepare(sql: string): Statement {
    return new Statement(this.db, sql);
  }

  /** Runs a statement directly, for seeding a test's rows. */
  exec(sql: string, ...args: Value[]): void {
    this.db.prepare(sql).run(...args);
  }

  asD1(): D1Database {
    return this as unknown as D1Database;
  }
}
