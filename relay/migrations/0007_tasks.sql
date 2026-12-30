CREATE TABLE task_sources (
  source TEXT PRIMARY KEY,
  synced_at TEXT,
  next_page INTEGER NOT NULL DEFAULT 1,
  sync_started_at TEXT
);
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL REFERENCES task_sources(source),
  updated_at TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX tasks_source ON tasks(source, updated_at);
CREATE TABLE task_tombstones (
  source TEXT NOT NULL REFERENCES task_sources(source),
  id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(source, id)
);
CREATE TABLE task_operations (
  id TEXT PRIMARY KEY,
  principal TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  task_id TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX task_writer ON task_operations(task_id) WHERE status='pending';
CREATE TABLE task_deliveries (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
