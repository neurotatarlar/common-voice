import { notice } from './notice.mjs'
import express from 'express'
import { auth } from 'express-openid-connect'
import { rateLimit } from 'express-rate-limit'
import cookieParser from 'cookie-parser'
import { createClient } from 'redis'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mountFrontend } from './frontend.mjs'
import { db, transaction } from './db.mjs'
import * as store from './storage.mjs'

const env = process.env
const app = express()
const origin = env.CV_PUBLIC_ORIGIN
const enabled = env.CV_COLLECTION_OPEN === 'true'
const preview = env.CV_PREVIEW === 'true'
if (
  preview &&
  (enabled || origin !== 'http://localhost:9010' || !env.SESSION_SECRET)
)
  throw Error('Preview requires a private localhost origin and signed sessions')
const version = preview ? 'preview-v1' : 'cc0-1.0-v1'
const admins = (env.ADMIN_SUBJECTS || '').split(',').filter(Boolean)
const redis = createClient({ url: env.REDIS_URL, disableOfflineQueue: true })
redis.on('error', error => console.error(error.code))
await redis.connect()
app.set('trust proxy', 1)
app.disable('x-powered-by')
app.get('/ready', async (_, res) => {
  await db.query('SELECT id FROM sentences LIMIT 1')
  await redis.ping()
  res.sendStatus(200)
})
if (enabled) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32)
    throw Error('Missing session secret')
  if (env.OIDC_ISSUER)
    app.use(
      auth({
        authRequired: false,
        baseURL: origin,
        issuerBaseURL: env.OIDC_ISSUER,
        clientID: env.OIDC_CLIENT_ID,
        clientSecret: env.OIDC_SECRET,
        secret: env.SESSION_SECRET,
        auth0Logout: true,
        authorizationParams: {
          response_type: 'code',
          scope: 'openid email profile',
        },
      }),
    )
}
app.use((req, res, next) => {
  if (preview && req.get('host') !== 'localhost:9010')
    return res.sendStatus(403)
  if (!enabled && !preview)
    return res
      .status(503)
      .send('yasalma · Татарча тавыш җыю тиздән башланачак.')
  if (req.method !== 'GET' && req.get('origin') !== origin)
    return res.sendStatus(403)
  next()
})
app.get(/^\/(?:tt\/|en\/)?(?:privacy|terms)(?:\/.*)?$/, (req, res) =>
  notice(req, res),
)
if (!enabled || !env.OIDC_ISSUER)
  app.get(['/login', '/logout'], (_, res) => res.redirect('/tt'))
const protectedPaths = ['/api', ...(enabled ? ['/tt', '/en'] : [])]
app.use(
  protectedPaths,
  rateLimit({ windowMs: 60000, limit: 90 }),
  cookieParser(env.SESSION_SECRET),
  express.json(),
)
app.use(protectedPaths, async (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  const user = req.oidc?.user
  const guest = req.signedCookies.guest || randomUUID()
  if (!user && !req.signedCookies.guest)
    res.cookie('guest', guest, {
      signed: true,
      secure: !preview,
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 31536000000,
    })
  const subject = user ? 'oidc:' + user.sub : 'guest:' + guest
  const result = await db.query('SELECT * FROM contributors WHERE subject=$1', [
    subject,
  ])
  req.person =
    result.rows[0] ||
    (
      await db.query(
        'INSERT INTO contributors(subject) VALUES ($1) ON CONFLICT(subject) DO UPDATE SET subject=excluded.subject RETURNING *',
        [subject],
      )
    ).rows[0]
  req.admin = Boolean(user && admins.includes(user.sub))
  req.member = Boolean(user)
  next()
})
if (enabled)
  app.get(/^\/(tt|en)(\/.*)?$/, (req, res, next) =>
    req.person.consent_version === version ? next() : notice(req, res, true),
  )
