# apps/api/ingestion/action_hub.py
"""
Track 3: Unified Action Hub Persistence Layer
SQLite storage and CRUD service for ActionItemDTO objects.
Thread-safe, parameterized queries preventing SQL injection.
"""
import os
import json
import sqlite3
import time
import uuid
from typing import List, Optional, Dict, Any
from apps.api.schemas.contracts import ActionItemDTO

# Canonical local database file path
DB_DIR = os.getenv(
    "TARS_DATA_DIR",
    os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".tars")),
)
DEFAULT_DB_PATH = os.getenv(
    "TARS_ACTION_HUB_DB",
    os.path.join(DB_DIR, "action_hub.sqlite3"),
)


class TaskUpdateConflict(Exception):
    def __init__(self, current: dict, fields: list[str]):
        super().__init__("The task changed while it was being edited.")
        self.detail = {"code": "TASK_UPDATE_CONFLICT", "current": current, "fields": fields}


class ActionHubRepository:
    def __init__(self, db_path: str = DEFAULT_DB_PATH):
        self.db_path = db_path
        self._ensure_tables()

    def _get_connection(self) -> sqlite3.Connection:
        os.makedirs(os.path.dirname(os.path.abspath(self.db_path)), exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout = 5000;")
        return conn

    def _ensure_tables(self) -> None:
        with self._get_connection() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS action_items (
                    id TEXT PRIMARY KEY,
                    description TEXT NOT NULL,
                    owner TEXT NOT NULL,
                    deadline INTEGER,
                    status TEXT NOT NULL DEFAULT 'OPEN',
                    source_type TEXT NOT NULL,
                    source_id TEXT NOT NULL,
                    source_offset TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                );
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_status ON action_items(status);"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_owner ON action_items(owner);"
            )
            conn.execute("""
                CREATE TABLE IF NOT EXISTS call_commitment_reviews (
                    call_id TEXT NOT NULL,
                    commitment_index INTEGER NOT NULL,
                    task_id TEXT,
                    PRIMARY KEY (call_id, commitment_index)
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS task_reviews (
                    id TEXT PRIMARY KEY,
                    created_at INTEGER NOT NULL,
                    entries TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS task_activity (
                    id INTEGER PRIMARY KEY,
                    item_id TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    actor TEXT,
                    reason TEXT,
                    changes TEXT NOT NULL
                )
            """)
            conn.execute("CREATE INDEX IF NOT EXISTS task_activity_item ON task_activity(item_id, id)")
            conn.execute("""
                CREATE TRIGGER IF NOT EXISTS remove_task_activity AFTER DELETE ON action_items
                BEGIN
                    DELETE FROM task_activity WHERE item_id = OLD.id;
                END
            """)
            columns = {row["name"] for row in conn.execute("PRAGMA table_info(action_items)")}
            for name, definition in (
                ("title", "TEXT"), ("department", "TEXT DEFAULT 'General'"),
                ("priority", "TEXT NOT NULL DEFAULT 'MEDIUM'"), ("assignee", "TEXT")
            ):
                if name not in columns:
                    conn.execute(f"ALTER TABLE action_items ADD COLUMN {name} {definition}")
            conn.commit()

    def create(self, item: ActionItemDTO) -> ActionItemDTO:
        item_id = item.id if item.id else f"ACT-{uuid.uuid4().hex[:8].upper()}"
        item.id = item_id
        with self._get_connection() as conn:
            self._insert_item(conn, item)
        return item.model_copy(update={"status": item.status or "OPEN", "source_offset": item.source_offset or ""})

    @staticmethod
    def _insert_item(conn, item):
        conn.execute(
                """
                INSERT INTO action_items (
                    id, description, owner, deadline, status,
                    source_type, source_id, source_offset, created_at, title, department, priority, assignee
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item.id,
                    item.description,
                    item.owner,
                    item.deadline,
                    item.status or "OPEN",
                    item.source_type,
                    item.source_id,
                    item.source_offset or "",
                    int(time.time()), item.title, item.department, item.priority, item.assignee,
                ),
            )

    def commitment_reviews(self, call_id: str) -> dict[int, str | None]:
        with self._get_connection() as conn:
            return {row[0]: row[1] for row in conn.execute(
                "SELECT commitment_index, task_id FROM call_commitment_reviews WHERE call_id = ?", (call_id,),
            )}

    def review_commitment(self, call_id: str, index: int, task: ActionItemDTO | None) -> str | None:
        with self._get_connection() as conn:
            conn.execute("BEGIN IMMEDIATE")
            existing = conn.execute(
                "SELECT task_id FROM call_commitment_reviews WHERE call_id = ? AND commitment_index = ?",
                (call_id, index),
            ).fetchone()
            if existing is not None:
                return existing[0]
            task_id = task.id if task else None
            if task:
                self._insert_item(conn, task)
            conn.execute("INSERT INTO call_commitment_reviews VALUES (?, ?, ?)", (call_id, index, task_id))
            return task_id

    @staticmethod
    def _from_row(row: sqlite3.Row) -> ActionItemDTO:
        return ActionItemDTO(**{key: row[key] for key in ActionItemDTO.model_fields})

    def get_by_id(self, item_id: str) -> Optional[ActionItemDTO]:
        with self._get_connection() as conn:
            cursor = conn.execute(
                "SELECT * FROM action_items WHERE id = ?", (item_id,)
            )
            row = cursor.fetchone()
            if not row:
                return None
            return self._from_row(row)

    def get(self, item_id: str) -> Optional[ActionItemDTO]:
        """Alias for get_by_id to maintain interface compatibility with core repository."""
        return self.get_by_id(item_id)

    def list_all(self) -> List[ActionItemDTO]:
        """Alias for list_items to maintain interface compatibility with core repository."""
        return self.list_items()

    def list_items(
        self,
        status: Optional[str] = None,
        owner: Optional[str] = None,
        source_type: Optional[str] = None,
    ) -> List[ActionItemDTO]:
        query = "SELECT * FROM action_items WHERE 1=1"
        params: List[Any] = []

        if status:
            query += " AND status = ?"
            params.append(status.upper())
        if owner:
            query += " AND owner = ?"
            params.append(owner)
        if source_type:
            query += " AND source_type = ?"
            params.append(source_type.upper())

        query += " ORDER BY created_at DESC"

        with self._get_connection() as conn:
            cursor = conn.execute(query, params)
            rows = cursor.fetchall()
            return [self._from_row(row) for row in rows]

    def update(self, item_id: str, updates: Dict[str, Any], *, actor: str | None = None) -> Optional[ActionItemDTO]:
        allowed_fields = {
            "title", "department", "priority", "assignee",
            "description",
            "owner",
            "deadline",
            "status",
            "source_type",
            "source_id",
            "source_offset",
        }
        filtered_updates = {
            k: v for k, v in updates.items()
            if k in allowed_fields and (v is not None or k == "deadline")
        }

        if not filtered_updates:
            return self.get_by_id(item_id)

        with self._get_connection() as conn:
            conn.execute("BEGIN IMMEDIATE")
            before = conn.execute("SELECT * FROM action_items WHERE id = ?", (item_id,)).fetchone()
            if before is None:
                return None
            tracked = ("owner", "deadline", "status")
            expected = updates.get("expected")
            if isinstance(expected, dict):
                conflicts = [
                    field for field in tracked if field in expected and field in filtered_updates
                    and before[field] != expected[field] and before[field] != filtered_updates[field]
                ]
                if conflicts:
                    raise TaskUpdateConflict({field: before[field] for field in tracked}, conflicts)
            set_clause = ", ".join(f"{key} = ?" for key in filtered_updates)
            conn.execute(f"UPDATE action_items SET {set_clause} WHERE id = ?", (*filtered_updates.values(), item_id))
            after = conn.execute("SELECT * FROM action_items WHERE id = ?", (item_id,)).fetchone()
            result = self._from_row(after)
            changes = [
                {"field": field, "before": before[field], "after": after[field]}
                for field in tracked if before[field] != after[field]
            ]
            if changes:
                reason = updates.get("reason")
                conn.execute(
                    "INSERT INTO task_activity(item_id, created_at, actor, reason, changes) VALUES (?, ?, ?, ?, ?)",
                    (item_id, time.time_ns() // 1_000_000, actor,
                     (reason.strip()[:500] or None) if isinstance(reason, str) else None,
                     json.dumps(changes, ensure_ascii=False)),
                )
            return result

    def get_task_activity(self, item_id: str, before: int | None) -> list[dict]:
        with self._get_connection() as conn:
            rows = conn.execute(
                """SELECT id, created_at, actor, reason, changes FROM task_activity
                   WHERE item_id = ? AND (? IS NULL OR id < ?) ORDER BY id DESC LIMIT 20""",
                (item_id, before, before),
            ).fetchall()
        return [{**dict(row), "changes": json.loads(row["changes"])} for row in rows]

    def delete(self, item_id: str) -> bool:
        with self._get_connection() as conn:
            cursor = conn.execute(
                "DELETE FROM action_items WHERE id = ?", (item_id,)
            )
            conn.commit()
            return cursor.rowcount > 0

    def save_task_review(self, review_id: str, entries: list[dict]) -> dict:
        with self._get_connection() as conn:
            conn.execute(
                "INSERT INTO task_reviews VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
                (review_id, time.time_ns() // 1_000_000, json.dumps(entries, ensure_ascii=False)),
            )
            row = conn.execute("SELECT * FROM task_reviews WHERE id = ?", (review_id,)).fetchone()
        return {**dict(row), "entries": json.loads(row["entries"])}

    def list_task_reviews(self, before: int | None, limit: int) -> list[dict]:
        with self._get_connection() as conn:
            rows = conn.execute(
                """SELECT rowid AS cursor, id, created_at FROM task_reviews
                   WHERE (? IS NULL OR rowid < ?) ORDER BY rowid DESC LIMIT ?""",
                (before, before, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def get_task_review(self, review_id: str) -> dict | None:
        with self._get_connection() as conn:
            row = conn.execute("SELECT * FROM task_reviews WHERE id = ?", (review_id,)).fetchone()
        return {**dict(row), "entries": json.loads(row["entries"])} if row else None

    def clear(self) -> None:
        with self._get_connection() as conn:
            conn.execute("DELETE FROM action_items")
            conn.execute("DELETE FROM task_reviews")
            conn.commit()


# Singleton repository instance
action_hub_repo = ActionHubRepository()
