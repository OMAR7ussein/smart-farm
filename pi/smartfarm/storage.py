"""Local SQLite: last config + schedules from the server (so irrigation keeps working offline),
which schedule occurrences already ran, and an outbox of messages to send when the broker is back."""
from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fired (key TEXT PRIMARY KEY, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, payload TEXT NOT NULL, qos INTEGER NOT NULL);
"""
OUTBOX_MAX = 20000  # ~ 2 days of telemetry every 10 s


class Storage:
    def __init__(self, path: str):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._db.executescript(SCHEMA)
        self._lock = threading.Lock()

    # ---- key/value (config, schedules)
    def get(self, k, default=None):
        with self._lock:
            row = self._db.execute("SELECT v FROM kv WHERE k=?", (k,)).fetchone()
        return json.loads(row[0]) if row else default

    def put(self, k, value):
        with self._lock, self._db:
            self._db.execute("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)", (k, json.dumps(value)))

    # ---- schedule occurrences already handled
    def was_fired(self, key: str) -> bool:
        with self._lock:
            return self._db.execute("SELECT 1 FROM fired WHERE key=?", (key,)).fetchone() is not None

    def mark_fired(self, key: str, at: str):
        with self._lock, self._db:
            self._db.execute("INSERT OR IGNORE INTO fired(key,at) VALUES(?,?)", (key, at))
            self._db.execute("DELETE FROM fired WHERE at < date(?, '-60 days')", (at[:10],))

    # ---- outbox
    def queue(self, topic: str, payload: dict, qos: int):
        with self._lock, self._db:
            self._db.execute("INSERT INTO outbox(topic,payload,qos) VALUES(?,?,?)", (topic, json.dumps(payload), qos))
            n = self._db.execute("SELECT COUNT(*) FROM outbox").fetchone()[0]
            if n > OUTBOX_MAX:  # drop the oldest telemetry first
                self._db.execute(
                    "DELETE FROM outbox WHERE id IN (SELECT id FROM outbox WHERE topic LIKE '%/telemetry' ORDER BY id LIMIT ?)",
                    (n - OUTBOX_MAX,),
                )

    def peek(self, limit=200):
        with self._lock:
            return self._db.execute("SELECT id,topic,payload,qos FROM outbox ORDER BY id LIMIT ?", (limit,)).fetchall()

    def ack(self, ids):
        if ids:
            with self._lock, self._db:
                self._db.executemany("DELETE FROM outbox WHERE id=?", [(i,) for i in ids])
