import pg from 'pg'
import { readFileSync, readdirSync } from 'node:fs'

const schema = process.env.PGSCHEMA
if (schema !== 'common_voice') throw Error('Expected PGSCHEMA=common_voice')
const url = new URL(process.env.DATABASE_URL)
const ca = process.env.PG_CA_FILE
if (process.env.NODE_ENV === 'production' && !ca)
  throw Error('Missing PG_CA_FILE')
const local = ['127.0.0.1', 'localhost', 'postgres'].includes(url.hostname)
url.search = ''
export const db = new pg.Pool({
  connectionString: url.href,
  options: '-c search_path=common_voice -c timezone=UTC',
  ssl: ca
    ? { ca: readFileSync(ca), rejectUnauthorized: true }
    : local
      ? false
      : { rejectUnauthorized: false },
  max: 5,
  connectionTimeoutMillis: 10000,
  statement_timeout: 30000,
})

export async function transaction(fn) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function migrate() {
  const directory = new URL('./migrations/', import.meta.url)
  await transaction(async client => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('common_voice.migrations'))",
    )
    await client.query(
      'CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied timestamptz DEFAULT now())',
    )
    for (const name of readdirSync(directory)
      .filter(n => n.endsWith('.sql'))
      .sort()) {
      const result = await client.query(
        'INSERT INTO migrations(name) VALUES ($1) ON CONFLICT DO NOTHING',
        [name],
      )
      if (result.rowCount)
        await client.query(readFileSync(new URL(name, directory), 'utf8'))
    }
  })
}
