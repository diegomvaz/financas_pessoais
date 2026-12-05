"""Sincroniza conexões, contas e transações da Pluggy para o banco local.

Uso:
    .venv\\Scripts\\python sync.py            # incremental
    .venv\\Scripts\\python sync.py --full     # rebaixa o histórico completo

Na primeira execução de cada conta, baixa o histórico completo. Nas seguintes,
rebaixa só a janela recente (a partir da última transação salva, menos
RESYNC_DAYS dias), para pegar transações novas e pendentes que mudaram.
"""
import os
import sys
from datetime import date, timedelta

from dotenv import load_dotenv

import db
from pluggy_client import PluggyClient

RESYNC_DAYS = 30


def main() -> int:
    load_dotenv()
    item_ids = [i.strip() for i in os.getenv("PLUGGY_ITEM_IDS", "").split(",") if i.strip()]
    if not item_ids:
        print("ERRO: nenhum PLUGGY_ITEM_IDS no .env")
        return 1
    full = "--full" in sys.argv

    pluggy = PluggyClient()
    conn = db.connect()

    for item_id in item_ids:
        item = pluggy.get_item(item_id)
        name = (item.get("connector") or {}).get("name", "?")
        print(f"{name} ({item_id}) - status: {item.get('status')}")

        with conn:  # uma transação por conexão bancária
            db.upsert_item(conn, item)
            for acc in pluggy.get_accounts(item_id):
                db.upsert_account(conn, acc)

                last = None if full else db.last_transaction_date(conn, acc["id"])
                date_from = None
                if last:
                    date_from = (date.fromisoformat(last[:10]) - timedelta(days=RESYNC_DAYS)).isoformat()

                txs = pluggy.get_transactions(acc["id"], date_from=date_from)
                n = db.upsert_transactions(conn, txs)
                window = f"desde {date_from}" if date_from else "histórico completo"
                print(f"  - {acc.get('name')}: {n} transações ({window})")

    total = conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]
    print(f"\nBanco: {db.DB_PATH}  |  {total} transações no total")
    conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
