"""Teste de conexão com a API da Pluggy (Meu Pluggy).

Uso:
    .venv\\Scripts\\python test_pluggy.py

Lê CLIENT_ID e CLIENT_SECRET do arquivo .env.
Opcional: PLUGGY_ITEM_IDS (separados por vírgula) para listar contas e saldos.
"""
import os
import sys
from collections import defaultdict
from datetime import date, timedelta

import requests
from dotenv import load_dotenv

BASE_URL = "https://api.pluggy.ai"
DAYS = 90  # janela de transações consultada


def fetch_transactions(headers: dict, account_id: str, days: int = DAYS) -> list[dict]:
    """Busca todas as transações da conta nos últimos `days` dias.

    Usa GET /v2/transactions (paginação por cursor, até 500 por página).
    O campo `next` da resposta é uma query string pronta para a próxima página
    (já inclui os filtros); é nula na última página.
    """
    url = f"{BASE_URL}/v2/transactions"
    params: dict | None = {
        "accountId": account_id,
        "dateFrom": (date.today() - timedelta(days=days)).isoformat(),
        "dateTo": date.today().isoformat(),
    }
    results: list[dict] = []
    while True:
        r = requests.get(url, headers=headers, params=params, timeout=30)
        r.raise_for_status()
        data = r.json()
        results.extend(data.get("results", []))
        if not data.get("next"):
            return results
        url, params = f"{BASE_URL}/v2/transactions{data['next']}", None


def print_transactions(headers: dict, account_id: str) -> None:
    try:
        txs = fetch_transactions(headers, account_id)
    except requests.HTTPError as e:
        print(f"       Transações: FALHOU ({e.response.status_code}): {e.response.text}")
        return

    print(f"       {len(txs)} transações nos últimos {DAYS} dias")
    if not txs:
        return

    print("       Mais recentes:")
    for tx in sorted(txs, key=lambda t: t["date"], reverse=True)[:10]:
        print(
            f"         {tx['date'][:10]}  {tx['amount']:>10.2f}  "
            f"{(tx.get('category') or 'Sem categoria')[:22]:<22}  {tx.get('description', '')[:40]}"
        )

    by_category: dict[str, float] = defaultdict(float)
    for tx in txs:
        by_category[tx.get("category") or "Sem categoria"] += tx["amount"]
    print("       Total por categoria:")
    for cat, total in sorted(by_category.items(), key=lambda kv: kv[1]):
        print(f"         {cat[:30]:<30} {total:>12.2f}")


def main() -> int:
    load_dotenv()
    client_id = os.getenv("CLIENT_ID")
    client_secret = os.getenv("CLIENT_SECRET")
    if not client_id or not client_secret:
        print("ERRO: defina CLIENT_ID e CLIENT_SECRET no arquivo .env")
        return 1

    # 1) Autenticação -> API key (válida por 2h)
    print("1) Autenticando...")
    r = requests.post(
        f"{BASE_URL}/auth",
        json={"clientId": client_id, "clientSecret": client_secret},
        timeout=30,
    )
    if r.status_code != 200:
        print(f"   FALHOU ({r.status_code}): {r.text}")
        return 1
    api_key = r.json()["apiKey"]
    print("   OK - API key obtida")

    headers = {"X-API-KEY": api_key}

    # 2) Connect token (o mesmo que o endpoint Flask do exemplo gera)
    print("2) Criando connect token...")
    r = requests.post(f"{BASE_URL}/connect_token", headers=headers, json={}, timeout=30)
    if r.status_code not in (200, 201):
        print(f"   FALHOU ({r.status_code}): {r.text}")
        return 1
    print("   OK - connect token gerado (válido por 30 min)")

    # 3) Items conectados (se informados)
    item_ids = [i.strip() for i in os.getenv("PLUGGY_ITEM_IDS", "").split(",") if i.strip()]
    if not item_ids:
        print("3) Nenhum PLUGGY_ITEM_IDS no .env - pulando consulta de contas.")
        print("\nConexão com a API funcionando!")
        return 0

    print("3) Consultando items e contas...")
    for item_id in item_ids:
        r = requests.get(f"{BASE_URL}/items/{item_id}", headers=headers, timeout=30)
        if r.status_code != 200:
            print(f"   Item {item_id}: FALHOU ({r.status_code}): {r.text}")
            continue
        item = r.json()
        connector = item.get("connector", {}).get("name", "?")
        print(f"   Item {item_id} - {connector} - status: {item.get('status')}")

        r = requests.get(f"{BASE_URL}/accounts", headers=headers, params={"itemId": item_id}, timeout=30)
        if r.status_code != 200:
            print(f"     Contas: FALHOU ({r.status_code}): {r.text}")
            continue
        for acc in r.json().get("results", []):
            print(
                f"     - [{acc.get('type')}] {acc.get('name')}: "
                f"{acc.get('balance')} {acc.get('currencyCode', '')}"
            )
            print_transactions(headers, acc["id"])

    print("\nConexão com a API funcionando!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
