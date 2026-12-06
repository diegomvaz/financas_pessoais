"""Testes da API (a Pluggy é simulada; nada sai para a internet).

Rodar: .venv\\Scripts\\python -m pytest
"""
import os
import tempfile
from pathlib import Path

import pytest
import requests
from cryptography.fernet import Fernet

_tmp = tempfile.mkdtemp()
os.environ.update(
    SECRET_KEY="test-secret",
    ENCRYPTION_KEY=Fernet.generate_key().decode(),
    DB_PATH=str(Path(_tmp) / "test.db"),
    DEMO_CLIENT_ID="demo-id",
    DEMO_CLIENT_SECRET="demo-secret",
    DEMO_ITEM_IDS="00000000-0000-0000-0000-00000000dead",
    SESSION_COOKIE_SECURE="false",
    ALLOW_SIGNUP="true",
)

from financas import api, crypto, db, sync  # noqa: E402

ITEM_A = "aaaaaaaa-0000-0000-0000-000000000001"
ITEM_B = "bbbbbbbb-0000-0000-0000-000000000002"


def http_error(status: int) -> requests.HTTPError:
    resp = requests.Response()
    resp.status_code = status
    resp._content = b'{"message":"erro simulado"}'
    return requests.HTTPError(response=resp)


class FakePluggy:
    """Imita a Pluggy: cada item tem uma conta com 3 transações em 2026-11."""

    known_items = {ITEM_A: "Banco A", ITEM_B: "Banco B", "00000000-0000-0000-0000-00000000dead": "Pluggy Bank"}

    def __init__(self, client_id, client_secret):
        if client_secret == "bad":
            raise http_error(401)

    def create_connect_token(self):
        return "connect-token"

    def get_item(self, item_id):
        if item_id not in self.known_items:
            raise http_error(404)
        return {"id": item_id, "status": "UPDATED", "connector": {"name": self.known_items[item_id]}}

    def get_accounts(self, item_id):
        return [{"id": f"acc-{item_id}", "itemId": item_id, "type": "BANK", "name": "Conta", "balance": 1000.0}]

    def get_transactions(self, account_id, date_from=None, date_to=None):
        def tx(n, amount, type_, category):
            return {"id": f"{account_id}-{n}", "accountId": account_id, "date": "2026-11-10T12:00:00.000Z",
                    "description": f"tx {n}", "amount": amount, "type": type_, "category": category}
        return [
            tx(1, 5000.0, "CREDIT", "Salary"),
            tx(2, -300.0, "DEBIT", "Groceries"),
            tx(3, -700.0, "DEBIT", "Credit card payment"),  # não conta como despesa
            # como no sandbox: no cartão, compra vem com type=CREDIT e valor negativo
            tx(4, -50.0, "CREDIT", "Groceries"),
        ]


@pytest.fixture(autouse=True)
def fake_pluggy(monkeypatch):
    monkeypatch.setattr(api, "PluggyClient", FakePluggy)
    monkeypatch.setattr(sync, "PluggyClient", FakePluggy)


@pytest.fixture
def client():
    return api.app.test_client()


_counter = iter(range(10_000))


def signup(client, password="senha-forte-1"):
    email = f"user{next(_counter)}@teste.com"
    r = client.post("/api/auth/signup", json={"email": email, "password": password})
    assert r.status_code == 201, r.json
    return email


def with_credentials(client):
    assert client.put("/api/settings/pluggy", json={"clientId": "cid", "clientSecret": "sec"}).status_code == 200


# --- autenticação ------------------------------------------------------------------

def test_config(client):
    assert client.get("/api/config").json == {"signupEnabled": True, "demoEnabled": True}


def test_signup_login_logout(client):
    email = signup(client)
    assert client.get("/api/me").json["email"] == email
    assert client.post("/api/auth/logout", json={}).status_code == 200
    assert client.get("/api/me").status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "errada!!"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email.upper(), "password": "senha-forte-1"}).status_code == 200


def test_signup_validation(client):
    assert client.post("/api/auth/signup", json={"email": "x@y.com", "password": "curta"}).status_code == 400
    assert client.post("/api/auth/signup", json={"email": "invalido", "password": "senha-forte-1"}).status_code == 400
    email = signup(client)
    other = api.app.test_client()
    assert other.post("/api/auth/signup", json={"email": email, "password": "senha-forte-1"}).status_code == 409


def test_writes_require_json(client):
    r = client.post("/api/auth/login", data={"email": "a@b.com", "password": "x"})
    assert r.status_code == 415


