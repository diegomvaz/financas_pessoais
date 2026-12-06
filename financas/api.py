"""API Flask do app de finanças.

Desenvolvimento (na raiz do projeto):
    .venv\\Scripts\\python -m flask --app financas.api run --port 5000 --debug
Produção: gunicorn financas.api:app (ver Dockerfile).
"""
import os
import re
import sqlite3
from datetime import date, timedelta
from functools import wraps

import requests
from dotenv import load_dotenv
from flask import Flask, abort, g, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

from . import crypto, db, reports, sync
from .pluggy import PluggyClient

load_dotenv()


def _flag(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "sim")


app = Flask(__name__)
app.config.update(
    SECRET_KEY=os.environ["SECRET_KEY"],
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=_flag("SESSION_COOKIE_SECURE", True),
    PERMANENT_SESSION_LIFETIME=timedelta(days=30),
    MAX_CONTENT_LENGTH=64 * 1024,
)
ALLOW_SIGNUP = _flag("ALLOW_SIGNUP", True)
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 8
# Hash fixo para igualar o tempo de resposta quando o email não existe
_DUMMY_HASH = generate_password_hash("dummy-password")

# Falha cedo se a chave de criptografia estiver ausente ou inválida
crypto.encrypt("check")

# Cria/migra o banco e o usuário demo ao subir
_conn = db.connect()
db.migrate(_conn)
sync.ensure_demo_user(_conn)
_conn.close()


# --- infraestrutura --------------------------------------------------------------

def get_db():
    if "db" not in g:
        g.db = db.connect()
    return g.db


@app.teardown_appcontext
def _close_db(_exc):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message, self.status = message, status


@app.errorhandler(ApiError)
def _api_error(e: ApiError):
    return jsonify({"error": e.message}), e.status


@app.errorhandler(requests.HTTPError)
def _pluggy_error(e: requests.HTTPError):
    status = e.response.status_code if e.response is not None else 502
    detail = e.response.text[:300] if e.response is not None else str(e)
    return jsonify({"error": f"Erro na API da Pluggy ({status}): {detail}"}), 502


@app.errorhandler(404)
@app.errorhandler(405)
def _http_error(e):
    return jsonify({"error": e.description}), e.code


@app.before_request
def _csrf_guard():
    # Escritas só aceitam JSON: um formulário de outro site não consegue enviar
    # application/json sem um preflight CORS (que este servidor não autoriza).
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and not request.is_json:
        raise ApiError("Content-Type deve ser application/json", 415)


def body() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def current_user():
    uid = session.get("uid")
    if uid is None:
        return None
    return get_db().execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = current_user()
        if user is None:
            session.clear()
            raise ApiError("Não autenticado", 401)
        g.user = user
        return fn(*args, **kwargs)
    return wrapper


