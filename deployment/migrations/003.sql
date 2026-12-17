CREATE TABLE privacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contributor uuid NOT NULL REFERENCES contributors,
  message text NOT NULL CHECK(length(message) BETWEEN 1 AND 1500),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
