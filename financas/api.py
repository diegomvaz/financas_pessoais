"""API Flask do app de finanças.

Não há login: o app tem dois perfis fixos (ver profiles.py), escolhidos pelo
cabeçalho X-Profile. Só existem os perfis configurados no ambiente: o deploy público
tem só a demo, que é somente leitura; o da conta pessoal só é alcançável pela rede
Tailscale e confere o login em ALLOWED_TAILSCALE_USERS.

Desenvolvimento (na raiz do projeto):
    .venv\\Scripts\\python -m flask --app financas.api run --port 5000 --debug
Produção: gunicorn financas.api:app (ver Dockerfile).
"""
import os
import re
from datetime import date
from functools import wraps

import requests
from dotenv import load_dotenv
from flask import Flask, abort, g, jsonify, request

from . import db, ledger, profiles, reports, rules, statements, sync, transfers

load_dotenv()

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024  # faturas em OFX (POST /api/statements)

# Cria/migra o banco e registra as conexões do ambiente ao subir
_conn = db.connect()
db.migrate(_conn)
sync.ensure_env_items(_conn)
for _p in profiles.enabled_profiles():  # dados derivados (ex.: logo após migrar o banco)
    with db.transaction(_conn, immediate=True):
        statements.reconcile(_conn, _p.id)
        ledger.save_balances(_conn, _p.id)  # o saldo que já está aqui entra no histórico
    transfers.match_transfers(_conn, _p.id)
    rules.apply_rules(_conn, _p.id)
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


def allowed_tailscale_users() -> set[str]:
    raw = os.getenv("ALLOWED_TAILSCALE_USERS", "")
    return {u.strip().lower() for u in raw.split(",") if u.strip()}


@app.before_request
def _tailscale_guard():
    # Deploy da conta pessoal (docker-compose.pessoal.yml): o app só é alcançável pela
    # rede Tailscale, e o `tailscale serve` informa quem pediu em Tailscale-User-Login.
    # Segunda trava: mesmo dentro da rede, só os logins listados passam.
    allowed = allowed_tailscale_users()
    if not allowed or request.path == "/api/health":
        return
    login = request.headers.get("Tailscale-User-Login", "").strip().lower()
    if login not in allowed:
        raise ApiError("Acesso não autorizado", 403)


@app.before_request
def _csrf_guard():
    # Escritas só aceitam JSON: um formulário de outro site não consegue enviar
    # application/json sem um preflight CORS (que este servidor não autoriza).
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and not request.is_json:
        raise ApiError("Content-Type deve ser application/json", 415)


