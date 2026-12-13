// The worker's tsconfig leaves out Node's types on purpose, so nothing in
// src/ can lean on a Node API the Workers runtime lacks. sqlite-d1.ts, a
// test-only helper run under Node, declares just what it uses here.
declare module 'node:fs' {
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string, encoding: 'utf8'): string;
}

declare module 'node:sqlite' {
  type SqlValue = string | number | bigint | null | Uint8Array;
  interface StatementSync {
    all(...args: SqlValue[]): unknown[];
    get(...args: SqlValue[]): unknown;
    run(...args: SqlValue[]): { changes: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}
