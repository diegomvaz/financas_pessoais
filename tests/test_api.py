"""Testes da API (a Pluggy é simulada; nada sai para a internet).

Rodar: .venv\\Scripts\\python -m pytest
"""
import os
import tempfile
from pathlib import Path

import pytest
import requests

DEMO_ITEM = "00000000-0000-0000-0000-00000000dead"
PERSONAL_ITEM = "aaaaaaaa-0000-0000-0000-000000000001"
OTHER_ITEM = "bbbbbbbb-0000-0000-0000-000000000002"

_tmp = tempfile.mkdtemp()
os.environ.update(
    DB_PATH=str(Path(_tmp) / "test.db"),
    DEMO_CLIENT_ID="demo-id",
    DEMO_CLIENT_SECRET="demo-secret",
    DEMO_ITEM_IDS=DEMO_ITEM,
    PLUGGY_CLIENT_ID="me-id",
    PLUGGY_CLIENT_SECRET="me-secret",
    PLUGGY_ITEM_IDS=PERSONAL_ITEM,
)

from financas import api, db, sync  # noqa: E402


def http_error(status: int) -> requests.HTTPError:
    resp = requests.Response()
    resp.status_code = status
    resp._content = b'{"message":"erro simulado"}'
    return requests.HTTPError(response=resp)


class FakePluggy:
    """Imita a Pluggy: cada item tem uma conta corrente e um cartão, com transações em 2026-11.

    O cartão da demo segue a convenção do sandbox (compra negativa, type=CREDIT);
    os outros, a dos dados reais (compra positiva, type=DEBIT)."""

    known_items = {DEMO_ITEM: "Pluggy Bank", PERSONAL_ITEM: "Meu Banco", OTHER_ITEM: "Outro Banco"}

    def __init__(self, client_id, client_secret):
        self.client_id = client_id

    def create_connect_token(self):
        return "connect-token"

    def get_item(self, item_id):
        if item_id not in self.known_items:
            raise http_error(404)
        return {"id": item_id, "status": "UPDATED", "connector": {"name": self.known_items[item_id]}}

    def update_item(self, item_id):
        if item_id not in self.known_items:
            raise http_error(404)
        return {"id": item_id, "status": "UPDATING", "connector": {"name": self.known_items[item_id]}}

    def get_accounts(self, item_id):
        return [
            {"id": f"acc-{item_id}", "itemId": item_id, "type": "BANK", "name": "Conta", "balance": 1000.0},
            {"id": f"card-{item_id}", "itemId": item_id, "type": "CREDIT", "name": "Cartão", "balance": 180.0},
        ]

    def get_investments(self, item_id):
        return [{"id": f"inv-{item_id}-1", "type": "FIXED_INCOME", "subtype": "CDB", "name": "CDB",
                 "balance": 2500.0, "status": "ACTIVE"},
                {"id": f"inv-{item_id}-2", "type": "FIXED_INCOME", "subtype": "CDB", "name": "CDB resgatado",
                 "balance": 0, "status": "TOTAL_WITHDRAWAL"}] + (
               # só na demo: CDB de centavos, fora da lista da composição
               [{"id": f"inv-{item_id}-3", "type": "FIXED_INCOME", "subtype": "CDB", "name": "CDB de centavos",
                 "balance": 0.08, "status": "ACTIVE"}] if item_id == DEMO_ITEM else [])

    calls_investment_transactions: list = []

    def get_investment_transactions(self, investment_id):
        FakePluggy.calls_investment_transactions.append(investment_id)
        def mv(n, type_, net, description=None, date="2026-11-12T00:00:00.000Z"):
            return {"id": f"{investment_id}-m{n}", "date": date, "type": type_, "description": description,
                    "quantity": 10, "value": 100.0, "amount": net + 5, "netAmount": net}
        if investment_id.endswith("-1"):
            return [mv(1, "BUY", 1500.0), mv(2, "SELL", 40.0, "Rendimento", "2026-11-20T00:00:00.000Z"),
                    mv(3, "BUY", 0.01)]  # centavos: fica de fora
        if investment_id.endswith("-2"):
            return [mv(1, "SELL", 300.0, date="2026-10-05T00:00:00.000Z")]
        return []

    def get_transactions(self, account_id, date_from=None, date_to=None):
        def tx(n, amount, type_, category):
            return {"id": f"{account_id}-{n}", "accountId": account_id, "date": "2026-11-10T12:00:00.000Z",
                    "description": f"tx {n}", "amount": amount, "type": type_, "category": category}
        if account_id.startswith("acc-"):
            return [
                tx(1, 5000.0, "CREDIT", "Salary"),
                tx(2, -300.0, "DEBIT", "Groceries"),
                tx(3, -700.0, "DEBIT", "Credit card payment"),     # não conta: já está no cartão
                tx(4, -2000.0, "DEBIT", "Variable income"),        # compra de cripto: investimento
                tx(10, 500.0, "CREDIT", "Investments"),            # resgate: investimento
            ]
        card = [
            tx(5, 120.0, "DEBIT", "Groceries"),
            tx(6, 30.0, "DEBIT", "Video streaming"),
            tx(7, 50.0, "DEBIT", "Groceries"),
            tx(8, -700.0, "CREDIT", "Credit card payment"),
            tx(9, -20.0, "CREDIT", "Groceries"),  # estorno: abate a despesa
        ]
        if account_id == f"card-{DEMO_ITEM}":  # convenção do sandbox: sinais invertidos
            for t in card:
                t["amount"] = -t["amount"]
                t["type"] = "CREDIT"
        return card


