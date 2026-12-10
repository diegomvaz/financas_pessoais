"""Sincroniza conexões, contas e transações da Pluggy para o banco local.

Uso:
    python -m financas.sync            # uma rodada, todos os perfis (incremental)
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
from datetime import date, datetime, timedelta, timezone

import requests
from dotenv import load_dotenv

from . import db, ledger, reports, rules, statements, transfers
from .pluggy import PluggyClient
from .profiles import Profile, enabled_profiles

RESYNC_DAYS = 30

log = logging.getLogger("financas.sync")


def ensure_env_items(conn: sqlite3.Connection) -> None:
    """Registra as conexões listadas no ambiente (*_ITEM_IDS) de cada perfil ativo.

    Um item que já pertence a outro perfil é ignorado (cada item tem um só dono).
    """
    with db.transaction(conn, immediate=True):
        for profile in enabled_profiles():
            for item_id in profile.env_item_ids():
                conn.execute(
                    "INSERT OR IGNORE INTO items (id, profile, created_at) VALUES (?, ?, ?)",
                    (item_id, profile.id, db.now()),
                )


def client_for(profile: Profile) -> PluggyClient:
    creds = profile.credentials()
    if creds is None:
        raise RuntimeError(f"perfil {profile.id} sem credenciais")
    return PluggyClient(*creds)


def sync_item(conn: sqlite3.Connection, pluggy: PluggyClient, profile: Profile, item_id: str,
              full: bool = False) -> dict:
    """Baixa um item (conexão bancária) e grava contas, transações e investimentos."""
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
    # Investimentos: uma falha aqui (ex.: conector sem investimentos) não impede o resto
    try:
        investments = pluggy.get_investments(item_id)
    except requests.RequestException as e:
        log.warning("investimentos do item %s: %s", item_id, e)
        investments = None
    movements = fetch_investment_movements(conn, pluggy, investments or [])

    count_sql = "SELECT COUNT(*) FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.item_id = ?"
    with db.transaction(conn, immediate=True):
        before = conn.execute(count_sql, (item_id,)).fetchone()[0]
        db.upsert_item(conn, profile.id, item)
        for acc, txs, date_from in fetched:
            db.upsert_account(conn, acc)
            db.upsert_transactions(conn, txs)
            summary["accounts"].append({"name": acc.get("name"), "transactions": len(txs),
                                        "since": date_from})
        if investments is not None:
            db.replace_investments(conn, item_id, investments)
        for investment_id, txs in movements.items():
            db.replace_investment_transactions(conn, item_id, investment_id, txs)
        db.fix_installment_dates(conn)  # parcelas no mês delas (ver db.transaction_date)
        # Provisórias das faturas importadas: as que a Pluggy trouxe agora saem
        statements.reconcile(conn, profile.id)
        summary["new"] = conn.execute(count_sql, (item_id,)).fetchone()[0] - before
    # Contas novas podem completar pares de transferência com as já existentes
    transfers.match_transfers(conn, profile.id)
    rules.apply_rules(conn, profile.id)  # transações novas recebem as suas categorias
    save_snapshot(conn, profile.id)
    return summary


def fetch_investment_movements(conn: sqlite3.Connection, pluggy: PluggyClient,
                               investments: list[dict]) -> dict[str, list[dict]]:
    """Movimentações de cada investimento. Os já resgatados que já têm movimentações
    gravadas não mudam mais e não são consultados de novo. Uma falha deixa as gravadas."""
    known = {r[0] for r in conn.execute("SELECT DISTINCT investment_id FROM investment_transactions")}
    result = {}
    for inv in investments:
        if inv.get("status") == "TOTAL_WITHDRAWAL" and inv["id"] in known:
            continue
        try:
            result[inv["id"]] = pluggy.get_investment_transactions(inv["id"])
        except requests.RequestException as e:
            log.warning("movimentações do investimento %s: %s", inv["id"], e)
    return result


def today_brasilia() -> str:
    """Hoje em Brasília (UTC-3, sem horário de verão desde 2019)."""
    return (datetime.now(timezone.utc) - timedelta(hours=3)).date().isoformat()


def save_snapshot(conn: sqlite3.Connection, profile_id: str) -> None:
    """Foto do patrimônio de hoje, com o que acabou de chegar (a última do dia vale), e o
    saldo de cada conta e investimento, para o extrato diário (ledger.py)."""
    with db.transaction(conn, immediate=True):
        db.save_snapshot(conn, profile_id, today_brasilia(), reports.net_worth(conn, profile_id))
        ledger.save_balances(conn, profile_id)


def profile_item_ids(conn: sqlite3.Connection, profile: Profile) -> list[str]:
    return [r["id"] for r in conn.execute("SELECT id FROM items WHERE profile = ?", (profile.id,))]


def item_status(item: dict) -> dict:
    return {"item": item.get("id"), "connector": (item.get("connector") or {}).get("name"),
            "status": item.get("status"), "executionStatus": item.get("executionStatus")}


def request_bank_update(conn: sqlite3.Connection, profile: Profile) -> list[dict]:
    """Pede à Pluggy que consulte o banco agora, para cada conexão do perfil.

    Não espera terminar: acompanhe com bank_update_status e, quando nenhuma
    estiver UPDATING, rode sync_profile para baixar as transações novas.
    """
    pluggy = client_for(profile)
    results = []
    for item_id in profile_item_ids(conn, profile):
        try:
            results.append(item_status(pluggy.update_item(item_id)))
        except requests.HTTPError as e:
            results.append(_update_error(item_id, e.response))
    return results


def _update_error(item_id: str, resp: requests.Response) -> dict:
    # A Pluggy só aceita uma atualização manual por conexão a cada N horas
    try:
        body = resp.json()
    except ValueError:
        body = {}
    # Conexões do Meu Pluggy só são atualizadas pelo próprio Meu Pluggy (a cada 24h)
    if body.get("codeDescription") == "MEU_PLUGGY_ITEM_UPDATE_NOT_ALLOWED":
        return {"item": item_id, "status": "AUTO_ONLY"}
    if body.get("codeDescription") == "CLIENT_IS_UPDATING_BEFORE_ALLOWED_FREQUENCY":
        data = body.get("data") or {}
        return {"item": item_id, "status": "TOO_SOON", "lastUpdatedAt": data.get("lastUpdatedAt"),
                "minHours": data.get("minUpdateFrequencyAllowedInHours", 1)}
    return {"item": item_id, "error": f"{resp.status_code}: {resp.text[:300]}"}


def bank_update_status(conn: sqlite3.Connection, profile: Profile) -> list[dict]:
    """Situação atual de cada conexão na Pluggy (só leitura, não grava nada)."""
    pluggy = client_for(profile)
    return [item_status(pluggy.get_item(i)) for i in profile_item_ids(conn, profile)]


def record_error(conn: sqlite3.Connection, item_id: str, message: str) -> None:
    conn.execute("UPDATE items SET sync_error = ? WHERE id = ?", (message[:500], item_id))


def sync_profile(conn: sqlite3.Connection, profile: Profile, full: bool = False) -> list[dict]:
    items = profile_item_ids(conn, profile)
    if not items:
        return []
    pluggy = client_for(profile)
    results = []
    for item_id in items:
        try:
            results.append(sync_item(conn, pluggy, profile, item_id, full=full))
        except requests.HTTPError as e:
            msg = f"{e.response.status_code}: {e.response.text}"
            record_error(conn, item_id, msg)
            results.append({"item": item_id, "error": msg})
    return results


def sync_all(full: bool = False) -> None:
    conn = db.connect()
    try:
        db.migrate(conn)
        ensure_env_items(conn)
        for profile in enabled_profiles():
            try:
                for r in sync_profile(conn, profile, full=full):
                    if "error" in r:
                        log.warning("%s | item %s: ERRO %s", profile.id, r["item"], r["error"])
                    else:
                        n = sum(a["transactions"] for a in r["accounts"])
                        log.info("%s | %s (%s): %d transações", profile.id, r["connector"], r["status"], n)
            except Exception:  # um perfil com problema não interrompe o outro
                log.exception("%s | falha no sync", profile.id)
    finally:
        conn.close()


def main() -> None:
    load_dotenv()
    logging.basicConfig(level=logging.INFO, format="[%(asctime)s] %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--full", action="store_true", help="rebaixa o histórico completo")
    parser.add_argument("--loop", action="store_true", help="repete a cada SYNC_INTERVAL_SECONDS")
    args = parser.parse_args()

    if not enabled_profiles():
        log.warning("nenhum perfil configurado (defina PLUGGY_* e/ou DEMO_*)")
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
