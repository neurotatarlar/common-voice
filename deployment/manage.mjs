import { db, migrate } from './db.mjs'
import { readFileSync } from 'node:fs'

try {
  const [command, ...files] = process.argv.slice(2)
  if (command === 'migrate') {
    await migrate()
  } else if (command === 'import' && files.length) {
    for (const file of files) {
      if (!/^[a-z0-9_-]+\.txt$/.test(file))
        throw Error('Specify a reviewed filename in server/data/tt')
      const lines = readFileSync(
        new URL('../server/data/tt/' + file, import.meta.url),
        'utf8',
      )
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
      const result = await db.query(
        "INSERT INTO sentences(text,source,status) SELECT line,$1,'accepted' FROM unnest($2::text[]) line ON CONFLICT(text) DO NOTHING",
        [file, lines],
      )
      console.log(file, result.rowCount)
    }
  } else throw Error('Use migrate or import <reviewed filename...>')
} finally {
  await db.end()
}
