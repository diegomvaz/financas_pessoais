"""Banco de dados local (SQLite) do app de finanças."""
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).parent / "data" / "financas.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id              TEXT PRIMARY KEY,       -- ID da conexão na Pluggy
    connector_name  TEXT,                   -- nome do banco
    status          TEXT,                   -- UPDATED, LOGIN_ERROR, OUTDATED...
    updated_at      TEXT,                   -- última atualização na Pluggy
    synced_at       TEXT NOT NULL           -- último sync local
);

CREATE TABLE IF NOT EXISTS accounts (
    id              TEXT PRIMARY KEY,
    item_id         TEXT NOT NULL REFERENCES items(id),
    type            TEXT,                   -- BANK, CREDIT
    subtype         TEXT,                   -- CHECKING_ACCOUNT, CREDIT_CARD...
    name            TEXT,
    number          TEXT,
    balance         REAL,
    currency_code   TEXT,
    synced_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
    id              TEXT PRIMARY KEY,
    account_id      TEXT NOT NULL REFERENCES accounts(id),
    date            TEXT NOT NULL,          -- ISO 8601 (UTC)
    description     TEXT,
    amount          REAL NOT NULL,          -- negativo = saída
    currency_code   TEXT,
    category        TEXT,                   -- categoria da Pluggy (em inglês)
    category_id     TEXT,
    type            TEXT,                   -- DEBIT / CREDIT
    status          TEXT,                   -- POSTED / PENDING
    raw             TEXT NOT NULL,          -- JSON completo da Pluggy
    synced_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path: Path = DB_PATH) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")  # leitura e escrita simultâneas (api + sync)
    conn.executescript(SCHEMA)
    return conn


def upsert_item(conn: sqlite3.Connection, item: dict) -> None:
    conn.execute(
        """INSERT INTO items (id, connector_name, status, updated_at, synced_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             connector_name=excluded.connector_name, status=excluded.status,
             updated_at=excluded.updated_at, synced_at=excluded.synced_at""",
        (item["id"], (item.get("connector") or {}).get("name"), item.get("status"),
         item.get("updatedAt"), now()),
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
    row = conn.execute(
        "SELECT MAX(date) FROM transactions WHERE account_id = ?", (account_id,)
    ).fetchone()
    return row[0]
