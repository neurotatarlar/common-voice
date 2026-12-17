ALTER TABLE clips ADD COLUMN duration_ms integer CHECK (duration_ms > 0);
ALTER TABLE contributors ADD COLUMN languages jsonb NOT NULL DEFAULT '[]';