def not_demo(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if g.user["is_demo"]:
            raise ApiError("Indisponível na conta de demonstração", 403)
        return fn(*args, **kwargs)
    return wrapper


def start_session(user_id: int) -> None:
    session.clear()
    session["uid"] = user_id
    session.permanent = True


def user_json(user) -> dict:
    return {
        "email": user["email"],
        "isDemo": bool(user["is_demo"]),
        "hasPluggyCredentials": bool(user["is_demo"] or user["pluggy_client_id"]),
    }


def pluggy_for(user) -> PluggyClient:
    client = sync.client_for(user)
    if client is None:
        raise ApiError("Cadastre suas credenciais da Pluggy em Configurações", 409)
    return client


# --- público ---------------------------------------------------------------------

@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/config")
def config():
    return {"signupEnabled": ALLOW_SIGNUP, "demoEnabled": sync.demo_credentials() is not None}


# --- autenticação ----------------------------------------------------------------

@app.post("/api/auth/signup")
def signup():
    if not ALLOW_SIGNUP:
        raise ApiError("Cadastro desativado", 403)
    data = body()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    if not EMAIL_RE.match(email):
        raise ApiError("Email inválido")
    if len(password) < MIN_PASSWORD:
        raise ApiError(f"A senha precisa ter pelo menos {MIN_PASSWORD} caracteres")
    conn = get_db()
    try:
        cur = conn.execute(
            "INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)",
            (email, generate_password_hash(password), db.now()),
        )
    except sqlite3.IntegrityError:
        raise ApiError("Este email já está cadastrado", 409)
    start_session(cur.lastrowid)
    return user_json(current_user()), 201


@app.post("/api/auth/login")
def login():
    data = body()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    user = get_db().execute(
        "SELECT * FROM users WHERE email = ? AND is_demo = 0", (email,)
    ).fetchone()
    ok = check_password_hash(user["password_hash"] if user else _DUMMY_HASH, password)
    if not (user and ok):
        raise ApiError("Email ou senha incorretos", 401)
    start_session(user["id"])
    return user_json(user)


@app.post("/api/auth/demo")
def login_demo():
    demo = get_db().execute("SELECT * FROM users WHERE is_demo = 1").fetchone()
    if demo is None:
        raise ApiError("Demonstração não configurada", 404)
    start_session(demo["id"])
    return user_json(demo)


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return {"ok": True}


@app.get("/api/me")
@login_required
def me():
    return user_json(g.user)


@app.delete("/api/me")
@login_required
@not_demo
def delete_me():
    """Exclui a conta e todos os dados (conexões, contas, transações)."""
    if not check_password_hash(g.user["password_hash"], str(body().get("password", ""))):
        raise ApiError("Senha incorreta", 401)
    get_db().execute("DELETE FROM users WHERE id = ?", (g.user["id"],))  # cascata
    session.clear()
    return {"ok": True}


# --- configurações Pluggy --------------------------------------------------------

@app.put("/api/settings/pluggy")
@login_required
@not_demo
def save_pluggy_credentials():
    data = body()
    client_id = str(data.get("clientId", "")).strip()
    client_secret = str(data.get("clientSecret", "")).strip()
    if not client_id or not client_secret:
        raise ApiError("Informe Client ID e Client Secret")
    try:
        PluggyClient(client_id, client_secret)  # valida antes de salvar
    except requests.HTTPError as e:
        if e.response is not None and e.response.status_code in (400, 401, 403):
            raise ApiError("A Pluggy recusou essas credenciais", 400)
        raise
    get_db().execute(
        "UPDATE users SET pluggy_client_id = ?, pluggy_client_secret = ? WHERE id = ?",
        (crypto.encrypt(client_id), crypto.encrypt(client_secret), g.user["id"]),
    )
    return {"ok": True}


@app.delete("/api/settings/pluggy")
@login_required
@not_demo
def delete_pluggy_credentials():
    get_db().execute(
        "UPDATE users SET pluggy_client_id = NULL, pluggy_client_secret = NULL WHERE id = ?",
        (g.user["id"],),
    )
    return {"ok": True}


@app.post("/api/connect-token")
@login_required
@not_demo
def create_connect_token():
    return {"accessToken": pluggy_for(g.user).create_connect_token()}


# --- conexões bancárias (items) ---------------------------------------------------

@app.get("/api/items")
@login_required
def list_items():
    rows = get_db().execute(
        """SELECT i.id, i.connector_name, i.status, i.synced_at, i.sync_error,
                  (SELECT COUNT(*) FROM accounts a WHERE a.item_id = i.id) AS accounts
           FROM items i WHERE i.user_id = ? ORDER BY i.created_at""",
        (g.user["id"],),
    ).fetchall()
    return {"items": [dict(r) for r in rows]}


UUID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")


@app.post("/api/items")
@login_required
@not_demo
def add_item():
    item_id = str(body().get("itemId", "")).strip().lower()
    if not UUID_RE.match(item_id):
        raise ApiError("Item ID inválido (formato UUID)")
    conn = get_db()
    owner = conn.execute("SELECT user_id FROM items WHERE id = ?", (item_id,)).fetchone()
    if owner and owner["user_id"] != g.user["id"]:
        raise ApiError("Esta conexão já pertence a outro usuário", 409)

    pluggy = pluggy_for(g.user)
    try:
        result = sync.sync_item(conn, pluggy, g.user["id"], item_id)
    except requests.HTTPError as e:
        if e.response is not None and e.response.status_code in (400, 404):
            raise ApiError("Conexão não encontrada nesta conta da Pluggy", 404)
        raise
    return result, 201


@app.delete("/api/items/<item_id>")
@login_required
@not_demo
def delete_item(item_id: str):
    """Remove a conexão e seus dados daqui (não apaga nada na Pluggy)."""
    cur = get_db().execute("DELETE FROM items WHERE id = ? AND user_id = ?", (item_id, g.user["id"]))
    if cur.rowcount == 0:
        abort(404)
    return {"ok": True}


@app.post("/api/sync")
@login_required
@not_demo
def sync_now():
    return {"results": sync.sync_user(get_db(), g.user)}


# --- painel ----------------------------------------------------------------------

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def month_param(conn, user_id: int) -> str | None:
    month = request.args.get("month")
    if month:
        if not MONTH_RE.match(month):
            raise ApiError("Mês inválido (use AAAA-MM)")
        return month
    months = reports.available_months(conn, user_id)
    return months[0] if months else None


@app.get("/api/dashboard")
@login_required
def dashboard():
    conn, uid = get_db(), g.user["id"]
    month = month_param(conn, uid) or date.today().strftime("%Y-%m")
    return {
        "month": month,
        "months": reports.available_months(conn, uid),
        "accounts": reports.accounts(conn, uid),
        "summary": reports.month_summary(conn, uid, month),
        "series": reports.monthly_series(conn, uid, month),
        "excludedCategories": list(reports.EXCLUDED_CATEGORIES),
    }


@app.get("/api/transactions")
@login_required
def list_transactions():
    conn, uid = get_db(), g.user["id"]
    month = month_param(conn, uid) or date.today().strftime("%Y-%m")
    return {"month": month, "transactions": reports.transactions(conn, uid, month)}


if __name__ == "__main__":
    app.run(port=5000, debug=True)
