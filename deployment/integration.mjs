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
  const page = await fetch(origin + '/tt/speak')
  const consentHtml = await page.text()
  assert.match(consentHtml, /rel="icon" type="image\/png" href="\/favicon.png"/)
  const icon = await fetch(origin + '/favicon.png')
  assert.equal(icon.headers.get('content-type'), 'image/png')
  assert.equal(
    Buffer.from(await icon.arrayBuffer())
      .subarray(1, 4)
      .toString(),
    'PNG',
  )
  assert.match(consentHtml, /name="destination" value="\/tt\/speak"/)
  const consent = await fetch(origin + '/api/consent', {
    method: 'POST',
    redirect: 'manual',
    headers: { origin, cookie: page.headers.get('set-cookie').split(';')[0] },
    body: new URLSearchParams({
      version: 'cc0-1.0-v1',
      destination: '/tt/speak',
    }),
  })
  assert.equal(consent.status, 303)
  assert.equal(consent.headers.get('location'), '/tt/speak')
  const contact = await fetch(origin + '/contact', { redirect: 'manual' })
  assert.equal(contact.headers.get('location'), '/tt/privacy#contact')
  for (const path of [
    'language/request',
    'partner',
    'olddatasets',
    'datasets',
  ]) {
    const legacy = await fetch(origin + '/tt/' + path, {
      headers: { cookie: tester },
      redirect: 'manual',
    })
    assert.equal(legacy.headers.get('location'), '/tt/about')
  }
  for (const [path, destination] of [
    ['record', 'speak'],
    ['sentence-collector-redirect', 'write'],
  ]) {
    const link = await fetch(origin + '/tt/' + path, { redirect: 'manual' })
    assert.equal(link.headers.get('location'), '/tt/' + destination)
  }
  const submission = JSON.stringify({
    localeName: 'tt',
    sentence: 'Бүген көн бик матур.',
    source: 'Тест',
  })
  const saved = await request('v1/sentences', tester, submission)
  assert.equal(saved.status, 201)
  assert.deepEqual(await saved.json(), {})
  assert.equal((await request('v1/sentences', tester, submission)).status, 409)
  assert.equal(
    (await request('v1/sentences/batch', tester, submission)).status,
    403,
  )
  assert.equal((await request('v1/sentences/review', tester)).status, 403)
  assert.equal(
    (
      await db.query(
        "SELECT FROM sentences WHERE status='pending' AND source='Тест'",
      )
    ).rowCount,
    1,
  )
  assert.equal(
    (await (await request('v1/tt/sentences', tester)).json())[0].id,
    sentence.id,
  )
  // Exercise the same handlers with fixture identities, without a login provider.
  const { mountSentenceSubmission, mountSentenceReview } =
    await import('./sentences.mjs')
  const { rows: members } = await db.query(
    "INSERT INTO contributors(subject) VALUES ('fixture-a'),('fixture-b'),('fixture-c') RETURNING id",
  )
  const handlers = {}
  const routes = {
    get(path, fn) {
      handlers[path] = fn
    },
    post(path, fn) {
      for (const key of [path].flat()) handlers[key] = fn
    },
  }
  const result = {
    status(code) {
      this.code = code
      return this
    },
    sendStatus(code) {
      this.code = code
    },
    json(data) {
      this.data = data
    },
  }
  const author = {
    person: members[0],
    member: true,
    body: JSON.parse(submission),
    path: '/api/v1/sentences',
  }
  mountSentenceSubmission(routes, true)
  await handlers[author.path](author, result)
  assert.equal(result.code, 201)
  assert.equal((await db.query('SELECT FROM preview_sentences')).rowCount, 1)
  mountSentenceSubmission(routes, false)
  mountSentenceReview(routes)
  const batch = {
    ...author,
    path: author.path + '/batch',
    body: { ...author.body, sentences: 'Матур җәй җитте.\nМатур җәй җитте.' },
  }
  await handlers[batch.path](batch, result)
  assert.equal(result.data.valid_sentences_count, 1)
  assert.equal(result.data.invalid_sentences_count, 1)
  for (const person of members.slice(1)) {
    await handlers['/api/v1/sentences/review'](
      { person, query: { localeId: '1' } },
      result,
    )
    const pending = result.data.pendingSentences
    assert.equal(pending.length, 2)
    const item = pending.find(row => row.sentence === 'Матур җәй җитте.')
    assert.equal(item.isValid, null)
    await handlers['/api/v1/sentences/vote'](
      { person, body: { sentence_id: item.sentenceId, vote: true } },
      result,
    )
    assert.equal(result.code, 204)
  }
  assert.equal(
    (
      await db.query(
        "SELECT FROM sentences WHERE status='accepted' AND author=$1",
        [author.person.id],
      )
    ).rowCount,
    1,
  )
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
  for (const [from, expected] of [
    ['everyone', 3],
    ['you', 1],
  ]) {
    const hours = await (
      await request('v1/tt/contribution_activity?from=' + from, speaker)
    ).json()
    assert.equal(hours.length, 10)
    assert.equal(
      hours.reduce((total, row) => total + row.value, 0),
      expected,
    )
  }
  assert.equal(
    (await (await request('v1/clips/voices', speaker)).json())[0].value,
    1,
  )
  assert.equal(
    await (await request('v1/tt/clips/daily_count', tester)).json(),
    1,
  )
  assert.equal(
    await (await request('v1/tt/clips/votes/daily_count', speaker)).json(),
    2,
  )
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
