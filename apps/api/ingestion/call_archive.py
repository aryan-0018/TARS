"""Completed calls are durable. Pending audio stays in the worker queue."""
from contextlib import closing
import json
from pathlib import Path
import sqlite3


class CallArchive:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, record TEXT)")
            db.execute("CREATE TABLE IF NOT EXISTS removed (id TEXT PRIMARY KEY)")

    def connect(self):
        return sqlite3.connect(self.path, timeout=10)

    def save(self, task):
        fields = ("task_id", "file_path", "client_name", "created_at", "started_at",
                  "completed_at", "transcript", "transcript_segments", "duration_seconds", "spec_result")
        payload = json.dumps({key: getattr(task, key) for key in fields}, default=str)
        with closing(self.connect()) as db, db:
            db.execute("""INSERT OR REPLACE INTO calls SELECT ?, ?
                          WHERE NOT EXISTS (SELECT 1 FROM removed WHERE id=?)""",
                       (task.task_id, payload, task.task_id))

    def restore(self):
        with closing(self.connect()) as db:
            return [json.loads(row[0]) for row in db.execute("SELECT record FROM calls ORDER BY rowid")]

    def forget(self, ids):
        with closing(self.connect()) as db, db:
            for key in ids:
                db.execute("DELETE FROM calls WHERE id=?", (key,))
                db.execute("INSERT OR IGNORE INTO removed VALUES (?)", (key,))

    def removed(self):
        with closing(self.connect()) as db:
            return {row[0] for row in db.execute("SELECT id FROM removed")}
