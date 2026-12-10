"""Extrato diário: saldos gravados, conferência com as transações e cruzamentos.

Dados fictícios. Rodar: .venv\\Scripts\\python -m pytest
"""
from datetime import date

import pytest

from financas import db, ledger

ITEM, BANK, CARD = "item-1", "conta-1", "cartao-1"
TODAY = date(2026, 11, 30)


def tx(n, day, amount, category="Shopping", account=BANK, created=None, **extra):
    # sem horário: os bancos mandam meia-noite de Brasília (03:00 UTC)
    return {"id": f"t{n}", "accountId": account, "date": f"{day}T03:00:00.000Z", "description": f"tx {n}",
            "amount": amount, "category": category, "status": "POSTED",
            "createdAt": created or f"{day}T12:00:00.000Z", **extra}


def move(n, inv, day, kind, net, gross=None, description=None):
    return {"id": f"m{n}", "date": f"{day}T00:00:00.000Z", "type": kind, "description": description,
            "amount": gross if gross is not None else net, "netAmount": net}


@pytest.fixture
def conn(tmp_path):
    c = db.connect(tmp_path / "t.db")
    db.migrate(c)
    c.execute("INSERT INTO items (id, profile, connector_name, updated_at, created_at) "
              "VALUES (?, 'pessoal', 'Banco', '2026-11-10T23:00:00.000Z', 'x')", (ITEM,))
    db.upsert_account(c, {"id": BANK, "itemId": ITEM, "type": "BANK", "name": "Conta", "balance": 1000.0})
    db.upsert_account(c, {"id": CARD, "itemId": ITEM, "type": "CREDIT", "name": "Cartão", "balance": 0.0})
    db.replace_investments(c, ITEM, [
        {"id": "cdb", "type": "FIXED_INCOME", "subtype": "CDB", "name": "CDB Exemplo", "balance": 5000.0, "status": "ACTIVE"},
        {"id": "fundo", "type": "MUTUAL_FUND", "name": "Fundo Exemplo", "balance": 3000.0, "status": "ACTIVE"},
    ])
    return c


def observe(conn, updated_at, bank_balance, cdb=None):
    """Simula uma atualização da conexão na Pluggy e o sync que grava os saldos."""
    conn.execute("UPDATE items SET updated_at = ?", (updated_at,))
    conn.execute("UPDATE accounts SET balance = ? WHERE id = ?", (bank_balance, BANK))
    if cdb is not None:
        conn.execute("UPDATE investments SET balance = ? WHERE id = 'cdb'", (cdb,))
    ledger.save_balances(conn, "pessoal")


def test_save_balances_on_the_day_of_the_pluggy_update(conn):
    assert ledger.save_balances(conn, "pessoal") == 4  # conta, cartão e dois investimentos
    rows = conn.execute("SELECT kind, ref_id, day, balance FROM balances ORDER BY kind, ref_id").fetchall()
    # 23:00 UTC = 20:00 de Brasília, no mesmo dia
    assert [tuple(r) for r in rows] == [("account", CARD, "2026-11-10", 0.0), ("account", BANK, "2026-11-10", 1000.0),
                                        ("investment", "cdb", "2026-11-10", 5000.0),
                                        ("investment", "fundo", "2026-11-10", 3000.0)]
    observe(conn, "2026-11-11T02:00:00.000Z", 900.0)  # 23:00 do dia 10 em Brasília: a última do dia vale
    assert conn.execute("SELECT balance FROM balances WHERE ref_id = ? AND day = '2026-11-10'", (BANK,)).fetchone()[0] == 900.0


