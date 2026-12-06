"""Sincroniza conexões, contas e transações da Pluggy para o banco local.

Uso:
    python -m financas.sync            # uma rodada, todos os usuários (incremental)
    python -m financas.sync --full     # rebaixa o histórico completo
    python -m financas.sync --loop     # roda para sempre, a cada SYNC_INTERVAL_SECONDS

Na primeira sincronização de cada conta, baixa o histórico completo. Nas
seguintes, rebaixa só a janela recente (a partir da última transação salva,
menos RESYNC_DAYS dias), para pegar transações novas e pendentes que mudaram.
"""
import argparse
import logging
import os
import sqlite3
import time
from datetime import date, timedelta

import requests
from dotenv import load_dotenv

from . import crypto, db
from .pluggy import PluggyClient

RESYNC_DAYS = 30
DEMO_EMAIL = "demo"

log = logging.getLogger("financas.sync")


def demo_credentials() -> tuple[str, str] | None:
    cid, secret = os.getenv("DEMO_CLIENT_ID"), os.getenv("DEMO_CLIENT_SECRET")
    return (cid, secret) if cid and secret else None


def demo_item_ids() -> list[str]:
    return [i.strip() for i in os.getenv("DEMO_ITEM_IDS", "").split(",") if i.strip()]


def ensure_demo_user(conn: sqlite3.Connection) -> int | None:
    """Cria o usuário demo e suas conexões (DEMO_ITEM_IDS), se configurados."""
    if not demo_credentials():
        return None
    with db.transaction(conn, immediate=True):
        conn.execute(
            "INSERT OR IGNORE INTO users (email, is_demo, created_at) VALUES (?, 1, ?)",
            (DEMO_EMAIL, db.now()),
        )
        demo_id = conn.execute("SELECT id FROM users WHERE email = ?", (DEMO_EMAIL,)).fetchone()[0]
        for item_id in demo_item_ids():
            conn.execute(
                "INSERT OR IGNORE INTO items (id, user_id, created_at) VALUES (?, ?, ?)",
                (item_id, demo_id, db.now()),
            )
    return demo_id


def credentials_for(user: sqlite3.Row) -> tuple[str, str] | None:
    """Credenciais Pluggy do usuário (demo: as do servidor)."""
    if user["is_demo"]:
        return demo_credentials()
    if not (user["pluggy_client_id"] and user["pluggy_client_secret"]):
        return None
    return crypto.decrypt(user["pluggy_client_id"]), crypto.decrypt(user["pluggy_client_secret"])


def client_for(user: sqlite3.Row) -> PluggyClient | None:
    creds = credentials_for(user)
    return PluggyClient(*creds) if creds else None


def sync_item(conn: sqlite3.Connection, pluggy: PluggyClient, user_id: int, item_id: str,
              full: bool = False) -> dict:
    """Baixa um item (conexão bancária) e grava contas e transações."""
    item = pluggy.get_item(item_id)
    accounts = pluggy.get_accounts(item_id)
    summary = {"item": item_id, "connector": (item.get("connector") or {}).get("name"),
               "status": item.get("status"), "accounts": []}

    # Busca na API fora da transação do banco, para não segurar o lock de escrita
    fetched = []
    for acc in accounts:
        last = None if full else db.last_transaction_date(conn, acc["id"])
        date_from = None
        if last:
            date_from = (date.fromisoformat(last[:10]) - timedelta(days=RESYNC_DAYS)).isoformat()
        fetched.append((acc, pluggy.get_transactions(acc["id"], date_from=date_from), date_from))

    with db.transaction(conn, immediate=True):
        db.upsert_item(conn, user_id, item)
        for acc, txs, date_from in fetched:
            db.upsert_account(conn, acc)
            db.upsert_transactions(conn, txs)
            summary["accounts"].append({"name": acc.get("name"), "transactions": len(txs),
                                        "since": date_from})
    return summary


def record_error(conn: sqlite3.Connection, item_id: str, message: str) -> None:
    conn.execute("UPDATE items SET sync_error = ? WHERE id = ?", (message[:500], item_id))


def sync_user(conn: sqlite3.Connection, user: sqlite3.Row, full: bool = False) -> list[dict]:
    items = [r["id"] for r in conn.execute("SELECT id FROM items WHERE user_id = ?", (user["id"],))]
    if not items:
        return []
    pluggy = client_for(user)
    if pluggy is None:
        return []
    results = []
    for item_id in items:
        try:
            results.append(sync_item(conn, pluggy, user["id"], item_id, full=full))
        except requests.HTTPError as e:
            msg = f"{e.response.status_code}: {e.response.text}"
            record_error(conn, item_id, msg)
            results.append({"item": item_id, "error": msg})
    return results


def sync_all(full: bool = False) -> None:
    conn = db.connect()
    try:
        db.migrate(conn)
        ensure_demo_user(conn)
        users = conn.execute("SELECT * FROM users ORDER BY id").fetchall()
        for user in users:
            label = "demo" if user["is_demo"] else f"usuário {user['id']}"
            try:
                for r in sync_user(conn, user, full=full):
                    if "error" in r:
                        log.warning("%s | item %s: ERRO %s", label, r["item"], r["error"])
                    else:
                        n = sum(a["transactions"] for a in r["accounts"])
                        log.info("%s | %s (%s): %d transações", label, r["connector"], r["status"], n)
            except Exception:  # um usuário com problema não interrompe os outros
                log.exception("%s | falha no sync", label)
    finally:
        conn.close()


def main() -> None:
    load_dotenv()
    logging.basicConfig(level=logging.INFO, format="[%(asctime)s] %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--full", action="store_true", help="rebaixa o histórico completo")
    parser.add_argument("--loop", action="store_true", help="repete a cada SYNC_INTERVAL_SECONDS")
    args = parser.parse_args()

    interval = int(os.getenv("SYNC_INTERVAL_SECONDS", "21600"))
    while True:
        log.info("iniciando sync")
        try:
            sync_all(full=args.full)
        except Exception:
            log.exception("sync falhou")
        if not args.loop:
            return
        time.sleep(interval)


if __name__ == "__main__":
    main()