@pytest.fixture(autouse=True)
def fake_pluggy(monkeypatch):
    monkeypatch.setattr(sync, "PluggyClient", FakePluggy)


@pytest.fixture(scope="module", autouse=True)
def synced():
    sync.PluggyClient = FakePluggy
    sync.sync_all()


@pytest.fixture
def client():
    return api.app.test_client()


def get(client, path, profile):
    return client.get(path, headers={"X-Profile": profile})


def post(client, path, profile, payload=None):
    return client.post(path, json=payload or {}, headers={"X-Profile": profile})


def delete(client, path, profile):
    return client.delete(path, json={}, headers={"X-Profile": profile})


# --- perfis ------------------------------------------------------------------------

def test_config_lists_configured_profiles(client):
    ids = [p["id"] for p in client.get("/api/config").json["profiles"]]
    assert ids == ["pessoal", "demo"]


def test_unconfigured_profile_disappears(client, monkeypatch):
    monkeypatch.delenv("PLUGGY_CLIENT_SECRET")
    assert [p["id"] for p in client.get("/api/config").json["profiles"]] == ["demo"]
    assert get(client, "/api/dashboard", "pessoal").status_code == 404


def test_profile_header_required(client):
    assert client.get("/api/dashboard").status_code == 404
    assert get(client, "/api/dashboard", "inexistente").status_code == 404


def test_writes_require_json(client):
    r = client.post("/api/sync", data={"x": "1"}, headers={"X-Profile": "pessoal"})
    assert r.status_code == 415


# --- demo ----------------------------------------------------------------------------

def test_demo_is_read_only(client):
    assert post(client, "/api/items", "demo", {"itemId": OTHER_ITEM}).status_code == 403
    assert delete(client, f"/api/items/{DEMO_ITEM}", "demo").status_code == 403
    assert post(client, "/api/sync", "demo").status_code == 403
    assert post(client, "/api/connect-token", "demo").status_code == 403
    assert post(client, "/api/bank-update", "demo").status_code == 403
    assert get(client, "/api/bank-update", "demo").status_code == 403


def test_demo_shows_its_data(client):
    data = get(client, "/api/dashboard", "demo").json
    assert data["month"] == "2026-11"
    assert data["accounts"][0]["connector_name"] == "Pluggy Bank"


# --- conta pessoal -----------------------------------------------------------------

def test_dashboard_totals(client):
    for profile in ("pessoal", "demo"):  # cartão real e cartão do sandbox dão o mesmo resultado
        s = get(client, "/api/dashboard?month=2026-11", profile).json["summary"]
        assert s["income"] == 5000.0
        assert s["expenses"] == 480.0  # conta 300 + cartão 120+30+50−20; faturas de fora
        assert [(c["category"], c["total"]) for c in s["categories"]] == [("Groceries", 450.0), ("Video streaming", 30.0)]
    txs = get(client, "/api/transactions?month=2026-11", "pessoal").json["transactions"]
    assert len(txs) == 10
    assert s["invested"] == 1500.0  # 2000 aplicados − 500 resgatados (do último perfil, iguais)
    kinds = {t["description"]: t["kind"] for t in txs}
    assert kinds["tx 3"] == "internal" and kinds["tx 4"] == kinds["tx 10"] == "investment" and kinds["tx 1"] is None
    flow = {t["description"]: t["flow"] for t in txs}
    assert flow["tx 5"] == -120.0 and flow["tx 9"] == 20.0 and flow["tx 1"] == 5000.0


def test_profiles_are_isolated(client):
    personal = [i["id"] for i in get(client, "/api/items", "pessoal").json["items"]]
    demo = [i["id"] for i in get(client, "/api/items", "demo").json["items"]]
    assert personal == [PERSONAL_ITEM] and demo == [DEMO_ITEM]
    names = {a["connector_name"] for a in get(client, "/api/dashboard", "demo").json["accounts"]}
    assert names == {"Pluggy Bank"}
    # a conta pessoal não pode pegar nem apagar a conexão da demo
    assert post(client, "/api/items", "pessoal", {"itemId": DEMO_ITEM}).status_code == 409
    assert delete(client, f"/api/items/{DEMO_ITEM}", "pessoal").status_code == 404


def test_add_and_remove_item(client):
    r = post(client, "/api/items", "pessoal", {"itemId": OTHER_ITEM})
    assert r.status_code == 201, r.json
    assert OTHER_ITEM in [i["id"] for i in get(client, "/api/items", "pessoal").json["items"]]
    assert delete(client, f"/api/items/{OTHER_ITEM}", "pessoal").status_code == 200
    assert OTHER_ITEM not in [i["id"] for i in get(client, "/api/items", "pessoal").json["items"]]


def test_invalid_items(client):
    assert post(client, "/api/items", "pessoal", {"itemId": "nao-e-uuid"}).status_code == 400
    r = post(client, "/api/items", "pessoal", {"itemId": "cccccccc-0000-0000-0000-000000000003"})
    assert r.status_code == 404