def test_balances_match_and_missing_transaction_is_flagged(conn):
    db.upsert_transactions(conn, [tx(1, "2026-11-05", -200.0)])
    observe(conn, "2026-11-10T23:00:00.000Z", 1000.0)  # âncora
    db.upsert_transactions(conn, [tx(2, "2026-11-12", -100.0, created="2026-11-12T12:00:00.000Z")])
    observe(conn, "2026-11-12T23:00:00.000Z", 900.0)   # bate: 1000 − 100
    observe(conn, "2026-11-15T23:00:00.000Z", 850.0)   # faltou uma saída de 50 que a Pluggy não trouxe
    r = ledger.daily_ledger(conn, "pessoal", "2026-11", today=TODAY)
    days = {d["day"]: d for d in r["days"]}
    bank = lambda day: next(a for a in days[day]["accounts"] if a["id"] == BANK)  # noqa: E731
    assert bank("2026-11-05")["expected"] == 1000.0 and bank("2026-11-05")["estimated"]  # antes da âncora
    assert bank("2026-11-10")["reference"] and not bank("2026-11-12")["reference"]  # a âncora não confere nada
    assert bank("2026-11-12")["reported"] == 900.0 and bank("2026-11-12")["diff"] == 0.0
    assert bank("2026-11-15")["diff"] == -50.0 and bank("2026-11-15")["new_diff"] == -50.0
    assert [(a["kind"], a["day"], a["amount"]) for a in r["alerts"] if a["kind"] == "balance"] == [
        ("balance", "2026-11-15", -50.0)]
    account = next(a for a in r["accounts"] if a["id"] == BANK)
    assert account["opening"] == 1200.0 and account["outflow"] == 300.0 and account["closing"] == 900.0
    assert account["reported"] == 850.0 and account["observations"] == 3


def test_balance_already_includes_transaction_dated_next_business_day(conn):
    # Saldo informado no domingo já com o débito datado de segunda (criado antes da atualização)
    db.upsert_transactions(conn, [tx(1, "2026-11-16", -300.0, created="2026-11-15T20:00:00.000Z")])
    observe(conn, "2026-11-15T21:00:00.000Z", 700.0)
    observe(conn, "2026-11-16T21:00:00.000Z", 700.0)
    r = ledger.daily_ledger(conn, "pessoal", "2026-11", today=TODAY)
    sunday = next(a for d in r["days"] if d["day"] == "2026-11-15" for a in d["accounts"] if a["id"] == BANK)
    assert sunday["expected"] == 1000.0 and sunday["reported"] == 700.0
    assert sunday["diff"] == 0.0 and sunday["ahead"] == -300.0
    assert not [a for a in r["alerts"] if a["kind"] == "balance"]


def test_scheduled_debit_is_not_in_the_weekend_balance(conn):
    # Débito de terça criado no sábado: o saldo de domingo ainda não o desconta
    db.upsert_transactions(conn, [tx(1, "2026-11-17", -100.0, created="2026-11-14T20:00:00.000Z")])
    observe(conn, "2026-11-15T21:00:00.000Z", 1000.0)
    observe(conn, "2026-11-17T21:00:00.000Z", 900.0)
    r = ledger.daily_ledger(conn, "pessoal", "2026-11", today=TODAY)
    days = {d["day"]: next(a for a in d["accounts"] if a["id"] == BANK) for d in r["days"]}
    assert days["2026-11-15"]["expected"] == 1000.0 and days["2026-11-15"]["ahead"] == 0.0
    assert days["2026-11-17"]["diff"] == 0.0
    assert not [a for a in r["alerts"] if a["kind"] == "balance"]


def test_backfill_investment_balances_from_snapshots(conn):
    import json
    # Um CDB de mesmo nome já resgatado antes do snapshot e o fundo com o subtipo mudado na Pluggy
    db.replace_investments(conn, ITEM, [
        {"id": "cdb", "type": "FIXED_INCOME", "subtype": "CDB", "name": "CDB Exemplo", "balance": 5000.0, "status": "ACTIVE"},
        {"id": "cdb-velho", "type": "FIXED_INCOME", "subtype": "CDB", "name": "CDB Exemplo", "balance": 0.0,
         "status": "TOTAL_WITHDRAWAL"},
        {"id": "fundo", "type": "MUTUAL_FUND", "subtype": "NOVO", "name": "Fundo Exemplo", "balance": 3000.0, "status": "ACTIVE"},
    ])
    items = [{"kind": "investment", "key": f"{ITEM}|CDB Exemplo|FIXED_INCOME|CDB", "balance": 4990.0},
             {"kind": "investment", "key": f"{ITEM}|Fundo Exemplo|MUTUAL_FUND|ANTIGO", "balance": 2990.0},
             {"kind": "investment", "key": f"{ITEM}|Sumiu|FIXED_INCOME|CDB", "balance": 10.0},
             {"kind": "account", "key": None, "balance": 1000.0}]
    conn.execute("INSERT INTO snapshots (profile, day, investments, accounts, total, items, taken_at) "
                 "VALUES ('pessoal', '2026-11-05', 5000, 1000, 6000, ?, '2026-11-05T23:00:00+00:00')", (json.dumps(items),))
    assert db.backfill_investment_balances(conn) == 2  # só os investimentos conhecidos; conta não
    rows = conn.execute("SELECT ref_id, day, balance FROM balances ORDER BY ref_id").fetchall()
    assert [tuple(r) for r in rows] == [("cdb", "2026-11-05", 4990.0), ("fundo", "2026-11-05", 2990.0)]


