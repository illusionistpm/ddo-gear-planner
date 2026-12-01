-- Players' reports of wrong item data (POST /api/reports, routes/reports.ts).
-- Anyone can send one, signed in or not. Every report lands here; a GitHub
-- issue is opened for it afterwards, best effort, and its number recorded in
-- github_issue_number - NULL when that failed or hasn't happened yet.
--
-- contact is whatever the reporter offered for a reply: it's private, kept
-- here and never copied to the (public) issue. ip_hash is a SHA-256 of the
-- sender's IP, enough to tell one sender's reports apart without keeping the
-- address itself.
CREATE TABLE data_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_name TEXT,
  slot TEXT,
  affix TEXT,
  message TEXT NOT NULL,
  page_url TEXT NOT NULL,
  contact TEXT,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  github_issue_number INTEGER
);

CREATE INDEX idx_data_reports_created_at ON data_reports (created_at);
