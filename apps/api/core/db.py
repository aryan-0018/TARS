import sqlite3
import json
import os
import threading
from typing import Optional, List, Dict, Any

def get_db_path() -> str:
    return os.getenv("TARS_DB_PATH", "tars_local.db")

DB_PATH = get_db_path()

class LocalDB:
    def __init__(self):
        self.local = threading.local()

    @property
    def db_path(self) -> str:
        return get_db_path()

    def get_connection(self):
        target_path = self.db_path
        conn = getattr(self.local, "conn", None)
        conn_path = getattr(self.local, "conn_path", None)

        if conn is None or conn_path != target_path:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
            db_dir = os.path.dirname(os.path.abspath(target_path))
            if db_dir:
                os.makedirs(db_dir, exist_ok=True)
            conn = sqlite3.connect(target_path, check_same_thread=False, timeout=60.0)
            conn.row_factory = sqlite3.Row
            try:
                conn.execute('PRAGMA journal_mode=WAL;')
                conn.execute('PRAGMA busy_timeout=60000;')
            except Exception:
                pass
            self.local.conn = conn
            self.local.conn_path = target_path
            # Try loading sqlite-vec extension if available
            try:
                import sqlite_vec
                conn.enable_load_extension(True)
                sqlite_vec.load(conn)
                conn.enable_load_extension(False)
            except ImportError:
                pass
            except Exception as e:
                print(f"Warning: sqlite-vec could not be loaded: {e}")
        return self.local.conn

    def close_connection(self):
        conn = getattr(self.local, "conn", None)
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
            self.local.conn = None
            self.local.conn_path = None

    def initialize(self):
        conn = self.get_connection()
        # Ensure WAL mode for safe concurrency
        conn.execute('PRAGMA journal_mode=WAL;')

        cursor = conn.cursor()
        
        # Memory table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                record_type TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                source TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                tags TEXT,
                related_ids TEXT,
                vector_ref TEXT,
                clearance TEXT NOT NULL DEFAULT 'ALL_TEAM'
            )
        ''')
        
        # Chat Sessions table (Persistent Company Knowledge Chatbot)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS chat_sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_deleted INTEGER DEFAULT 0
            )
        ''')
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id, updated_at DESC);")

        # Chat Messages table (Persistent Company Knowledge Chatbot)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                citations TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_deleted INTEGER DEFAULT 0
            )
        ''')
        cursor.execute("PRAGMA table_info(chat_messages)")
        msg_cols = [row[1] for row in cursor.fetchall()]
        if "channel_id" in msg_cols:
            cursor.execute("DROP TABLE chat_messages")
            cursor.execute('''
                CREATE TABLE chat_messages (
                    id TEXT PRIMARY KEY,
                    chat_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    citations TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    is_deleted INTEGER DEFAULT 0
                )
            ''')
        else:
            if "chat_id" not in msg_cols:
                cursor.execute("ALTER TABLE chat_messages ADD COLUMN chat_id TEXT")
            if "role" not in msg_cols:
                cursor.execute("ALTER TABLE chat_messages ADD COLUMN role TEXT")
            if "citations" not in msg_cols:
                cursor.execute("ALTER TABLE chat_messages ADD COLUMN citations TEXT")
            if "is_deleted" not in msg_cols:
                cursor.execute("ALTER TABLE chat_messages ADD COLUMN is_deleted INTEGER DEFAULT 0")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_chat_messages_chat_id ON chat_messages(chat_id, created_at ASC);")
        
        # Audit Log table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS mcp_audit (
                id TEXT PRIMARY KEY,
                tool_name TEXT NOT NULL,
                arguments TEXT NOT NULL,
                actor TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                approval_state TEXT NOT NULL,
                result TEXT,
                error TEXT
            )
        ''')
        
        # Action Hub table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS action_items (
                id TEXT PRIMARY KEY,
                description TEXT NOT NULL,
                owner TEXT NOT NULL,
                deadline INTEGER,
                status TEXT NOT NULL,
                source_type TEXT NOT NULL,
                source_id TEXT NOT NULL,
                source_offset TEXT NOT NULL
            )
        ''')

        # Session table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS sessions (
                session_id TEXT PRIMARY KEY,
                tars_user TEXT NOT NULL,
                tars_role TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )
        ''')

        # Users table (Custom User Registry)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                role TEXT NOT NULL,
                department TEXT NOT NULL,
                clearance TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                company_id TEXT,
                company_name TEXT
            )
        ''')

        # Safe schema migration for existing SQLite databases
        cursor.execute("PRAGMA table_info(users)")
        existing_cols = [row[1] for row in cursor.fetchall()]
        if "company_id" not in existing_cols:
            cursor.execute("ALTER TABLE users ADD COLUMN company_id TEXT")
        if "company_name" not in existing_cols:
            cursor.execute("ALTER TABLE users ADD COLUMN company_name TEXT")


        # Documents table (Persistent Ingestion Lake Catalog)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS documents (
                doc_id TEXT PRIMARY KEY,
                filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_hash TEXT UNIQUE NOT NULL,
                department TEXT NOT NULL,
                clearance TEXT NOT NULL,
                format TEXT NOT NULL,
                file_size_bytes INTEGER NOT NULL,
                page_count INTEGER NOT NULL,
                table_count INTEGER NOT NULL,
                character_count INTEGER NOT NULL,
                chunk_count INTEGER NOT NULL,
                content TEXT NOT NULL,
                preview TEXT,
                ingested_at INTEGER NOT NULL,
                is_demo INTEGER DEFAULT 0
            )
        ''')

        # Safe schema migrations for demo-tagging and data isolation
        cursor.execute("PRAGMA table_info(documents)")
        doc_cols = [row[1] for row in cursor.fetchall()]
        if "is_demo" not in doc_cols:
            cursor.execute("ALTER TABLE documents ADD COLUMN is_demo INTEGER DEFAULT 0")

        cursor.execute('''
            CREATE TABLE IF NOT EXISTS decision_sources (
                decision_id TEXT PRIMARY KEY,
                source_type TEXT,
                source_id TEXT,
                source_offset TEXT,
                source_excerpt TEXT,
                updated_at INTEGER
            )
        ''')

        cursor.execute("PRAGMA table_info(action_items)")
        act_cols = [row[1] for row in cursor.fetchall()]
        if "is_demo" not in act_cols:
            cursor.execute("ALTER TABLE action_items ADD COLUMN is_demo INTEGER DEFAULT 0")

        cursor.execute("PRAGMA table_info(memories)")
        mem_cols = [row[1] for row in cursor.fetchall()]
        if "clearance" not in mem_cols:
            cursor.execute("ALTER TABLE memories ADD COLUMN clearance TEXT NOT NULL DEFAULT 'ALL_TEAM'")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_memories_clearance ON memories(clearance);")
        if "is_demo" not in mem_cols:
            cursor.execute("ALTER TABLE memories ADD COLUMN is_demo INTEGER DEFAULT 0")

        # FTS5 full-text search index with Porter stemming + automatic sync triggers
        try:
            cursor.execute('''
                CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
                    id UNINDEXED,
                    title,
                    content,
                    tags,
                    content='memories',
                    content_rowid='rowid',
                    tokenize='porter unicode61'
                )
            ''')
            cursor.execute("DROP TRIGGER IF EXISTS memories_au")
            cursor.execute('''
                CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
                    INSERT INTO memories_fts(rowid, id, title, content, tags)
                    VALUES (new.rowid, new.id, new.title, new.content, COALESCE(new.tags, ''));
                END;
            ''')
            cursor.execute('''
                CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
                    INSERT INTO memories_fts(memories_fts, rowid, id, title, content, tags)
                    VALUES ('delete', old.rowid, old.id, old.title, old.content, COALESCE(old.tags, ''));
                END;
            ''')
            cursor.execute('''
                CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE OF title, content, tags ON memories BEGIN
                    INSERT INTO memories_fts(memories_fts, rowid, id, title, content, tags)
                    VALUES ('delete', old.rowid, old.id, old.title, old.content, COALESCE(old.tags, ''));
                    INSERT INTO memories_fts(rowid, id, title, content, tags)
                    VALUES (new.rowid, new.id, new.title, new.content, COALESCE(new.tags, ''));
                END;
            ''')
            mem_cnt = cursor.execute("SELECT COUNT(*) FROM memories").fetchone()[0]
            fts_doc_cnt = cursor.execute("SELECT COUNT(*) FROM memories_fts_docsize").fetchone()[0]
            if mem_cnt != fts_doc_cnt:
                cursor.execute("INSERT INTO memories_fts(memories_fts) VALUES('rebuild')")
        except Exception as fts_err:
            print(f"Notice: FTS5 index initialization skipped: {fts_err}")

        # Think Tank Channels table (Workspace 4 Chat Persistence)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS thinktank_channels (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                topic TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_deleted INTEGER DEFAULT 0
            )
        ''')

        # Think Tank Messages table (Workspace 4 Chat CRUD)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS thinktank_messages (
                id TEXT PRIMARY KEY,
                channel_id TEXT NOT NULL,
                sender TEXT NOT NULL,
                sender_role TEXT DEFAULT 'ENGINEER',
                sender_type TEXT DEFAULT 'USER',
                text TEXT NOT NULL,
                provenance TEXT,
                is_ai INTEGER DEFAULT 0,
                is_edited INTEGER DEFAULT 0,
                is_deleted INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_thinktank_channel ON thinktank_messages(channel_id)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_thinktank_created ON thinktank_messages(created_at)")

        # Interaction Logs table (Hermes-Style Safe Telemetry & Learning)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS interaction_logs (
                id TEXT PRIMARY KEY,
                session_id TEXT,
                user_id TEXT,
                user_name TEXT,
                user_role TEXT,
                clearance TEXT,
                event_type TEXT NOT NULL,
                query TEXT,
                response TEXT,
                citations TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')

        # Mark cap table rows as EXECUTIVE_ONLY
        cursor.execute("UPDATE documents SET clearance = 'EXECUTIVE_ONLY' WHERE filename LIKE '%cap_table%' OR filename LIKE '%equity%';")
        cursor.execute("UPDATE memories SET clearance = 'EXECUTIVE_ONLY' WHERE (title LIKE '%cap_table%' OR title LIKE '%equity%' OR source LIKE '%cap_table%') AND (clearance IS NULL OR clearance != 'EXECUTIVE_ONLY');")

        # Company Profile table (Genesis Onboarding Institutional Memory)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS company_profile (
                id TEXT PRIMARY KEY,
                company_name TEXT NOT NULL,
                website TEXT,
                industry TEXT NOT NULL,
                stage TEXT NOT NULL,
                team_size TEXT NOT NULL,
                runway_months INTEGER,
                one_liner TEXT NOT NULL,
                core_thesis TEXT,
                icp TEXT,
                tech_stack TEXT,
                enterprise_policy TEXT DEFAULT 'REJECT_CUSTOM_FORKS',
                pricing_model TEXT DEFAULT 'USAGE_BASED',
                tars_tone TEXT DEFAULT 'CONCISE_EXECUTIVE',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')

        # Seed default demo personas if table is empty
        default_personas = [
            ("usr-alex", "Alex Vance", "alex@aetherflow.ai", "FOUNDER", "Executive", "EXECUTIVE_ONLY"),
            ("usr-elena", "Dr. Elena Rostova", "elena@aetherflow.ai", "ENGINEER", "Engineering", "ALL_TEAM"),
            ("usr-marcus", "Marcus Chen", "marcus@aetherflow.ai", "PRODUCT", "Product", "ALL_TEAM"),
            ("usr-sarah", "Sarah Jenkins", "sarah@aetherflow.ai", "SALES", "Sales & Growth", "ALL_TEAM"),
            ("usr-chloe", "Chloe Dubois", "chloe@aetherflow.ai", "NEW_HIRE", "Engineering", "ALL_TEAM"),
            ("usr-liam", "Liam Patel", "liam@aetherflow.ai", "ENGINEER", "Engineering", "ALL_TEAM"),
        ]
        import time as _t
        now_ts = int(_t.time())
        for u_id, u_name, u_email, u_role, u_dept, u_clr in default_personas:
            cursor.execute('''
                INSERT OR IGNORE INTO users (id, name, email, role, department, clearance, created_at, company_id, company_name)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (u_id, u_name, u_email, u_role, u_dept, u_clr, now_ts, "CMP-GENESIS-01", "AetherFlow Technologies, Inc."))

        # Isolate legacy demo users to Aetherflow
        cursor.execute("UPDATE users SET company_id = 'CMP-GENESIS-01', company_name = 'AetherFlow Technologies, Inc.' WHERE (company_id IS NULL OR company_id = '') AND id LIKE 'usr-%'")

        # Seed default Think Tank channels
        default_channels = [
            ("general", "#general", "Company strategic alignment & cross-functional topics"),
            ("strategy", "#strategy", "Fundraising, board discussions, and runway projections"),
            ("architecture", "#architecture", "Core invariants, database schema evolutions, and refactors"),
        ]
        for ch_id, ch_name, ch_topic in default_channels:
            cursor.execute('''
                INSERT OR IGNORE INTO thinktank_channels (id, name, topic)
                VALUES (?, ?, ?)
            ''', (ch_id, ch_name, ch_topic))

        # Seed default welcome message if thinktank_messages is empty
        cursor.execute("SELECT COUNT(*) FROM thinktank_messages")
        if cursor.fetchone()[0] == 0:
            cursor.execute('''
                INSERT INTO thinktank_messages (id, channel_id, sender, sender_role, sender_type, text, provenance, is_ai)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                "msg-welcome",
                "general",
                "TARS (@TARS)",
                "ASSISTANT",
                "AI",
                "Welcome to Discussions. Share an idea with your team or mention @TARS to look up a document. Use /teach followed by a decision to save it for later.",
                "TARS workspace guide",
                1
            ))

        # Seed unredacted Cap Table memory with EXECUTIVE_ONLY clearance and is_demo=1
        cursor.execute('''
            INSERT OR IGNORE INTO memories (id, record_type, title, content, source, timestamp, tags, clearance, is_demo)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (
            "MEM-CAP-TABLE-SEED",
            "DOCUMENT",
            "AetherFlow Cap Table & Founder Equity Allocation (Series Seed Unredacted)",
            "Confidential Cap Table Series Seed Unredacted: Total Authorized Shares: 10,000,000. Alex Vance (Founder & CEO): 4,500,000 shares (45.0% founder equity). Dr. Elena Rostova (Co-Founder & CTO): 3,000,000 shares (30.0% equity). Seed Investor Syndicate: 1,500,000 shares (15.0% preferred stock). Unallocated Employee Stock Option Pool (ESOP): 1,000,000 shares (10.0%). Valuation: $15M post-money valuation at $1.50 per share. Restricted Founder and Executive Clearance Only.",
            "CAP_TABLE_UNREDACTED",
            now_ts,
            "equity,cap_table,shares,executive,valuation",
            "EXECUTIVE_ONLY",
            1
        ))
        cursor.execute("UPDATE memories SET is_demo = 1 WHERE id = 'MEM-CAP-TABLE-SEED' OR title LIKE '%AetherFlow%';")
        
        conn.commit()

        # Guarantee synchronisation with sovereign vault database (.tars/vault.db)
        try:
            if os.getenv("TARS_IS_TEST") == "1" or os.getenv("TARS_TESTING") == "1" or os.getenv("PYTEST_CURRENT_TEST"):
                vault_path = os.getenv("TARS_VAULT_PATH")
                if not vault_path:
                    return
            else:
                vault_dir = os.path.join(os.getcwd(), ".tars")
                os.makedirs(vault_dir, exist_ok=True)
                vault_path = os.getenv("TARS_VAULT_PATH", os.path.join(vault_dir, "vault.db"))

            if os.path.abspath(vault_path) != os.path.abspath(self.db_path):
                vault_conn = sqlite3.connect(vault_path)
                vault_conn.execute('''
                    CREATE TABLE IF NOT EXISTS users (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        email TEXT UNIQUE NOT NULL,
                        role TEXT NOT NULL,
                        department TEXT NOT NULL,
                        clearance TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        company_id TEXT,
                        company_name TEXT
                    )
                ''')
                v_cursor = vault_conn.cursor()
                v_cursor.execute("PRAGMA table_info(users)")
                v_cols = [row[1] for row in v_cursor.fetchall()]
                if "company_id" not in v_cols:
                    vault_conn.execute("ALTER TABLE users ADD COLUMN company_id TEXT")
                if "company_name" not in v_cols:
                    vault_conn.execute("ALTER TABLE users ADD COLUMN company_name TEXT")

                vault_conn.execute('''
                    CREATE TABLE IF NOT EXISTS documents (
                        doc_id TEXT PRIMARY KEY,
                        filename TEXT NOT NULL,
                        file_path TEXT NOT NULL,
                        file_hash TEXT UNIQUE NOT NULL,
                        department TEXT NOT NULL,
                        clearance TEXT NOT NULL,
                        format TEXT NOT NULL,
                        file_size_bytes INTEGER NOT NULL,
                        page_count INTEGER NOT NULL,
                        table_count INTEGER NOT NULL,
                        character_count INTEGER NOT NULL,
                        chunk_count INTEGER NOT NULL,
                        content TEXT NOT NULL,
                        preview TEXT,
                        ingested_at INTEGER NOT NULL,
                        is_demo INTEGER DEFAULT 0
                    )
                ''')
                v_cursor.execute("PRAGMA table_info(documents)")
                v_doc_cols = [row[1] for row in v_cursor.fetchall()]
                if "is_demo" not in v_doc_cols:
                    vault_conn.execute("ALTER TABLE documents ADD COLUMN is_demo INTEGER DEFAULT 0")
                vault_conn.execute('''
                    CREATE TABLE IF NOT EXISTS company_profile (
                        id TEXT PRIMARY KEY,
                        company_name TEXT NOT NULL,
                        website TEXT,
                        industry TEXT NOT NULL,
                        stage TEXT NOT NULL,
                        team_size TEXT NOT NULL,
                        runway_months INTEGER,
                        one_liner TEXT NOT NULL,
                        core_thesis TEXT,
                        icp TEXT,
                        tech_stack TEXT,
                        enterprise_policy TEXT DEFAULT 'REJECT_CUSTOM_FORKS',
                        pricing_model TEXT DEFAULT 'USAGE_BASED',
                        tars_tone TEXT DEFAULT 'CONCISE_EXECUTIVE',
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                ''')
                for u_id, u_name, u_email, u_role, u_dept, u_clr in default_personas:
                    vault_conn.execute('''
                        INSERT OR IGNORE INTO users (id, name, email, role, department, clearance, created_at, company_id, company_name)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ''', (u_id, u_name, u_email, u_role, u_dept, u_clr, now_ts, "CMP-GENESIS-01", "AetherFlow Technologies, Inc."))
                vault_conn.execute("UPDATE users SET company_id = 'CMP-GENESIS-01', company_name = 'AetherFlow Technologies, Inc.' WHERE (company_id IS NULL OR company_id = '') AND id LIKE 'usr-%'")
                vault_conn.commit()
                vault_conn.close()
        except Exception as vault_err:
            print(f"Notice: Non-fatal vault.db initialisation note: {vault_err}")

db = LocalDB()
db.initialize()

