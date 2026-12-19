-- One row per saved build per UTC day its shopping-list progress was saved:
-- PUT /api/builds/:id/progress and a build save that carries its list
-- (routes/progress.ts, routes/builds.ts) insert it, ignoring the day's
-- repeats. It is what the owner's stats page (routes/admin.ts) counts
-- shopping-list use per day from; build_progress.updated_at keeps only the
-- latest write, so days before this migration can't be filled in.
--
-- No foreign keys, on purpose: a deleted build or account keeps the days it
-- was used, and deleting one never has to clear rows here first.
CREATE TABLE shopping_days (
  day TEXT NOT NULL,
  build_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (day, build_id)
);
