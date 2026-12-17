CREATE TABLE contributors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text UNIQUE,
  display_name text NOT NULL DEFAULT '',
  avatar text,
  daily_goal integer CHECK (daily_goal BETWEEN 1 AND 1000),
  consent_version text,
  consent_at timestamptz
);
CREATE TABLE sentences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  text text UNIQUE NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
  source text NOT NULL,
  author uuid REFERENCES contributors,
  status text NOT NULL CHECK (status IN ('pending','accepted','rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sentence_votes (
  sentence_id uuid REFERENCES sentences,
  voter uuid REFERENCES contributors,
  valid boolean NOT NULL,
  PRIMARY KEY (sentence_id,voter)
);
CREATE TABLE clips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  speaker uuid NOT NULL REFERENCES contributors,
  sentence_id uuid NOT NULL REFERENCES sentences,
  path text UNIQUE NOT NULL,
  consent_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (speaker,sentence_id)
);
CREATE TABLE votes (
  clip_id uuid REFERENCES clips,
  voter uuid REFERENCES contributors,
  valid boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clip_id,voter)
);
CREATE INDEX votes_by_user ON votes(voter,created_at);
CREATE TABLE submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author uuid NOT NULL REFERENCES contributors,
  path text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