def test_connect_token_and_sync(client):
    assert post(client, "/api/connect-token", "pessoal").json == {"accessToken": "connect-token"}
    results = post(client, "/api/sync", "pessoal").json["results"]
    assert results[0]["item"] == PERSONAL_ITEM
    assert results[0]["new"] == 0  # já estavam todas salvas


def test_sync_keeps_investments_when_their_call_fails(client, monkeypatch):
    def fail(self, item_id):
        raise http_error(403)
    monkeypatch.setattr(FakePluggy, "get_investments", fail)
    assert post(client, "/api/sync", "pessoal").status_code == 200
    assert get(client, "/api/wealth?month=2026-11", "pessoal").json["netWorth"]["investments"] == 2500.0


def test_sync_saves_net_worth_snapshot_and_wealth_uses_it(client):
    conn = db.connect()
    try:
        today = sync.today_brasilia()
        snap = conn.execute("SELECT total, investments, accounts FROM snapshots WHERE profile = 'pessoal' AND day = ?",
                            (today,)).fetchone()
        assert tuple(snap) == (3500.0, 2500.0, 1000.0)
        # duas fotos em outubro: vale a última do mês
        conn.execute("INSERT INTO snapshots VALUES ('pessoal', '2026-10-01', 0, 0, 1111, '[]', 'x')")
        conn.execute("INSERT INTO snapshots VALUES ('pessoal', '2026-10-20', 0, 0, 9999, '[]', 'x')")
        try:
            series = get(client, "/api/wealth?month=2026-11", "pessoal").json["series"]
            by_month = {s["month"]: s for s in series}
            assert (by_month["2026-10"]["net_worth"], by_month["2026-10"]["net_worth_estimated"]) == (9999.0, False)
            # setembro: estimado a partir da foto de outubro (sem movimento em outubro)
            assert (by_month["2026-09"]["net_worth"], by_month["2026-09"]["net_worth_estimated"]) == (9999.0, True)
        finally:
            conn.execute("DELETE FROM snapshots WHERE day LIKE '2026-10-%'")
    finally:
        conn.close()


def test_wealth_brings_investment_movements_linked_to_composition(client):
    w = get(client, "/api/wealth?month=2026-11", "pessoal").json
    cdb = next(x for x in w["netWorth"]["items"] if x["name"] == "CDB")
    moves = w["movements"]
    # da mais nova para a mais antiga; rendimento que vem como venda vira Rendimento; valor líquido
    assert [(m["name"], m["label"], m["amount"], m["flow"]) for m in moves] == [
        ("CDB", "Rendimento", 40.0, 40.0), ("CDB", "Aplicação", 1500.0, -1500.0),
        ("CDB resgatado", "Resgate", 300.0, 300.0)]  # flow: o sinal da conta
    assert {m["key"] for m in moves if m["name"] == "CDB"} == {cdb["key"]}
    assert moves[0]["institution"] == "Conta"
    assert get(client, "/api/wealth?month=2026-11", "demo").json["movements"][0]["id"].startswith(f"inv-{DEMO_ITEM}")


def test_net_worth_hides_investments_under_one_real_but_counts_them(client):
    net = get(client, "/api/wealth?month=2026-11", "demo").json["netWorth"]
    assert net["investments"] == 2500.08
    assert [x["name"] for x in net["items"] if x["kind"] == "investment"] == ["CDB"]


def test_infrastructure_fund_listed_as_real_estate_is_reclassified(client):
    # A Pluggy manda fundo de infraestrutura (ex.: BDIF11) como REAL_ESTATE_FUND; o
    # emissor diz que é de infraestrutura
    conn = db.connect()
    inv = f"inv-{DEMO_ITEM}-1"
    old = conn.execute("SELECT subtype, raw FROM investments WHERE id = ?", (inv,)).fetchone()
    try:
        conn.execute("UPDATE investments SET subtype = 'REAL_ESTATE_FUND', raw = json_set(raw, '$.issuer', ?)"
                     " WHERE id = ?", ("Fundo Dívida Infra FIC", inv))
        wealth = get(client, "/api/wealth?month=2026-11", "demo").json
        subtypes = {x["name"]: x["subtype"] for x in wealth["netWorth"]["items"] if x["kind"] == "investment"}
        assert subtypes == {"CDB": "INFRASTRUCTURE_FUND"}
    finally:
        conn.execute("UPDATE investments SET subtype = ?, raw = ? WHERE id = ?", (old["subtype"], old["raw"], inv))
        conn.close()


def test_sync_skips_movements_of_withdrawn_investments_already_saved(client):
    FakePluggy.calls_investment_transactions.clear()
    assert post(client, "/api/sync", "pessoal").status_code == 200
    # o resgatado já tem movimentações gravadas: só o ativo é consultado
    assert FakePluggy.calls_investment_transactions == [f"inv-{PERSONAL_ITEM}-1"]


