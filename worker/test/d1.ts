/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

const MIGRATIONS = join(import.meta.dirname, '../migrations')

/** An in-memory D1 with every migration applied: prepare/bind/first/all/run and batch only. */
export function testD1(): D1Database {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))

  function statement(sql: string, values: SQLInputValue[] = []) {
    const rows = () => db.prepare(sql).all(...values).map((row) => ({ ...row }))
    const write = () => ({ results: [], meta: { changes: Number(db.prepare(sql).run(...values).changes) } })
    return {
      bind: (...next: SQLInputValue[]) => statement(sql, next),
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      run: async () => write(),
      // For batch(): synchronous, so nothing else runs inside its transaction.
      execute: () => (db.prepare(sql).columns().length ? { results: rows(), meta: { changes: 0 } } : write()),
    }
  }

  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: ReturnType<typeof statement>[]) => {
      db.exec('BEGIN')
      try {
        const results = statements.map((s) => s.execute())
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  } as unknown as D1Database
}