mountFrontend(app, db, preview)
app.post(
  '/api/privacy-request',
  rateLimit({ windowMs: 3600000, limit: 10 }),
  express.urlencoded({ extended: false, limit: '16kb' }),
  async (req, res) => {
    const message = req.body?.message
    if (typeof message !== 'string' || !message.trim() || message.length > 1500)
      return res.sendStatus(400)
    const { rows } = await db.query(
      'INSERT INTO privacy_requests(contributor,message) VALUES($1,$2) RETURNING id',
      [req.person.id, message.trim()],
    )
    res
      .status(201)
      .type('text')
      .send('Кабул ителде / Request received — ' + rows[0].id)
  },
)
app.get('/api/v1/user_client', (req, res) => {
  res.json(
    req.member
      ? {
          client_id: req.person.id,
          username: req.person.display_name,
          languages: req.person.languages,
          awards: [],
        }
      : null,
  )
})
app.get('/api/v1/user_clients', (_, res) => res.json([]))
app.post(
  '/api/consent',
  express.urlencoded({ extended: false }),
  async (req, res) => {
    if (req.body?.version !== version) return res.sendStatus(400)
    await db.query(
      'UPDATE contributors SET consent_version=$1,consent_at=now() WHERE id=$2',
      [version, req.person.id],
    )
    if (req.is('application/x-www-form-urlencoded'))
      return res.redirect(303, '/tt')
    res.sendStatus(204)
  },
)
app.use('/api', (req, res, next) => {
  if (!preview && req.person.consent_version !== version)
    return res.sendStatus(403)
  next()
})
app.patch('/api/v1/anonymous_user', async (req, res) => {
  const languages = req.body?.languages
  if (
    req.member ||
    !Array.isArray(languages) ||
    languages.length > 20 ||
    JSON.stringify(languages).length > 4096
  )
    return res.sendStatus(400)
  await db.query('UPDATE contributors SET languages=$1 WHERE id=$2', [
    JSON.stringify(languages),
    req.person.id,
  ])
  res.json({ client_id: req.person.id, languages })
})
const clipStats = `WITH counts AS (
  SELECT c.id,c.created_at,c.speaker,c.duration_ms,
    count(*) FILTER(WHERE v.valid)>=2 AND count(*) FILTER(WHERE v.valid)>count(*) FILTER(WHERE NOT v.valid) AS validated
  FROM clips c LEFT JOIN votes v ON v.clip_id=c.id WHERE c.consent_version=$1 GROUP BY c.id)`
app.get(['/api/v1/clips/stats', '/api/v1/tt/clips/stats'], async (_, res) => {
  const { rows } = await db.query(
    clipStats +
      ` SELECT to_char(created_at,'YYYY-MM-DD') AS date,
    count(*)::int AS total, (count(*) FILTER(WHERE validated))::int AS valid FROM counts GROUP BY 1 ORDER BY 1`,
    [version],
  )
  res.json(rows)
})
app.get('/api/v1/stats/languages', async (_, res) => {
  const { rows } = await db.query(
    clipStats +
      ` SELECT count(distinct speaker)::int AS "speakersCount",
    coalesce(sum(duration_ms),0)::float8/3600000 AS "recordedHours",
    coalesce(sum(duration_ms) FILTER(WHERE validated),0)::float8/3600000 AS "validatedHours",
    (SELECT count(*)::int FROM sentences WHERE status='accepted') AS total FROM counts`,
    [version],
  )
  const { total, ...stats } = rows[0]
  res.json([
    {
      ...stats,
      locale: 'tt',
      is_contributable: true,
      sentencesCount: { currentCount: total, targetSentenceCount: 5000 },
      lastFetched: new Date(),
    },
  ])
})
function batchSize(req) {
  return Math.min(50, Math.max(1, Number.parseInt(req.query.count, 10) || 1))
}