def test_bank_update_flow(client):
    started = post(client, "/api/bank-update", "pessoal").json["results"]
    assert [(r["item"], r["status"]) for r in started] == [(PERSONAL_ITEM, "UPDATING")]
    status = get(client, "/api/bank-update", "pessoal").json["results"]
    assert [(r["item"], r["status"]) for r in status] == [(PERSONAL_ITEM, "UPDATED")]
    assert get(client, "/api/dashboard", "pessoal").json["syncedAt"]


def test_bank_update_meu_pluggy(client, monkeypatch):
    def not_allowed(self, item_id):
        err = http_error(400)
        err.response._content = b'{"code":400,"codeDescription":"MEU_PLUGGY_ITEM_UPDATE_NOT_ALLOWED"}'
        raise err
    monkeypatch.setattr(FakePluggy, "update_item", not_allowed)
    assert post(client, "/api/bank-update", "pessoal").json["results"] == [{"item": PERSONAL_ITEM, "status": "AUTO_ONLY"}]


def test_bank_update_too_soon(client, monkeypatch):
    def too_soon(self, item_id):
        err = http_error(409)
        err.response._content = (b'{"code":409,"codeDescription":"CLIENT_IS_UPDATING_BEFORE_ALLOWED_FREQUENCY",'
                                 b'"data":{"minUpdateFrequencyAllowedInHours":1,"lastUpdatedAt":"2026-12-06T01:39:27.675Z"}}')
        raise err
    monkeypatch.setattr(FakePluggy, "update_item", too_soon)
    [r] = post(client, "/api/bank-update", "pessoal").json["results"]
    assert r == {"item": PERSONAL_ITEM, "status": "TOO_SOON", "lastUpdatedAt": "2026-12-06T01:39:27.675Z", "minHours": 1}


def test_invalid_month(client):
    assert get(client, "/api/dashboard?month=2026-13", "pessoal").status_code == 400


# --- categoria escolhida por transação ----------------------------------------------

def put(client, path, profile, payload):
    return client.put(path, json=payload, headers={"X-Profile": profile})


def test_change_transaction_category_and_restore(client):
    tx_id = f"acc-{PERSONAL_ITEM}-2"  # mercado de 300 na conta
    path = f"/api/transactions/{tx_id}/category"
    assert put(client, path, "pessoal", {"category": "Investments"}).status_code == 200
    by_id = {t["id"]: t for t in get(client, "/api/transactions?month=2026-11", "pessoal").json["transactions"]}
    assert by_id[tx_id]["category"] == "Investments" and by_id[tx_id]["pluggy_category"] == "Groceries"
    assert by_id[tx_id]["category_source"] == "manual" and by_id[tx_id]["kind"] == "investment"
    s = get(client, "/api/dashboard?month=2026-11", "pessoal").json["summary"]
    assert s["expenses"] == 180.0 and s["invested"] == 1800.0
    assert "Investments" in get(client, "/api/categories", "pessoal").json["categories"]

    assert put(client, path, "pessoal", {"category": None}).status_code == 200  # volta à automática
    by_id = {t["id"]: t for t in get(client, "/api/transactions?month=2026-11", "pessoal").json["transactions"]}
    assert by_id[tx_id]["category"] == "Groceries" and by_id[tx_id]["category_source"] == "pluggy"


def test_extraordinary_leaves_monthly_view_and_goes_to_wealth(client):
    tx_id = f"acc-{PERSONAL_ITEM}-2"  # mercado de 300 na conta, marcado como extraordinário
    path = f"/api/transactions/{tx_id}/extraordinary"
    assert put(client, path, "pessoal", {"extraordinary": True}).status_code == 200
    try:
        d = get(client, "/api/dashboard?month=2026-11", "pessoal").json
        assert d["summary"]["expenses"] == 180.0 and d["summary"]["extraordinary"] == 300.0
        assert d["series"][-1]["expenses"] == 180.0 and d["with_extraordinary"] is False
        assert d["series"][-1]["expenses_extra"] == 0
        # despesas do mês por categoria, com as mesmas regras (sem a extraordinária de 300)
        assert d["series"][-1]["categories"] == {"Groceries": 150.0, "Video streaming": 30.0}
        assert d["series"][0]["categories"] == {}
        # com o interruptor ligado, a saída extraordinária volta às despesas e às categorias
        d = get(client, "/api/dashboard?month=2026-11&extraordinary=1", "pessoal").json
        assert d["with_extraordinary"] is True
        assert d["summary"]["expenses"] == 480.0 and d["summary"]["extraordinary"] == 300.0
        assert d["series"][-1]["expenses"] == 480.0
        # a parte extraordinária, para o gráfico empilhar (sem o interruptor, zero)
        assert d["series"][-1]["expenses_extra"] == 300.0
        assert d["series"][0]["expenses_extra"] == 0
        assert d["series"][-1]["categories"] == {"Groceries": 450.0, "Video streaming": 30.0}
        assert {c["category"]: c["total"] for c in d["summary"]["categories"]}["Groceries"] == 450.0
        assert {c["category"]: c["extra"] for c in d["summary"]["categories"]} == {"Groceries": 300.0, "Video streaming": 0}
        by_id = {t["id"]: t for t in get(client, "/api/transactions?month=2026-11", "pessoal").json["transactions"]}
        assert by_id[tx_id]["kind"] == "extraordinary" and by_id[tx_id]["extraordinary"] is True
        assert by_id[tx_id]["category"] == "Groceries"  # a categoria continua
        assert get(client, f"/api/transactions/{tx_id}", "pessoal").json["extraordinary"] is True

        w = get(client, "/api/wealth?month=2026-11", "pessoal").json
        assert w["month"] == "2026-11" and len(w["series"]) == 12 and w["series"][0]["month"] == "2025-12"
        nov = w["series"][-1]
        assert {k: v for k, v in nov.items() if k != "income_avg"} == {  # média: teste próprio
                       "month": "2026-11", "income": 5000.0, "expenses": 180.0, "result": 4820.0,
                       "invested": 1500.0, "extraordinary": 300.0, "free": 3020.0, "net_worth": 3500.0,
                       "net_worth_estimated": True}
        assert w["series"][0]["result"] == 0
        # patrimônio estimado para trás: o de hoje (3500) menos o que mudou em novembro (4820 − 300)
        assert w["series"][-2]["net_worth"] == -1020.0
        # pedindo outubro, novembro (depois do período) também sai da conta
        assert get(client, "/api/wealth?month=2026-10", "pessoal").json["series"][-1]["net_worth"] == -1020.0
        # investimentos 2500 + conta 1000; a fatura do cartão não entra; o CDB zerado fica de fora
        net = w["netWorth"]
        assert (net["investments"], net["accounts"], net["total"]) == (2500.0, 1000.0, 3500.0)
        assert [(x["kind"], x["name"], x["balance"]) for x in net["items"]] == [
            ("investment", "CDB", 2500.0), ("account", "Contas correntes", 1000.0)]
        assert net["items"][0]["type"] == "Renda fixa" and net["items"][0]["institution"] == "Conta"
        assert [(t["id"], t["category"]) for t in w["extraordinary"]] == [(tx_id, "Groceries")]
    finally:
        put(client, path, "pessoal", {"extraordinary": False})
    assert get(client, "/api/dashboard?month=2026-11", "pessoal").json["summary"]["expenses"] == 480.0


