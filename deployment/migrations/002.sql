CREATE TABLE feedback (
  contributor uuid REFERENCES contributors,
  kind text NOT NULL CHECK (kind IN ('sentence','clip')),
  target uuid NOT NULL,
  reasons text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contributor,kind,target)
);
CREATE INDEX feedback_target ON feedback(kind,target) WHERE reasons IS NOT NULL;