def body() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def with_profile(fn):
    """Resolve o perfil do cabeçalho X-Profile (só perfis configurados)."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        profile = profiles.get(request.headers.get("X-Profile", ""))
        if profile is None:
            raise ApiError("Perfil inexistente ou não configurado", 404)
        g.profile = profile
        return fn(*args, **kwargs)
    return wrapper


def writable(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if g.profile.read_only:
            raise ApiError("Indisponível na demonstração", 403)
        return fn(*args, **kwargs)
    return wrapper


# --- público ---------------------------------------------------------------------

@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/config")
def config():
    return {"profiles": [p.to_json() for p in profiles.enabled_profiles()]}


# --- conexões bancárias (items) ---------------------------------------------------

@app.get("/api/items")
@with_profile
def list_items():
    rows = get_db().execute(
        """SELECT i.id, i.connector_name, i.status, i.synced_at, i.sync_error,
                  (SELECT COUNT(*) FROM accounts a WHERE a.item_id = i.id) AS accounts
           FROM items i WHERE i.profile = ? ORDER BY i.created_at""",
        (g.profile.id,),
    ).fetchall()
    return {"items": [dict(r) for r in rows]}


UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


@app.post("/api/items")
@with_profile
@writable
def add_item():
    item_id = str(body().get("itemId", "")).strip().lower()
    if not UUID_RE.match(item_id):
        raise ApiError("Item ID inválido (formato UUID)")
    conn = get_db()
    owner = conn.execute("SELECT profile FROM items WHERE id = ?", (item_id,)).fetchone()
    if owner and owner["profile"] != g.profile.id:
        raise ApiError("Esta conexão já está em outro perfil", 409)
    try:
        result = sync.sync_item(conn, sync.client_for(g.profile), g.profile, item_id)
    except requests.HTTPError as e:
        if e.response is not None and e.response.status_code in (400, 404):
            raise ApiError("Conexão não encontrada nesta conta da Pluggy", 404)
        raise
    return result, 201


@app.delete("/api/items/<item_id>")
@with_profile
@writable
def delete_item(item_id: str):
    """Remove a conexão e seus dados daqui (não apaga nada na Pluggy).

    Se o ID estiver em PLUGGY_ITEM_IDS, ele volta na próxima sincronização.
    """
    cur = get_db().execute("DELETE FROM items WHERE id = ? AND profile = ?", (item_id, g.profile.id))
    if cur.rowcount == 0:
        abort(404)
    return {"ok": True}


@app.post("/api/sync")
@with_profile
@writable
def sync_now():
    return {"results": sync.sync_profile(get_db(), g.profile)}


# Atualizar com o banco, em 3 passos (o front conduz, para nenhuma requisição
# ficar presa minutos esperando o banco):
#   1. POST /api/bank-update          pede à Pluggy para consultar o banco agora
#   2. GET  /api/bank-update          repete até nenhuma conexão estar UPDATING
#   3. POST /api/sync                 baixa as transações novas para cá

@app.post("/api/bank-update")
@with_profile
@writable
def request_bank_update():
    return {"results": sync.request_bank_update(get_db(), g.profile)}


@app.get("/api/bank-update")
@with_profile
@writable
def bank_update_status():
    return {"results": sync.bank_update_status(get_db(), g.profile)}


@app.post("/api/connect-token")
@with_profile
@writable
def create_connect_token():
    return {"accessToken": sync.client_for(g.profile).create_connect_token()}


# --- painel ----------------------------------------------------------------------

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def month_param(conn, profile_id: str) -> str:
    month = request.args.get("month")
    if month:
        if not MONTH_RE.match(month):
            raise ApiError("Mês inválido (use AAAA-MM)")
        return month
    # Sem mês pedido: o mês atual, ou o mais recente antes dele. Parcelas futuras
    # do cartão criam meses à frente, que não devem ser o padrão.
    current = date.today().strftime("%Y-%m")
    months = reports.available_months(conn, profile_id)  # do mais novo ao mais antigo
    return next((m for m in months if m <= current), months[-1] if months else current)


@app.get("/api/dashboard")
@with_profile
def dashboard():
    conn, pid = get_db(), g.profile.id
    month = month_param(conn, pid)
    with_extraordinary = request.args.get("extraordinary") == "1"  # as extraordinárias contam nos totais
    return {
        "month": month,
        "months": reports.available_months(conn, pid),
        "accounts": reports.accounts(conn, pid),
        "balance": reports.bank_balance(conn, pid, month),  # saldo das contas no fim do mês
        "summary": reports.month_summary(conn, pid, month, with_extraordinary),
        # 12 meses: a tela mostra os 12 no computador e os 6 últimos no celular
        "series": reports.monthly_series(conn, pid, month, 12, with_extraordinary=with_extraordinary),
        "with_extraordinary": with_extraordinary,
        "excludedCategories": list(reports.EXCLUDED_CATEGORIES),
        "syncedAt": conn.execute("SELECT MAX(synced_at) FROM items WHERE profile = ?", (pid,)).fetchone()[0],
    }


@app.get("/api/period")
@with_profile
def period():
    """Visão acumulada de um período (`from` e `to`, AAAA-MM, inclusive). Padrão: de
    janeiro até o mês atual. Meses depois do atual ficam de fora (só teriam parcelas
    futuras do cartão)."""
    conn, pid = get_db(), g.profile.id
    current = date.today().strftime("%Y-%m")
    start = request.args.get("from") or f"{current[:4]}-01"
    end = request.args.get("to") or current
    if not (MONTH_RE.match(start) and MONTH_RE.match(end)):
        raise ApiError("Período inválido (use AAAA-MM)")
    end = min(end, current)
    if start > end:
        raise ApiError("O início do período deve vir antes do fim")
    if reports.months_between(start, end) > 120:
        raise ApiError("Período longo demais (máximo de 10 anos)")
    with_extraordinary = request.args.get("extraordinary") == "1"  # as extraordinárias contam nos totais
    return {"months": reports.available_months(conn, pid),
            **reports.period(conn, pid, start, end, with_extraordinary=with_extraordinary)}


@app.get("/api/wealth")
@with_profile
def wealth():
    """Visão de patrimônio: os 12 meses até o mês pedido (padrão: o atual), ou um ano
    (`year=AAAA`): de janeiro a dezembro, e no ano atual só até o mês atual."""
    conn, pid = get_db(), g.profile.id
    year = request.args.get("year")
    if year:
        current = date.today().strftime("%Y-%m")
        if not re.fullmatch(r"\d{4}", year) or year > current[:4]:
            raise ApiError("Ano inválido (use AAAA, até o ano atual)")
        month = current if year == current[:4] else f"{year}-12"
        months = int(month[5:])
    else:
        month, months = month_param(conn, pid), 12
    net = reports.net_worth(conn, pid)
    return {
        "month": month,
        "year": year,
        "months": reports.available_months(conn, pid),
        "netWorth": net,
        **reports.wealth(conn, pid, month, months, net_worth_now=net["total"]),
    }


@app.get("/api/transactions")
@with_profile
def list_transactions():
    conn, pid = get_db(), g.profile.id
    month = month_param(conn, pid)
    return {"month": month, "transactions": reports.transactions(conn, pid, month)}


@app.get("/api/transactions/<tx_id>")
@with_profile
def transaction_detail(tx_id):
    tx = reports.transaction_detail(get_db(), g.profile.id, tx_id)
    if tx is None:
        raise ApiError("transação não encontrada", 404)
    return tx


@app.get("/api/categories")
@with_profile
def list_categories():
    return reports.categories(get_db(), g.profile.id)


@app.put("/api/transactions/<tx_id>/category")
@with_profile
@writable
def set_transaction_category(tx_id):
    category = body().get("category")
    if category is not None and not isinstance(category, str):
        raise ApiError("categoria inválida")
    try:
        rules.set_transaction_category(get_db(), g.profile.id, tx_id, category)
    except LookupError as e:
        raise ApiError(str(e), 404) from e
    except ValueError as e:
        raise ApiError(str(e)) from e
    return {"ok": True}


@app.put("/api/transactions/<tx_id>/extraordinary")
@with_profile
@writable
def set_transaction_extraordinary(tx_id):
    value = body().get("extraordinary")
    if not isinstance(value, bool):
        raise ApiError("extraordinary deve ser true ou false")
    try:
        rules.set_extraordinary(get_db(), g.profile.id, tx_id, value)
    except LookupError as e:
        raise ApiError(str(e), 404) from e
    return {"ok": True}



# --- validação: faturas importadas de arquivo (statements.py) ----------------------

@app.get("/api/statements")
@with_profile
def list_statements():
    conn = get_db()
    return {"cards": statements.credit_accounts(conn, g.profile.id),
            "statements": statements.list_statements(conn, g.profile.id)}


@app.post("/api/statements")
@with_profile
@writable
def import_statement():
    """Importa a fatura de um arquivo OFX. O navegador lê o arquivo e manda o texto em
    JSON (`filename`, `content`, `accountId` opcional): as escritas só aceitam JSON."""
    data = body()
    content, filename = data.get("content"), data.get("filename")
    account_id = data.get("accountId") or None
    if not isinstance(content, str) or not content.strip():
        raise ApiError("Envie o conteúdo do arquivo")
    if account_id is not None and not isinstance(account_id, str):
        raise ApiError("accountId inválido")
    try:
        result = statements.import_ofx(get_db(), g.profile.id, str(filename or "")[:200], content, account_id)
    except LookupError as e:
        raise ApiError(str(e), 404) from e
    except ValueError as e:
        raise ApiError(str(e)) from e
    return result, 201


def _bill_param(bill: str) -> str:
    if not MONTH_RE.match(bill):
        raise ApiError("Fatura inválida (use AAAA-MM)")
    return bill


@app.get("/api/statements/<account_id>/<bill>")
@with_profile
def statement_detail(account_id, bill):
    found = statements.statement_detail(get_db(), g.profile.id, account_id, _bill_param(bill))
    if found is None:
        raise ApiError("fatura não encontrada", 404)
    return found


@app.delete("/api/statements/<account_id>/<bill>")
@with_profile
@writable
def delete_statement(account_id, bill):
    if not statements.delete_statement(get_db(), g.profile.id, account_id, _bill_param(bill)):
        raise ApiError("fatura não encontrada", 404)
    return {"ok": True}



@app.get("/api/ledger")
@with_profile
def daily_ledger():
    """Extrato diário de um mês (`month=AAAA-MM`, padrão: o atual): saldos esperados e
    informados das contas, investimentos, para onde o dinheiro foi e alertas."""
    month = request.args.get("month") or date.today().strftime("%Y-%m")
    if not MONTH_RE.match(month):
        raise ApiError("Mês inválido (use AAAA-MM)")
    try:
        return ledger.daily_ledger(get_db(), g.profile.id, month)
    except ValueError as e:
        raise ApiError(str(e)) from e


if __name__ == "__main__":
    app.run(port=5000, debug=True)