def test_extraordinary_checks_input_profile_and_demo(client):
    tx_id = f"acc-{PERSONAL_ITEM}-2"
    path = f"/api/transactions/{tx_id}/extraordinary"
    assert put(client, path, "pessoal", {"extraordinary": "sim"}).status_code == 400
    assert put(client, "/api/transactions/nao-existe/extraordinary", "pessoal", {"extraordinary": True}).status_code == 404
    # transação da demo pelo perfil pessoal: não é dele
    assert put(client, f"/api/transactions/acc-{DEMO_ITEM}-2/extraordinary", "pessoal",
               {"extraordinary": True}).status_code == 404
    assert put(client, path, "demo", {"extraordinary": True}).status_code == 403  # demo é só leitura


def test_wealth_checks_profile(client):
    assert get(client, "/api/wealth?month=2026-11", "outro").status_code == 404
    w = get(client, "/api/wealth?month=2026-11", "demo").json
    assert w["extraordinary"] == [] and w["series"][-1]["free"] == 5000.0 - 480.0 - 1500.0


def test_dashboard_balance_at_month_end(client):
    from datetime import date
    from financas import reports
    current = date.today().strftime("%Y-%m")
    # mês atual: o saldo de agora (conta corrente de 1000)
    assert get(client, f"/api/dashboard?month={current}", "pessoal").json["balance"] == {
        "value": 1000.0, "date": None, "estimated": False}
    conn = db.connect()
    try:
        # outubro, sem foto: agora menos o que mexeu na conta depois (+2500 em novembro)
        assert reports.bank_balance(conn, "pessoal", "2026-10", today=date(2026, 12, 8)) == {
            "value": -1500.0, "date": "2026-10-31", "estimated": True}
        # com a foto do último dia do mês, vale a foto
        conn.execute("INSERT INTO snapshots VALUES ('pessoal', '2026-10-31', 0, 777, 777, '[]', 'x')")
        try:
            assert reports.bank_balance(conn, "pessoal", "2026-10", today=date(2026, 12, 8)) == {
                "value": 777.0, "date": "2026-10-31", "estimated": False}
        finally:
            conn.execute("DELETE FROM snapshots WHERE day = '2026-10-31'")
        # novembro (o mês das transações): nada depois dele
        assert reports.bank_balance(conn, "pessoal", "2026-11", today=date(2026, 12, 8))["value"] == 1000.0
    finally:
        conn.close()


def test_wealth_by_year(client):
    from datetime import date
    current = date.today().strftime("%Y-%m")
    year = current[:4]
    w = get(client, f"/api/wealth?year={year}", "demo").json
    # ano atual: de janeiro até o mês atual
    assert w["year"] == year and w["month"] == current
    assert [s["month"] for s in w["series"]] == [f"{year}-{m:02d}" for m in range(1, int(current[5:]) + 1)]
    past = str(int(year) - 1)
    w = get(client, f"/api/wealth?year={past}", "demo").json
    assert [s["month"] for s in w["series"]] == [f"{past}-{m:02d}" for m in range(1, 13)]
    assert get(client, f"/api/wealth?year={int(year) + 1}", "demo").status_code == 400
    assert get(client, "/api/wealth?year=26", "demo").status_code == 400