async function feedback(req, res) {
  const report = req.path === '/api/v1/reports'
  const { kind, id, reasons } = report
    ? req.body || {}
    : {
        kind: req.path.includes('skipped_sentences') ? 'sentence' : 'clip',
        id: req.params.id,
      }
  if (
    !['sentence', 'clip'].includes(kind) ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
  )
    return res.sendStatus(400)
  if (
    report &&
    (!Array.isArray(reasons) ||
      !reasons.length ||
      reasons.length > 20 ||
      reasons.some(r => typeof r !== 'string' || !r.trim() || r.length > 500))
  )
    return res.sendStatus(400)
  const table = kind === 'sentence' ? 'sentences' : 'clips'
  const result = await db.query(
    `INSERT INTO feedback(contributor,kind,target,reasons)
    SELECT $1,$2,id,$4 FROM ${table} WHERE id=$3
    ON CONFLICT(contributor,kind,target) DO UPDATE SET reasons=coalesce(excluded.reasons,feedback.reasons)`,
    [req.person.id, kind, id, reasons],
  )
  res.sendStatus(result.rowCount ? 204 : 404)
}
app.post(
  [
    '/api/v1/skipped_sentences/:id',
    '/api/v1/skipped_clips/:id',
    '/api/v1/reports',
  ],
  feedback,
)
app.get('/api/v1/tt/clips/daily_count', async (req, res) => {
  const { rows } = await db.query(
    'SELECT count(*)::int AS total FROM clips WHERE speaker=$1 AND created_at>=current_date',
    [req.person.id],
  )
  res.json(rows[0].total)
})
app.get('/api/v1/tt/clips/votes/daily_count', async (req, res) => {
  const { rows } = await db.query(
    'SELECT count(*)::int AS total FROM votes WHERE voter=$1 AND created_at>=current_date',
    [req.person.id],
  )
  res.json(rows[0].total)
})
app.get('/api/v1/tt/sentences', async (req, res) => {
  const result = await db.query(
    `SELECT id,text FROM sentences s WHERE status='accepted'
    AND NOT EXISTS (SELECT FROM feedback WHERE contributor=$1 AND kind='sentence' AND target=s.id) AND NOT EXISTS (SELECT FROM clips WHERE sentence_id=s.id AND speaker=$1) ORDER BY random() LIMIT $2`,
    [req.person.id, batchSize(req)],
  )
  res.json(result.rows)
})
function mp3(data) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-protocol_whitelist',
        'pipe',
        '-i',
        'pipe:0',
        '-vn',
        '-map_metadata',
        '-1',
        '-t',
        '31',
        '-ac',
        '1',
        '-ar',
        '48000',
        '-b:a',
        '96k',
        '-f',
        'mp3',
        'pipe:1',
      ],
      { timeout: 15000, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    const parts = []
    child.stdout.on('data', chunk => parts.push(chunk))
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.on('close', code => {
      const audio = Buffer.concat(parts)
      if (code || audio.length < 3000 || audio.length > 365000)
        reject(Object.assign(Error('Invalid recording'), { status: 422 }))
      else resolve(audio)
    })
    child.stdin.end(data)
  })
}
app.post(
  '/api/v1/tt/clips',
  express.raw({ type: 'audio/*', limit: '5mb' }),
  async (req, res) => {
    const sentence = req.get('sentence-id')
    if (!Buffer.isBuffer(req.body) || !sentence) return res.sendStatus(400)
    if (!/^[0-9a-f-]{36}$/i.test(sentence)) return res.sendStatus(400)
    const eligible = await db.query(
      "SELECT FROM sentences WHERE id=$1 AND status='accepted' AND NOT EXISTS (SELECT FROM clips WHERE speaker=$2 AND sentence_id=$1)",
      [sentence, req.person.id],
    )
    if (!eligible.rowCount) return res.sendStatus(409)
    const audio = await mp3(req.body)
    const path = 'tt/' + randomUUID() + '.mp3'
    await store.upload(store.clips, path, audio, 'audio/mpeg')
    const result = await db.query(
      `INSERT INTO clips(speaker,sentence_id,path,consent_version,duration_ms)
    SELECT $1,id,$3,$4,$5 FROM sentences WHERE id=$2 AND status='accepted' ON CONFLICT DO NOTHING`,
      // Constant 96 kbps MP3 output gives approximately 12 bytes per millisecond.
      [req.person.id, sentence, path, version, Math.round(audio.length / 12)],
    )
    if (!result.rowCount) await store.remove(store.clips, path)
    if (!result.rowCount) return res.sendStatus(409)
    res.status(201).json({ challengeEnded: false })
  },
)
app.get('/api/v1/tt/clips', async (req, res) => {
  const { rows } = await db.query(
    `SELECT c.id,c.path,s.text,s.id AS sentence_id FROM clips c JOIN sentences s ON s.id=c.sentence_id
    WHERE speaker<>$1 AND c.consent_version=$2 AND NOT EXISTS (SELECT FROM votes WHERE clip_id=c.id AND voter=$1)
    AND NOT EXISTS (SELECT FROM feedback WHERE contributor=$1 AND kind='clip' AND target=c.id)
    ORDER BY random() LIMIT $3`,
    [req.person.id, version, batchSize(req)],
  )
  res.json(
    await Promise.all(
      rows.map(async clip => ({
        id: clip.id,
        sentence: { id: clip.sentence_id, text: encodeURIComponent(clip.text) },
        audioSrc: await store.signedUrl(store.clips, clip.path),
      })),
    ),
  )
})
app.post('/api/v1/tt/clips/:id/votes', async (req, res) => {
  if (typeof req.body?.isValid !== 'boolean') return res.sendStatus(400)
  const result = await db.query(
    `INSERT INTO votes(clip_id,voter,valid) SELECT id,$1,$3 FROM clips
    WHERE id=$2 AND speaker<>$1 AND consent_version=$4 ON CONFLICT DO NOTHING`,
    [req.person.id, req.params.id, req.body.isValid, version],
  )
  if (!result.rowCount) return res.sendStatus(409)
  res.json({ challengeEnded: false })
})
app.post('/api/v1/sentences', async (req, res) => {
  if (preview) return res.sendStatus(403)
  const text = req.body?.sentence
  const source = req.body?.source
  if (
    req.body?.localeName !== 'tt' ||
    typeof source !== 'string' ||
    !source.trim() ||
    source.length > 500 ||
    /[\r\n\t]/.test(source)
  )
    return res.sendStatus(400)
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 500 ||
    /[\r\n\t]/.test(text)
  )
    return res.sendStatus(400)
  const result = await db.query(
    "INSERT INTO sentences(text,source,author,status) VALUES ($1,$3,$2,'pending') ON CONFLICT DO NOTHING",
    [text.trim(), req.person.id, source.trim()],
  )
  res.sendStatus(result.rowCount ? 201 : 409)
})
app.use('/api', (req, res, next) => (req.member ? next() : res.sendStatus(403)))
app.get('/api/admin/reports', async (req, res) => {
  if (!req.admin) return res.sendStatus(403)
  res.json(
    (
      await db.query(
        'SELECT kind,target,reasons,created_at FROM feedback WHERE reasons IS NOT NULL ORDER BY created_at DESC LIMIT 100',
      )
    ).rows,
  )
})
app.patch('/api/v1/user_client', async (req, res) => {
  const name = req.body?.username
  if (typeof name !== 'string' || name.length > 80) return res.sendStatus(400)
  await db.query('UPDATE contributors SET display_name=$1 WHERE id=$2', [
    name.trim(),
    req.person.id,
  ])
  res.json({
    client_id: req.person.id,
    username: name.trim(),
    languages: req.person.languages,
    awards: [],
  })
})
app.post('/api/profile', async (req, res) => {
  const { name, goal } = req.body
  if (
    typeof name !== 'string' ||
    name.length > 80 ||
    !Number.isInteger(goal) ||
    goal < 1 ||
    goal > 1000
  )
    return res.sendStatus(400)
  await db.query(
    'UPDATE contributors SET display_name=$1,daily_goal=$2 WHERE id=$3',
    [name, goal, req.person.id],
  )
  res.sendStatus(204)
})
app.get('/api/v1/sentences/review', async (req, res) => {
  const { rows } = await db.query(
    `SELECT id AS "sentenceId",text AS sentence,source,1 AS "localeId", false AS "isValid", '' AS "variantTag", '' AS "variantName" FROM sentences s WHERE status='pending' AND author<>$1
    AND NOT EXISTS (SELECT FROM sentence_votes WHERE sentence_id=s.id AND voter=$1) ORDER BY created_at LIMIT 1`,
    [req.person.id],
  )
  res.json(rows)
})
app.post('/api/v1/sentences/vote', async (req, res) => {
  const { sentence_id, vote } = req.body
  if (typeof vote !== 'boolean') return res.sendStatus(400)
  const saved = await transaction(async client => {
    const values = [sentence_id, req.person.id]
    const pending = await client.query(
      "SELECT FROM sentences WHERE id=$1 AND author<>$2 AND status='pending' FOR UPDATE",
      values,
    )
    if (!pending.rowCount) return false
    const result = await client.query(
      'INSERT INTO sentence_votes VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [...values, vote],
    )
    await client.query(
      `UPDATE sentences SET status=CASE WHEN $2 THEN 'accepted' ELSE 'rejected' END
      WHERE id=$1 AND (SELECT count(*) FROM sentence_votes WHERE sentence_id=$1 AND valid=$2)>=2`,
      [sentence_id, vote],
    )
    return result.rowCount
  })
  res.sendStatus(saved ? 204 : 409)
})
app.post(
  '/api/v1/tt/bulk_submissions',
  express.raw({ type: 'text/plain', limit: '1mb' }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length)
      return res.sendStatus(400)
    const path = 'pending/' + randomUUID() + '.txt'
    await store.upload(store.submissions, path, req.body, 'text/plain')
    await db.query('INSERT INTO submissions(author,path) VALUES ($1,$2)', [
      req.person.id,
      path,
    ])
    res.sendStatus(201)
  },
)
app.use('/api/admin', (req, res, next) =>
  req.admin ? next() : res.sendStatus(403),
)
app.get('/api/admin/submissions', async (_, res) => {
  const { rows } = await db.query(
    'SELECT id,path FROM submissions WHERE reviewed_at IS NULL ORDER BY created_at LIMIT 50',
  )
  res.json(
    await Promise.all(
      rows.map(async row => ({
        id: row.id,
        url: await store.signedUrl(store.submissions, row.path),
      })),
    ),
  )
})
app.post('/api/admin/submissions/:id', async (req, res) => {
  if (typeof req.body?.accept !== 'boolean') return res.sendStatus(400)
  await transaction(async client => {
    const { rows } = await client.query(
      'UPDATE submissions SET reviewed_at=now() WHERE id=$1 AND reviewed_at IS NULL RETURNING *',
      [req.params.id],
    )
    if (!rows.length || !req.body.accept) return
    const file = await store.read(store.submissions, rows[0].path)
    const lines = (await file.Body.transformToString())
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
    await client.query(
      `INSERT INTO sentences(text,source,author,status) SELECT line,$2,$3,'pending'
      FROM unnest($1::text[]) line ON CONFLICT DO NOTHING`,
      [lines, rows[0].path, rows[0].author],
    )
  })
  res.sendStatus(204)
})
app.use((err, req, res, next) => {
  console.error(req.path, err.code || err.name)
  res.sendStatus(err.code === '22P02' ? 400 : err.status || 500)
})
app.listen(9000)
