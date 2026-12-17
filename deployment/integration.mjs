import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import S3rver from 's3rver'
import pg from 'pg'
const origin = 'http://127.0.0.1:9000'
Object.assign(process.env, {
  DATABASE_URL: 'postgres://postgres:temporary@127.0.0.1:15438/postgres',
  PGSCHEMA: 'common_voice',
  REDIS_URL: 'redis://127.0.0.1:16388',
  S3_KEY_ID: 'S3RVER',
  S3_SECRET_KEY: 'S3RVER',
  S3_ENDPOINT: 'http://127.0.0.1:19000',
  S3_REGION: 'us-east-1',
  CV_CLIP_BUCKET_NAME: 'voice-clips',
  CV_DATASET_BUCKET_NAME: 'voice-datasets',
  CV_BULK_SUBMISSION_BUCKET_NAME: 'voice-submissions',
  CV_COLLECTION_OPEN: 'true',
  CV_PUBLIC_ORIGIN: origin,
  SESSION_SECRET: crypto.randomUUID(),
  OIDC_ISSUER: 'https://example.org',
  OIDC_CLIENT_ID: 'test',
  OIDC_SECRET: 'test',
  ADMIN_SUBJECTS: 'test',
})
const admin = new pg.Client({ connectionString: process.env.DATABASE_URL })
await admin.connect()
const testName = 'voice_test_' + crypto.randomUUID().replaceAll('-', '')
await admin.query('CREATE DATABASE ' + testName)
process.env.DATABASE_URL = new URL(
  '/' + testName,
  process.env.DATABASE_URL,
).href
const { db, migrate } = await import('./db.mjs')
const directory = await mkdtemp(join(tmpdir(), 'ttvoice-'))
const storage = new S3rver({
  address: '127.0.0.1',
  port: 19000,
  directory,
  silent: true,
  configureBuckets: ['voice-clips', 'voice-datasets', 'voice-submissions'].map(
    name => ({ name }),
  ),
})
let app
async function request(path, cookie, body, headers = {}) {
  return fetch(origin + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { origin, cookie, 'content-type': 'application/json', ...headers },
    body,
  })
}
async function guest() {
  const response = await request('v1/user_client', '')
  assert.equal(response.status, 200)
  const cookie = response.headers.get('set-cookie').split(';')[0]
  assert.equal((await request('v1/tt/sentences', cookie)).status, 403)
  assert.equal(
    (
      await request(
        'consent',
        cookie,
        JSON.stringify({ version: 'cc0-1.0-v1' }),
      )
    ).status,
    204,
  )
  return cookie
}
try {
  await storage.run()
  await db.query('CREATE SCHEMA IF NOT EXISTS common_voice')
  await migrate()
  await migrate()
  const {
    rows: [sentence],
  } = await db.query(
    "INSERT INTO sentences(text,source,status) VALUES ($1,'test','accepted') RETURNING id",
    ['Тест ' + crypto.randomUUID()],
  )
  app = spawn(process.execPath, ['server.mjs'], {
    cwd: import.meta.dirname,
    stdio: 'inherit',
  })
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(origin + '/ready')
        .then(r => r.ok)
        .catch(() => false)
    )
      break
    await wait(200)
  }
  const tester = await guest()
  assert.equal(
    (await request('v1/skipped_sentences/' + sentence.id, tester, '{}')).status,
    204,
  )
  assert.deepEqual(await (await request('v1/tt/sentences', tester)).json(), [])
  assert.equal(
    (
      await request(
        'v1/reports',
        tester,
        JSON.stringify({
          kind: 'sentence',
          id: sentence.id,
          reasons: ['test'],
        }),
      )
    ).status,
    204,
  )
  assert.equal(
    (await db.query('SELECT FROM feedback WHERE reasons IS NOT NULL')).rowCount,
    1,
  )
  await db.query('DELETE FROM feedback')
  const privacy = await fetch(origin + '/tt/privacy')
  assert.match(await privacy.text(), /huggingface.co\/yasalma/)
  assert.equal(
    (await request('privacy-request', '', JSON.stringify({ message: 'Test' })))
      .status,
    201,
  )
  assert.equal((await db.query('SELECT FROM privacy_requests')).rowCount, 1)
  const page = await fetch(origin + '/tt')
  assert.match(await page.text(), /yasalma.*|CC0/)
  const consent = await fetch(origin + '/api/consent', {
    method: 'POST',
    redirect: 'manual',
    headers: { origin, cookie: page.headers.get('set-cookie').split(';')[0] },
    body: new URLSearchParams({ version: 'cc0-1.0-v1' }),
  })
  assert.equal(consent.status, 303)
  const speaker = await guest()
  const audio = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=450:duration=1',
    '-f',
    'wav',
    'pipe:1',
  ])
  assert.equal(
    (
      await request('v1/tt/clips', speaker, audio, {
        'sentence-id': sentence.id,
        'content-type': 'audio/wav',
      })
    ).status,
    201,
  )
  const {
    rows: [clip],
  } = await db.query('SELECT id FROM clips WHERE sentence_id=$1', [sentence.id])
  const vote = cookie =>
    request('v1/tt/clips/' + clip.id + '/votes', cookie, '{"isValid":true}')
  assert.equal((await vote(speaker)).status, 409)
  for (let i = 0; i < 2; i++) {
    const reviewer = await guest()
    assert.equal((await vote(reviewer)).status, 200)
    assert.equal((await vote(reviewer)).status, 409)
  }
  const [stats] = await (await request('v1/stats/languages', speaker)).json()
  assert.equal(stats.speakersCount, 1)
  assert.ok(stats.validatedHours > 0)
  assert.equal(
    (await (await request('v1/tt/clips/stats', speaker)).json())[0].valid,
    1,
  )
  const release = spawn(process.execPath, ['release.mjs'], {
    cwd: import.meta.dirname,
    stdio: 'inherit',
  })
  assert.equal((await once(release, 'exit'))[0], 0)
} finally {
  app?.kill()
  await db.end()
  await admin.query('DROP DATABASE ' + testName + ' WITH (FORCE)')
  await admin.end()
  await storage.close()
  await rm(directory, { recursive: true })
}