def test_period_accumulates_months(client):
    p = get(client, "/api/period?from=2026-01&to=2026-11", "demo").json
    nov = get(client, "/api/dashboard?month=2026-11", "demo").json["summary"]
    txs = get(client, "/api/transactions?month=2026-11", "demo").json["transactions"]
    assert (p["from"], p["to"]) == ("2026-01", "2026-11")
    # só novembro tem transações: o acumulado é o de novembro
    assert p["summary"]["income"] == nov["income"] == 5000.0
    assert p["summary"]["expenses"] == nov["expenses"] == 480.0
    assert p["summary"]["categories"] == nov["categories"]
    assert [s["month"] for s in p["series"]][0] == "2026-01" and len(p["series"]) == 11
    assert len(p["transactions"]) == len(txs)
    # a média começa no primeiro mês com dados, não em janeiro
    assert p["average_months"] == 1


def test_period_can_count_extraordinary(client):
    tx_id = f"acc-{PERSONAL_ITEM}-2"  # mercado de 300 na conta
    path = f"/api/transactions/{tx_id}/extraordinary"
    base = "/api/period?from=2026-11&to=2026-11"
    before = get(client, base, "pessoal").json["summary"]
    assert put(client, path, "pessoal", {"extraordinary": True}).status_code == 200
    try:
        out = get(client, base, "pessoal").json
        assert out["with_extraordinary"] is False
        assert out["summary"]["expenses"] == before["expenses"] - 300.0
        with_extra = get(client, base + "&extraordinary=1", "pessoal").json
        assert with_extra["with_extraordinary"] is True
        # conta de novo como despesa, na categoria dela, e o saldo continua à parte
        assert with_extra["summary"]["expenses"] == before["expenses"]
        no_extra = lambda cs: [{k: v for k, v in c.items() if k != "extra"} for c in cs]  # noqa: E731
        assert no_extra(with_extra["summary"]["categories"]) == no_extra(before["categories"])
        assert sum(c["extra"] for c in with_extra["summary"]["categories"]) == 300.0
        assert with_extra["summary"]["extraordinary"] == 300.0
        assert with_extra["series"][-1]["expenses"] == before["expenses"]
    finally:
        put(client, path, "pessoal", {"extraordinary": False})


def test_period_average_months_and_validation(client):
    from datetime import date
    from financas import reports
    assert reports.months_between("2025-11", "2026-02") == 4
    assert reports.months_between("2026-03", "2026-02") == 0
    conn = db.connect()
    try:
        # o fim no futuro conta só até o mês atual
        p = reports.period(conn, "demo", "2026-11", "2027-03", today=date(2027, 1, 15))
        assert p["average_months"] == 3  # nov, dez e jan
    finally:
        conn.close()
    assert get(client, "/api/period?from=2026-11&to=2026-01", "demo").status_code == 400
    assert get(client, "/api/period?from=2026-13", "demo").status_code == 400
    assert get(client, "/api/period", "outro").status_code == 404


def test_wealth_income_average_is_the_period_total_split_by_month(client):
    w = get(client, "/api/wealth?month=2026-11", "pessoal").json["series"]
    with_data = [s for s in w if s["month"] >= min(s["month"] for s in w if s["income"] or s["expenses"])]
    assert len(with_data) < len(w)  # o teste cobre meses sem histórico no começo
    # antes do primeiro mês com dados, zero; depois, a mesma média (os centavos no último)
    assert all(s["income_avg"] == 0 for s in w if s not in with_data)
    assert len({s["income_avg"] for s in with_data[:-1]}) <= 1
    # a soma das médias é o total das receitas: o economizado pela média bate com o do mês
    assert round(sum(s["income_avg"] for s in w), 2) == round(sum(s["income"] for s in w), 2)


def test_categories_only_with_transactions(client):
    tx_id = f"acc-{PERSONAL_ITEM}-2"
    path = f"/api/transactions/{tx_id}/category"
    cats = lambda: get(client, "/api/categories", "pessoal").json["categories"]  # noqa: E731
    assert "Groceries" in cats() and "Viagem" not in cats()
    put(client, path, "pessoal", {"category": "Viagem"})
    try:
        assert "Viagem" in cats()
    finally:
        put(client, path, "pessoal", {"category": None})
    assert "Viagem" not in cats()  # sem transação, sai da lista


def test_categories_by_direction(client):
    c = get(client, "/api/categories", "pessoal").json
    assert "Salary" in c["income"] and "Salary" not in c["expense"]
    assert "Video streaming" in c["expense"] and "Video streaming" not in c["income"]
    # Mercado tem compras e um estorno no cartão: aparece nos dois sentidos
    assert "Groceries" in c["income"] and "Groceries" in c["expense"]


def test_change_category_checks_profile_and_demo(client):
    other = f"acc-{DEMO_ITEM}-2"
    assert put(client, f"/api/transactions/{other}/category", "pessoal", {"category": "X"}).status_code == 404
    assert put(client, f"/api/transactions/{other}/category", "demo", {"category": "X"}).status_code == 403
    assert put(client, f"/api/transactions/acc-{PERSONAL_ITEM}-2/category", "pessoal", {"category": 5}).status_code == 400


# --- detalhes da transação ---------------------------------------------------------

