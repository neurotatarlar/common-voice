import express from 'express'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../web/', import.meta.url))
const languages = [
  {
    id: 1,
    name: 'tt',
    native_name: 'Татарча',
    english_name: 'Tatar',
    is_contributable: true,
  },
  {
    id: 2,
    name: 'en',
    native_name: 'English',
    english_name: 'English',
    is_contributable: false,
  },
]

async function translations(locale) {
  const folder = join(root, 'locales/common-voice', locale)
  const files = await readdir(folder, { recursive: true })
  const parts = await Promise.all(
    files
      .filter(file => file.endsWith('.ftl'))
      .sort()
      .map(file => readFile(join(folder, file), 'utf8')),
  )
  return parts
    .join('\n\n')
    .replace(
      /^accept-privacy-and-terms = .*$/m,
      locale === 'tt'
        ? 'accept-privacy-and-terms = Язмаларымны CC0 шартларында тапшырам. <termsLink>Шартларны</termsLink> һәм <privacyLink>хосусыйлык сәясәтен</privacyLink> кабул итәм.'
        : 'accept-privacy-and-terms = I dedicate my recordings under CC0 and agree to the <termsLink>Terms</termsLink> and <privacyLink>Privacy Notice</privacyLink>.',
    )
    .replaceAll(
      'commonvoice@mozilla.com',
      locale === 'tt' ? 'элемтә формасы' : 'contact form',
    )
}

export function mountLegacyRoutes(app, guestOnly) {
  app.get(['/record', '/tt/record', '/en/record'], (_, res) =>
    res.redirect('/tt/speak'),
  )
  app.get(
    ['/tt/sentence-collector-redirect', '/en/sentence-collector-redirect'],
    (_, res) => res.redirect('/tt/write'),
  )
  if (guestOnly)
    app.get(
      /^\/(tt|en)\/(?:login-(?:success|failure)|review|profile(?:\/.*)?|dashboard(?:\/.*)?|awards|challenge|goals|stats)\/?$/,
      (req, res) => res.redirect('/' + req.params[0]),
    )
  // Legacy upstream links have no local programme or dataset catalogue.
  app.get(
    /^\/(tt|en)\/(?:language\/request(?:\/success)?|partner|landing\/sodedif|data|datasets|olddatasets|demo(?:\/.*)?|challenge-terms)\/?$/,
    (req, res) => res.redirect('/' + req.params[0] + '/about'),
  )
  app.get(/^\/en\/(speak|listen|write|review)\/?$/, (req, res) =>
    res.redirect('/tt/' + req.params[0]),
  )
}

export function mountFrontend(app, db, preview) {
  for (const dir of ['dist', 'img', 'font']) {
    app.use('/' + dir, express.static(join(root, dir)))
  }
  // The upstream favicon is a PNG despite its .ico filename.
  app.get(['/favicon.ico', '/favicon.png'], (_, res) =>
    res.type('png').sendFile(join(root, 'favicon.ico')),
  )
  app.get(['/', '/speak', '/listen', '/write', '/review'], (req, res) =>
    res.redirect(
      '/tt' + (req.path === '/' ? req.originalUrl.slice(1) : req.originalUrl),
    ),
  )
  let html
  app.get(/^\/(tt|en)(\/.*)?$/, async (_, res) => {
    // Serve the upstream bundle without loading Mozilla's analytics or fundraising scripts.
    res.set('Content-Security-Policy', "script-src 'self'")
    if (!html) {
      const index = await readFile(join(root, 'index.html'), 'utf8')
      html = index
        .replace(
          'https://commonvoice.mozilla.org/img/voice-touch-icon.png',
          '/favicon.png',
        )
        .replace(
          /<script\b(?![^>]*src="\/dist\/)[^>]*>[\s\S]*?<\/script>/gi,
          '',
        )
        .replace(
          '<head>',
          '<head><link rel="icon" type="image/png" href="/favicon.png"><script src="/analytics-disabled.js"></script>',
        )
      html = html.replace(
        '<html ',
        '<html data-operator="yasalma" data-recording-consent="cc0-1.0-v1" ' +
          (preview || !process.env.OIDC_ISSUER
            ? 'data-guest-only="true" '
            : ''),
      )
      if (preview)
        html = html.replace(
          '<html ',
          '<html data-preview-notice="Сынау язмалары саклана. Алар ачык җыентыкка кертелми." ',
        )
    }
    res.type('html').send(html)
  })
  app.get('/analytics-disabled.js', (_, res) =>
    res.type('js').send('window.ga = window.gtag = function () {}'),
  )
  app.get('/api/v1/languages', async (_, res) => {
    const { rows } = await db.query(
      "SELECT count(*)::int AS total FROM sentences WHERE status='accepted'",
    )
    res.json(
      languages.map(language => ({
        ...language,
        is_translated: true,
        text_direction: 'LTR',
        sentenceCount: {
          currentCount: language.is_contributable ? rows[0].total : 0,
          targetSentenceCount: 5000,
        },
      })),
    )
  })
  for (const { name } of languages) {
    let messages
    app.get('/api/v1/languages/' + name + '/translations', async (_, res) => {
      messages ??= await translations(name)
      res.type('text/plain').send(messages)
    })
  }
  app.get('/spontaneous-speech/beta/api/v1/locales', (_, res) =>
    res.json({ locales: { contributable: [] } }),
  )
  app.get('/spontaneous-speech/*path', (_, res) => res.redirect('/tt/speak'))
  app.get('/cross-locale-messages.json', (_, res) => res.json({}))
  app.get('/api/v1/server_date', (_, res) => res.json(new Date()))
  app.get(
    [
      '/api/v1/language/variants{/:locale}',
      '/api/v1/language/accents{/:locale}',
    ],
    (_, res) => res.json([]),
  )
}
