CREATE TABLE live_widgets (
  device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  widgets TEXT NOT NULL,
  reported_at TEXT NOT NULL
);