def test_transaction_detail(client):
    tx_id = f"card-{PERSONAL_ITEM}-5"  # mercado de 120 no cartão
    t = get(client, f"/api/transactions/{tx_id}", "pessoal").json
    assert t["description"] == "tx 5" and t["flow"] == -120.0 and t["account_type"] == "CREDIT"
    assert t["raw"]["id"] == tx_id and t["connector_name"] == "Meu Banco"
    assert t["category_source"] == "pluggy" and t["rule"] is None

    # categoria escolhida por você: o detalhe diz qual regra a deu
    put(client, f"/api/transactions/{tx_id}/category", "pessoal", {"category": "Leisure"})
    t = get(client, f"/api/transactions/{tx_id}", "pessoal").json
    assert t["rule"]["kind"] == "transaction" and t["rule"]["category"] == "Leisure"
    put(client, f"/api/transactions/{tx_id}/category", "pessoal", {"category": None})


def test_transaction_detail_pair(client):
    # pagamento da fatura na conta, pareado com o pagamento recebido no cartão
    t = get(client, f"/api/transactions/acc-{PERSONAL_ITEM}-3", "pessoal").json
    assert t["pair"]["id"] == f"card-{PERSONAL_ITEM}-8" and t["pair"]["account_type"] == "CREDIT"


def test_transaction_detail_checks_profile(client):
    assert get(client, f"/api/transactions/acc-{DEMO_ITEM}-2", "pessoal").status_code == 404
    assert get(client, f"/api/transactions/acc-{DEMO_ITEM}-2", "demo").status_code == 200
    assert get(client, "/api/transactions/nao-existe", "demo").status_code == 404


def test_transaction_detail_installments(client):
    import json
    from financas import db
    card = f"card-{PERSONAL_ITEM}"
    meta = {"purchaseDate": "2026-10-05T22:10:00.123Z", "totalInstallments": 3}
    conn = db.connect()
    with conn:
        for n, amount in ((1, 100.01), (2, 100.0), (3, 100.0)):
            raw = {"id": f"parc-{n}", "accountId": card, "amount": amount,
                   "creditCardMetadata": {**meta, "installmentNumber": n}}
            conn.execute("INSERT INTO transactions (id, account_id, date, description, amount, raw, synced_at)"
                         " VALUES (?, ?, ?, ?, ?, ?, ?)",
                         (f"parc-{n}", card, f"2026-1{n - 1}-05T03:00:00.000Z", "Loja 1/3", amount, json.dumps(raw), db.now()))
    try:
        inst = get(client, "/api/transactions/parc-2", "pessoal").json["installments"]
        assert inst == {"count": 3, "known": 3, "total": 300.01, "exact": True}  # todas aqui: soma
        with conn:
            conn.execute("DELETE FROM transactions WHERE id = 'parc-1'")
        inst = get(client, "/api/transactions/parc-2", "pessoal").json["installments"]
        assert inst == {"count": 3, "known": 2, "total": 300.0, "exact": False}  # falta uma: parcela × 3
        assert get(client, f"/api/transactions/{card}-5", "pessoal").json["installments"] is None  # à vista
    finally:
        with conn:
            conn.execute("DELETE FROM transactions WHERE id LIKE 'parc-%'")
        conn.close()


# --- média de receitas em 12 meses ---------------------------------------------------

def test_income_average_window():
    from datetime import date
    from financas import db, reports
    conn = db.connect()
    try:
        # os dados começam em 2026-11, com 5000 de receita
        def avg(until, today):
            return {s["month"]: s["income_avg"] for s in reports.monthly_series(conn, "pessoal", until, today=today)}
        # sem 12 meses para trás: a janela vai para a frente, mas para no mês atual
        assert avg("2026-11", date(2026, 11, 20))["2026-11"] == 5000.0          # só nov/26
        assert avg("2026-11", date(2026, 12, 20))["2026-11"] == 2500.0          # nov e dez/26
        assert avg("2026-11", date(2028, 1, 1))["2026-11"] == round(5000 / 12, 2)  # nov/26 a out/27
        # com 12 meses para trás: os 11 anteriores e o próprio mês
        late = avg("2027-12", date(2028, 1, 1))
        assert late["2027-10"] == round(5000 / 12, 2) and late["2027-11"] == 0
        s = reports.monthly_series(conn, "pessoal", "2026-11", today=date(2026, 11, 20))[-1]
        assert s["income"] == 5000.0  # a receita do mês continua lá
    finally:
        conn.close()


# --- trava do Tailscale (deploy da conta pessoal) -------------------------------------

def test_tailscale_guard(client, monkeypatch):
    # sem a variável (dev e demo): nada muda
    assert get(client, "/api/config", "pessoal").status_code == 200
    monkeypatch.setenv("ALLOWED_TAILSCALE_USERS", "dono@example.com, Outro@Example.com")
    assert get(client, "/api/config", "pessoal").status_code == 403  # sem cabeçalho
    def as_user(login, path="/api/dashboard?month=2026-11"):
        return client.get(path, headers={"X-Profile": "pessoal", "Tailscale-User-Login": login})
    assert as_user("intruso@example.com").status_code == 403
    assert as_user("dono@example.com").status_code == 200
    assert as_user("outro@example.com").status_code == 200  # sem diferença de maiúsculas
    assert client.put("/api/transactions/x/category", json={"category": "Groceries"},
                      headers={"X-Profile": "pessoal"}).status_code == 403  # escritas também
    assert client.get("/api/health").status_code == 200  # healthcheck do Docker continua livre


