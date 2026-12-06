"""Banco de dados local (SQLite)."""
import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "financas.db"


def db_path() -> Path:
    return Path(os.getenv("DB_PATH") or DEFAULT_DB_PATH)

SCHEMA_VERSION = 1

SCHEMA = [
    """CREATE TABLE IF NOT EXISTS users (
        id                    INTEGER PRIMARY KEY,
        email                 TEXT NOT NULL UNIQUE,
        password_hash         TEXT,                  -- NULL no usuário demo
        is_demo               INTEGER NOT NULL DEFAULT 0,
        pluggy_client_id      TEXT,                  -- criptografado
        pluggy_client_secret  TEXT,                  -- criptografado
        created_at            TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS items (
        id              TEXT PRIMARY KEY,           -- ID da conexão na Pluggy
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        connector_name  TEXT,                       -- nome do banco
        status          TEXT,                       -- UPDATED, LOGIN_ERROR, OUTDATED...
        updated_at      TEXT,                       -- última atualização na Pluggy
        synced_at       TEXT,                       -- último sync local
        sync_error      TEXT,                       -- erro do último sync, se houver
        created_at      TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS accounts (
        id              TEXT PRIMARY KEY,
        item_id         TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        type            TEXT,                       -- BANK, CREDIT
        subtype         TEXT,                       -- CHECKING_ACCOUNT, CREDIT_CARD...
        name            TEXT,
        number          TEXT,
        balance         REAL,
        currency_code   TEXT,
        synced_at       TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS transactions (
        id              TEXT PRIMARY KEY,
        account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date            TEXT NOT NULL,              -- ISO 8601 (UTC)
        description     TEXT,
        amount          REAL NOT NULL,              -- positivo = entrada, negativo = saída
        currency_code   TEXT,
        category        TEXT,                       -- categoria da Pluggy (em inglês)
        category_id     TEXT,
        type            TEXT,                       -- DEBIT / CREDIT (no cartão nem sempre indica a direção)
        status          TEXT,                       -- POSTED / PENDING
        raw             TEXT NOT NULL,              -- JSON completo da Pluggy
        synced_at       TEXT NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_items_user ON items(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_accounts_item ON accounts(item_id)",
    "CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date)",
]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path: Path | None = None) -> sqlite3.Connection:
    path = Path(path or db_path())
    path.parent.mkdir(parents=True, exist_ok=True)
    # isolation_level=None: transações explícitas via transaction()
    conn = sqlite3.connect(path, timeout=30, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")  # leitura e escrita simultâneas (api + sync)
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection, immediate: bool = False):
    conn.execute("BEGIN IMMEDIATE" if immediate else "BEGIN")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def migrate(conn: sqlite3.Connection) -> None:
    """Cria/atualiza o schema. Seguro com vários processos subindo juntos."""
    with transaction(conn, immediate=True):
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version >= SCHEMA_VERSION:
            return
        if version == 0:
            # Schema antigo (usuário único, sem tabela users): os dados são só um
            # cache da Pluggy, então recria e o sync baixa tudo de novo.
            for table in ("transactions", "accounts", "items"):
                conn.execute(f"DROP TABLE IF EXISTS {table}")
        for stmt in SCHEMA:
            conn.execute(stmt)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


# --- gravação de dados da Pluggy -------------------------------------------------

def upsert_item(conn: sqlite3.Connection, user_id: int, item: dict) -> None:
    conn.execute(
        """INSERT INTO items (id, user_id, connector_name, status, updated_at, synced_at, sync_error, created_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
           ON CONFLICT(id) DO UPDATE SET
             connector_name=excluded.connector_name, status=excluded.status,
             updated_at=excluded.updated_at, synced_at=excluded.synced_at, sync_error=NULL
           WHERE items.user_id = excluded.user_id""",
        (item["id"], user_id, (item.get("connector") or {}).get("name"), item.get("status"),
         item.get("updatedAt"), now(), now()),
    )


def upsert_account(conn: sqlite3.Connection, acc: dict) -> None:
    conn.execute(
        """INSERT INTO accounts (id, item_id, type, subtype, name, number, balance, currency_code, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             type=excluded.type, subtype=excluded.subtype, name=excluded.name,
             number=excluded.number, balance=excluded.balance,
             currency_code=excluded.currency_code, synced_at=excluded.synced_at""",
        (acc["id"], acc["itemId"], acc.get("type"), acc.get("subtype"), acc.get("name"),
         acc.get("number"), acc.get("balance"), acc.get("currencyCode"), now()),
    )


def upsert_transactions(conn: sqlite3.Connection, txs: list[dict]) -> int:
    ts = now()
    conn.executemany(
        """INSERT INTO transactions (id, account_id, date, description, amount, currency_code,
                                     category, category_id, type, status, raw, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             date=excluded.date, description=excluded.description, amount=excluded.amount,
             currency_code=excluded.currency_code, category=excluded.category,
             category_id=excluded.category_id, type=excluded.type, status=excluded.status,
             raw=excluded.raw, synced_at=excluded.synced_at""",
        [
            (t["id"], t["accountId"], t["date"], t.get("description"), t["amount"],
             t.get("currencyCode"), t.get("category"), t.get("categoryId"), t.get("type"),
             t.get("status"), json.dumps(t, ensure_ascii=False), ts)
            for t in txs
        ],
    )
    return len(txs)


def last_transaction_date(conn: sqlite3.Connection, account_id: str) -> str | None:
    return conn.execute(
        "SELECT MAX(date) FROM transactions WHERE account_id = ?", (account_id,)
    ).fetchone()[0]