def m(n, day, flow, inv="cdb", item=ITEM, name="CDB Exemplo"):
    return {"id": f"m{n}", "investment_id": inv, "item_id": item, "day": day, "flow": flow, "name": name}


def b(n, day, amount, category="Investments", item=ITEM, pair=None):
    return {"id": f"t{n}", "item_id": item, "day": day, "amount": amount, "category": category, "transfer_pair": pair}


def test_match_investments_stages():
    movements = [
        m(1, "2026-11-02", -1000.0),                                   # exato
        m(2, "2026-11-03", 300.0), m(3, "2026-11-03", 200.0),          # dois resgates, um crédito
        m(4, "2026-11-04", 980.0),                                     # bruto 1000 e imposto 20
        m(5, "2026-11-05", -2000.0),                                   # liquidado 3 dias depois, com custo
        m(6, "2026-11-06", 400.0), m(7, "2026-11-06", 600.01),         # dois resgates, dois créditos (soma do dia)
        m(8, "2026-11-09", 1500.0), m(9, "2026-11-09", -1500.0, inv="fundo", name="Fundo Exemplo"),  # reaplicação
        m(10, "2026-11-10", 777.0),                                    # sem nada na conta
    ]
    bank = [
        b(1, "2026-11-02", -1000.0), b(2, "2026-11-03", 500.0),
        b(3, "2026-11-04", 1000.0), b(4, "2026-11-04", -20.0, "Taxes on investments"),
        b(5, "2026-11-08", -2004.5), b(6, "2026-11-06", 550.0), b(7, "2026-11-06", 450.0),
        b(8, "2026-11-10", 777.0, pair="t99"),                         # transferência entre contas: não é
        b(9, "2026-11-12", 50.0),                                      # investimento na conta sem movimento
    ]
    matched, used = ledger.match_investments(movements, bank)
    assert matched["m1"]["tx"] == ["t1"] and matched["m1"]["diff"] == 0
    assert matched["m2"]["tx"] == matched["m3"]["tx"] == ["t2"]
    assert sorted(matched["m4"]["tx"]) == ["t3", "t4"] and matched["m4"]["diff"] == 0
    assert matched["m5"]["tx"] == ["t5"] and matched["m5"]["diff"] == -4.5
    assert sorted(matched["m6"]["tx"]) == sorted(matched["m7"]["tx"]) == ["t6", "t7"]
    assert matched["m8"]["kind"] == matched["m9"]["kind"] == "reinvest"
    assert "m10" not in matched and "t8" not in used and "t9" not in used