# --- backup do banco ------------------------------------------------------------------

def test_backup(tmp_path):
    import sqlite3
    from datetime import date
    from financas import backup
    dest = backup.backup_to(tmp_path / "copia.db")
    copy = sqlite3.connect(dest)
    try:
        assert copy.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] > 0
        assert copy.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION
    finally:
        copy.close()
    folder = tmp_path / "backups"
    folder.mkdir()
    for d in ("2026-01-01", "2026-01-02", "2026-01-03"):
        (folder / f"financas-{d}.db").write_bytes(b"")
    backup.backup_rotating(folder, keep=2)
    assert sorted(f.name for f in folder.iterdir()) == ["financas-2026-01-03.db", f"financas-{date.today()}.db"]


# --- validação: faturas em OFX -----------------------------------------------------

def _ofx(*lines):
    body = "".join(f"<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>{d}000000[-3:BRT]<TRNAMT>{a:.2f}<FITID>{f}<MEMO>{m}</STMTTRN>"
                   for f, d, a, m in lines)  # SGML sem as tags de fechamento
    return ("OFXHEADER:100\n<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST>"
            f"<DTSTART>20261101<DTEND>20261201{body}</BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>")


def test_statement_upload_compare_and_delete(client):
    content = _ofx(("a", "20261110", -120.0, "tx 5"),          # já veio pela Pluggy
                   ("b", "20261125", -42.0, "Compra nova"))    # ainda não: provisória
    r = post(client, "/api/statements", "pessoal", {"filename": "fatura.ofx", "content": content})
    assert r.status_code == 201, r.json
    s = r.json
    assert s["account_id"] == f"card-{PERSONAL_ITEM}" and s["bill"] == "2026-12"
    assert s["counts"]["ok"] == 1 and s["counts"]["provisional"] == 1

    listed = get(client, "/api/statements", "pessoal").json
    assert [c["id"] for c in listed["cards"]] == [f"card-{PERSONAL_ITEM}"]
    assert [x["bill"] for x in listed["statements"]] == ["2026-12"]
    detail = get(client, f"/api/statements/card-{PERSONAL_ITEM}/2026-12", "pessoal").json
    assert {r["status"] for r in detail["rows"]} == {"ok", "provisional"}  # sem billForecastDate: fatura de nov

    txs = get(client, "/api/transactions?month=2026-11", "pessoal").json["transactions"]
    prov = [t for t in txs if t["provisional"]]
    assert [(t["description"], t["flow"], t["status"]) for t in prov] == [("Compra nova", -42.0, "PROVISIONAL")]
    summary = get(client, "/api/dashboard?month=2026-11", "pessoal").json["summary"]
    assert summary["expenses"] == 480.0 + 42.0  # a provisória conta

    assert delete(client, f"/api/statements/card-{PERSONAL_ITEM}/2026-12", "pessoal").status_code == 200
    assert get(client, "/api/dashboard?month=2026-11", "pessoal").json["summary"]["expenses"] == 480.0
    assert get(client, f"/api/statements/card-{PERSONAL_ITEM}/2026-12", "pessoal").status_code == 404


def test_statement_validation(client):
    ok = {"filename": "f.ofx", "content": _ofx(("a", "20261110", -1.0, "x"))}
    assert post(client, "/api/statements", "demo", ok).status_code == 403
    assert post(client, "/api/statements", "pessoal", {"content": "não é ofx"}).status_code == 400
    assert post(client, "/api/statements", "pessoal", {}).status_code == 400
    assert post(client, "/api/statements", "pessoal", {**ok, "accountId": f"card-{DEMO_ITEM}"}).status_code == 404
    assert get(client, f"/api/statements/card-{DEMO_ITEM}/2026-12", "pessoal").status_code == 404
    assert get(client, "/api/statements/x/2026-13", "pessoal").status_code == 400
    assert delete(client, f"/api/statements/card-{DEMO_ITEM}/2026-12", "demo").status_code == 403
    assert get(client, "/api/statements", "demo").json == {
        "cards": [{"id": f"card-{DEMO_ITEM}", "name": "Cartão", "connector_name": "Pluggy Bank"}], "statements": []}


# --- validação: extrato diário ------------------------------------------------------

def test_ledger(client):
    r = get(client, "/api/ledger?month=2026-11", "demo")  # leitura: vale na demo
    assert r.status_code == 200
    data = r.json
    assert data["month"] == "2026-11" and data["start"] == "2026-11-01"
    assert [a["name"] for a in data["accounts"]] == ["Conta"]
    assert data["recording_since"]  # o sync gravou os saldos
    assert any(d["day"] == "2026-11-10" for d in data["days"])
    assert get(client, "/api/ledger?month=2026-13", "pessoal").status_code == 400
    assert get(client, "/api/ledger?month=2999-01", "pessoal").status_code == 400
    assert client.get("/api/ledger").status_code == 404
