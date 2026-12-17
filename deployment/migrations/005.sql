-- Test text must never enter recording, moderation or release queries.
CREATE TABLE preview_sentences (
  text text PRIMARY KEY,
  source text NOT NULL,
  author uuid NOT NULL REFERENCES contributors,
  created_at timestamptz NOT NULL DEFAULT now()
);