def test_ledger_alerts_for_crossings(conn):
    conn.executemany(
        "INSERT INTO investment_transactions (id, investment_id, item_id, date, type, amount, net_amount, raw, synced_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, '{}', 'x')",
        [("m1", "cdb", ITEM, "2026-11-03T00:00:00.000Z", "SELL", 1010.0, 1000.0),   # na conta: 1000 ok
         ("m2", "cdb", ITEM, "2026-11-04T00:00:00.000Z", "SELL", 500.0, 500.0),     # sem nada na conta
         ("m3", "cdb", ITEM, "2026-11-05T00:00:00.000Z", "BUY", 2000.0, 2000.0)])   # conta: 2010 (custo)
    db.upsert_transactions(conn, [
        tx(1, "2026-11-03", 1000.0, "Investments"),
        tx(2, "2026-11-06", -2010.0, "Investments"),
        tx(3, "2026-11-07", 70.0, "Investments"),                     # sem movimento no investimento
        tx(4, "2026-11-08", -90.0, "Same person transfer"),           # sem a outra ponta
        tx(5, "2026-11-09", -400.0, "Credit card payment"),           # fatura de cartão não conectado
        tx(6, "2026-11-10", -250.0, "Credit card payment", account=CARD),  # pagamento recebido sem a saída
    ])
    observe(conn, "2026-11-20T23:00:00.000Z", 1000.0)
    r = ledger.daily_ledger(conn, "pessoal", "2026-11", today=TODAY)
    kinds = sorted((a["kind"], a["day"], a["amount"]) for a in r["alerts"])
    assert kinds == [
        ("account_without_investment", "2026-11-07", 70.0),
        ("bill_without_card", "2026-11-09", -400.0),
        ("card_without_account", "2026-11-10", 250.0),
        ("investment_amount_diff", "2026-11-05", -10.0),
        ("investment_without_account", "2026-11-04", 500.0),
        ("own_transfer", "2026-11-08", -90.0),
    ]
    flows = {(f["kind"], f["from"], f["to"], f["amount"]) for d in r["days"] for f in d["flows"]}
    assert ("investment", "CDB Exemplo", "Conta", 1000.0) in flows
    assert ("investment", "Conta", "CDB Exemplo", 2010.0) in flows


def test_investment_yield_between_observations(conn):
    observe(conn, "2026-11-10T23:00:00.000Z", 1000.0, cdb=5000.0)
    observe(conn, "2026-11-20T23:00:00.000Z", 1000.0, cdb=4900.0)  # CDB caindo sem resgate: estranho
    r = ledger.daily_ledger(conn, "pessoal", "2026-11", today=TODAY)
    cdb = next(i for i in r["investments"] if i["id"] == "cdb")
    assert cdb["income"] == -100.0 and cdb["reported"] == 4900.0 and cdb["observations"] == 2
    assert [(a["kind"], a["day"], a["amount"]) for a in r["alerts"]] == [("yield", "2026-11-20", -100.0)]
    assert cdb["reported_diff"] == -100.0 and cdb["unexplained"]


def test_investment_expected_balance_from_movements(conn):
    conn.executemany(
        "INSERT INTO investment_transactions (id, investment_id, item_id, date, type, amount, net_amount, raw, synced_at) "
        "VALUES (?, 'cdb', ?, ?, ?, ?, ?, '{}', 'x')",
        [("m1", ITEM, "2026-11-05T00:00:00.000Z", "BUY", 1000.0, 1000.0),
         ("m2", ITEM, "2026-11-15T00:00:00.000Z", "SELL", 500.0, 500.0)])
    observe(conn, "2026-11-10T23:00:00.000Z", 1000.0, cdb=5000.0)
    observe(conn, "2026-11-20T23:00:00.000Z", 1000.0, cdb=4520.0)  # 5000 − 500 + 20 de rendimento
    r = ledger.daily_ledger(conn, "pessoal", "2026-11", today=TODAY)
    day = lambda d: next(i for x in r["days"] if x["day"] == d for i in x["investments"] if i["id"] == "cdb")  # noqa: E731
    assert day("2026-11-05")["expected"] == 5000.0 and day("2026-11-05")["estimated"]  # antes da 1ª gravação
    assert day("2026-11-15")["expected"] == 4500.0 and day("2026-11-15")["reported"] is None
    assert day("2026-11-20")["expected"] == 4500.0 and day("2026-11-20")["reported"] == 4520.0
    assert day("2026-11-20")["diff"] == 20.0 and not day("2026-11-20")["unexplained"]
    assert day("2026-11-10")["reference"] and day("2026-11-10")["diff"] is None and not day("2026-11-20")["reference"]
    cdb = next(i for i in r["investments"] if i["id"] == "cdb")
    assert cdb["opening"] == 4000.0 and cdb["opening_estimated"] and cdb["closing"] == 4520.0
    assert cdb["income"] == 20.0 and not [a for a in r["alerts"] if a["kind"] == "yield"]


def test_ledger_future_month_is_rejected(conn):
    with pytest.raises(ValueError):
        ledger.daily_ledger(conn, "pessoal", "2026-12", today=TODAY)
