-- One row per user per UTC day they were signed in: GET /api/users/me
-- (handleGetMe, which the site calls once per sign-in and once per page load
-- that restores a session) inserts it, ignoring the day's repeats. It is
-- what the owner's stats page (routes/admin.ts) counts "signed-in users per
-- day" from; users.last_login_at keeps only the latest, so history before
-- this migration can't be reconstructed and isn't backfilled.
CREATE TABLE user_logins (
  day TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (day, user_id)
);
