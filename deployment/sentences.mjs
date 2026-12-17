import { db, transaction } from './db.mjs'

export function mountSentenceSubmission(app, preview) {
  app.post(
    ['/api/v1/sentences', '/api/v1/sentences/batch'],
    async (req, res) => {
      const batch = req.path.endsWith('/batch')
      if (batch && !req.member) return res.sendStatus(403)
      const { source, localeName, sentence, sentences } = req.body || {}
      const input = batch ? sentences : sentence
      if (
        localeName !== 'tt' ||
        typeof input !== 'string' ||
        typeof source !== 'string' ||
        !source.trim() ||
        source.length > 500 ||
        /[\r\n\t]/.test(source)
      )
        return res.sendStatus(400)
      const lines = batch
        ? input
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(Boolean)
        : [input.trim()]
      if (!lines.length || lines.length > 1000) return res.sendStatus(400)
      const valid = lines.filter(
        line => line.length > 0 && line.length <= 500 && !/[\r\n\t]/.test(line),
      )
      if (!batch && !valid.length) return res.sendStatus(400)
      const sql = preview
        ? 'INSERT INTO preview_sentences(text,source,author) SELECT line,$2,$3 FROM unnest($1::text[]) line'
        : "INSERT INTO sentences(text,source,author,status) SELECT line,$2,$3,'pending' FROM unnest($1::text[]) line"
      const result = await db.query(
        sql + ' ON CONFLICT(text) DO NOTHING RETURNING text',
        [valid, source.trim(), req.person.id],
      )
      if (!batch)
        return result.rowCount
          ? res.status(201).json({})
          : res.status(409).send('ALREADY_EXISTS')
      const inserted = new Set(result.rows.map(row => row.text))
      const invalid = lines
        .filter(line => !inserted.delete(line))
        .map(sentence => ({
          sentence,
          errorType: sentence.length > 500 ? 'TOO_LONG' : 'OTHER',
        }))
      res.json({
        valid_sentences_count: result.rowCount,
        total_count: lines.length,
        invalid_sentences_count: invalid.length,
        invalid_sentences: invalid,
      })
    },
  )
}

// Mount only after the account middleware.
export function mountSentenceReview(app) {
  app.get('/api/v1/sentences/review', async (req, res) => {
    if (req.query.localeId && req.query.localeId !== '1')
      return res.sendStatus(400)
    const { rows } = await db.query(
      `SELECT id AS "sentenceId",text AS sentence,source,1 AS "localeId", NULL AS "isValid", '' AS "variantTag", '' AS "variantName" FROM sentences s WHERE status='pending' AND author<>$1
    AND NOT EXISTS (SELECT FROM sentence_votes WHERE sentence_id=s.id AND voter=$1) AND NOT EXISTS (SELECT FROM feedback WHERE contributor=$1 AND kind='sentence' AND target=s.id)
    ORDER BY created_at LIMIT 25`,
      [req.person.id],
    )
    res.json({ pendingSentences: rows })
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
}
