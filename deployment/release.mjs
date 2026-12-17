import { createGzip } from 'node:zlib'
import { randomUUID, createHmac } from 'node:crypto'
import { pack } from 'tar-stream'
import { db } from './db.mjs'
import { upload, read, clips, datasets } from './storage.mjs'

const archive = pack()
const key = 'releases/tt-' + randomUUID() + '.tar.gz'
const output = archive.pipe(createGzip())
const pending = upload(datasets, key, output, 'application/gzip')
pending.catch(error => archive.destroy(error))
function entry(name, data) {
  return new Promise((resolve, reject) =>
    archive.entry({ name }, data, error => (error ? reject(error) : resolve())),
  )
}
try {
  const { rows } = await db.query(`SELECT c.id,c.speaker,c.path,s.text,
      count(*) FILTER(WHERE v.valid) AS up_votes,count(*) FILTER(WHERE NOT v.valid) AS down_votes
    FROM clips c JOIN sentences s ON c.sentence_id=s.id JOIN votes v ON c.id=v.clip_id
    WHERE c.consent_version='cc0-1.0-v1' AND s.status='accepted'
    AND NOT EXISTS (SELECT FROM feedback WHERE reasons IS NOT NULL AND
      ((kind='sentence' AND target=s.id) OR (kind='clip' AND target=c.id)))
    GROUP BY c.id,s.text HAVING count(*) FILTER(WHERE v.valid)>=2 AND
      count(*) FILTER(WHERE v.valid)>count(*) FILTER(WHERE NOT v.valid)
    ORDER BY c.id`)
  if (!rows.length) throw Error('No validated clips')
  const salt = randomUUID()
  const tsv = ['client_id\tpath\tsentence\tup_votes\tdown_votes\tlocale']
  for (const row of rows) {
    const file = await read(clips, row.path)
    const name = row.id + '.mp3'
    await entry(
      'tt/clips/' + name,
      Buffer.from(await file.Body.transformToByteArray()),
    )
    const speaker = createHmac('sha256', salt).update(row.speaker).digest('hex')
    tsv.push(
      [
        speaker,
        name,
        row.text.replace(/[\t\r\n]/g, ' '),
        row.up_votes,
        row.down_votes,
        'tt',
      ].join('\t'),
    )
  }
  await entry('tt/validated.tsv', tsv.join('\n') + '\n')
  await entry(
    'tt/LICENSE.txt',
    'CC0 1.0 Universal https://creativecommons.org/publicdomain/zero/1.0/\n',
  )
  archive.finalize()
  await pending
  console.log(key, rows.length)
} catch (error) {
  output.destroy(error)
  await pending.catch(() => {})
  throw error
} finally {
  await db.end()
}