def test_protected_routes_require_login(client):
    for path in ("/api/me", "/api/items", "/api/dashboard", "/api/transactions"):
        assert client.get(path).status_code == 401


# --- demo ----------------------------------------------------------------------------

def test_demo_is_read_only(client):
    r = client.post("/api/auth/demo", json={})
    assert r.status_code == 200 and r.json["isDemo"] is True
    assert client.put("/api/settings/pluggy", json={"clientId": "a", "clientSecret": "b"}).status_code == 403
    assert client.post("/api/connect-token", json={}).status_code == 403
    assert client.post("/api/items", json={"itemId": ITEM_A}).status_code == 403
    assert client.post("/api/sync", json={}).status_code == 403
    assert client.delete("/api/me", json={"password": ""}).status_code == 403
    # a demo não pode ser acessada por senha
    assert client.post("/api/auth/login", json={"email": "demo", "password": ""}).status_code == 401


def test_demo_shows_synced_data(client):
    sync.sync_all()  # sincroniza o item demo com a Pluggy simulada
    client.post("/api/auth/demo", json={})
    data = client.get("/api/dashboard").json
    assert data["month"] == "2026-11"
    assert data["summary"]["income"] == 5000.0


# --- credenciais Pluggy ------------------------------------------------------------

def test_credentials_are_validated_and_encrypted(client):
    signup(client)
    bad = client.put("/api/settings/pluggy", json={"clientId": "cid", "clientSecret": "bad"})
    assert bad.status_code == 400
    with_credentials(client)
    assert client.get("/api/me").json["hasPluggyCredentials"] is True

    conn = db.connect()
    row = conn.execute("SELECT pluggy_client_id, pluggy_client_secret FROM users "
                       "WHERE pluggy_client_secret IS NOT NULL ORDER BY id DESC").fetchone()
    conn.close()
    assert row["pluggy_client_secret"] != "sec"  # não fica em texto puro
    assert crypto.decrypt(row["pluggy_client_secret"]) == "sec"


def test_items_require_credentials(client):
    signup(client)
    assert client.post("/api/items", json={"itemId": ITEM_A}).status_code == 409


# --- dados e isolamento entre usuários ---------------------------------------------

def test_add_item_dashboard_and_isolation(client):
    signup(client)
    with_credentials(client)
    r = client.post("/api/items", json={"itemId": ITEM_A})
    assert r.status_code == 201, r.json

    dash = client.get("/api/dashboard?month=2026-11").json
    assert dash["summary"]["income"] == 5000.0
    assert dash["summary"]["expenses"] == 350.0  # pagamento de fatura excluído; sinal decide
    assert [c["category"] for c in dash["summary"]["categories"]] == ["Groceries"]
    assert len(client.get("/api/transactions?month=2026-11").json["transactions"]) == 4

    # outro usuário não vê nem mexe nos dados do primeiro
    other = api.app.test_client()
    signup(other)
    with_credentials(other)
    assert other.get("/api/dashboard?month=2026-11").json["summary"]["income"] == 0
    assert other.get("/api/transactions?month=2026-11").json["transactions"] == []
    assert other.get("/api/items").json["items"] == []
    assert other.post("/api/items", json={"itemId": ITEM_A}).status_code == 409
    assert other.delete(f"/api/items/{ITEM_A}", json={}).status_code == 404
    assert client.get("/api/items").json["items"][0]["id"] == ITEM_A


def test_unknown_item(client):
    signup(client)
    with_credentials(client)
    r = client.post("/api/items", json={"itemId": "cccccccc-0000-0000-0000-000000000003"})
    assert r.status_code == 404
    assert client.post("/api/items", json={"itemId": "nao-e-uuid"}).status_code == 400


def test_delete_account_removes_everything(client):
    signup(client)
    with_credentials(client)
    assert client.post("/api/items", json={"itemId": ITEM_B}).status_code == 201
    assert client.delete("/api/me", json={"password": "errada!!"}).status_code == 401
    assert client.delete("/api/me", json={"password": "senha-forte-1"}).status_code == 200

    conn = db.connect()
    assert conn.execute("SELECT COUNT(*) FROM items WHERE id = ?", (ITEM_B,)).fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM accounts WHERE item_id = ?", (ITEM_B,)).fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM transactions WHERE account_id = ?",
                        (f"acc-{ITEM_B}",)).fetchone()[0] == 0
    conn.close()


def test_invalid_month(client):
    signup(client)
    assert client.get("/api/dashboard?month=2026-13").status_code == 400
