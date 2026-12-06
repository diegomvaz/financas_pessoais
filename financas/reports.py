"""Consultas do painel. TODAS filtram pelo usuário (via items.user_id)."""
import sqlite3

# Categorias que só movem dinheiro entre as próprias contas e não são receita nem
# despesa. O pagamento da fatura sai da conta corrente e entra no cartão; os gastos
# reais já aparecem um a um no cartão, então contá-lo duplicaria as despesas.
EXCLUDED_CATEGORIES = ("Credit card payment",)

# Entrada x saída vem do SINAL do valor (positivo = entrou, negativo = saiu).
# O campo `type` da Pluggy não serve para isso: no cartão de crédito as compras
# chegam com type=CREDIT e valor negativo.

_EXCLUDED_SQL = f"COALESCE(t.category, '') NOT IN ({', '.join('?' * len(EXCLUDED_CATEGORIES))})"

_USER_TX = """
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    JOIN items i    ON i.id = a.item_id
    WHERE i.user_id = ?
"""


def accounts(conn: sqlite3.Connection, user_id: int) -> list[dict]:
    rows = conn.execute(
        """SELECT a.id, a.name, a.type, a.subtype, a.number, a.balance, a.currency_code,
                  i.connector_name, a.synced_at
           FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.user_id = ?
           ORDER BY i.connector_name, a.type, a.name""",
        (user_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def available_months(conn: sqlite3.Connection, user_id: int) -> list[str]:
    rows = conn.execute(
        f"SELECT DISTINCT substr(t.date, 1, 7) AS month {_USER_TX} ORDER BY month DESC",
        (user_id,),
    ).fetchall()
    return [r["month"] for r in rows]


def month_summary(conn: sqlite3.Connection, user_id: int, month: str) -> dict:
    """Receitas, despesas e gastos por categoria de um mês (YYYY-MM)."""
    params = (user_id, month, *EXCLUDED_CATEGORIES)
    totals = conn.execute(
        f"""SELECT
              COALESCE(SUM(CASE WHEN t.amount > 0 THEN t.amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN t.amount < 0 THEN -t.amount END), 0) AS expenses
            {_USER_TX} AND substr(t.date, 1, 7) = ? AND {_EXCLUDED_SQL}""",
        params,
    ).fetchone()
    categories = conn.execute(
        f"""SELECT COALESCE(t.category, 'Sem categoria') AS category,
                   SUM(-t.amount) AS total, COUNT(*) AS count
            {_USER_TX} AND substr(t.date, 1, 7) = ? AND t.amount < 0 AND {_EXCLUDED_SQL}
            GROUP BY 1 ORDER BY total DESC""",
        params,
    ).fetchall()
    return {
        "month": month,
        "income": round(totals["income"], 2),
        "expenses": round(totals["expenses"], 2),
        "categories": [{**dict(r), "total": round(r["total"], 2)} for r in categories],
    }


def monthly_series(conn: sqlite3.Connection, user_id: int, until: str, months: int = 6) -> list[dict]:
    """Receitas e despesas dos `months` meses até `until` (inclusive), sem lacunas."""
    year, mon = map(int, until.split("-"))
    keys = []
    for _ in range(months):
        keys.append(f"{year:04d}-{mon:02d}")
        mon -= 1
        if mon == 0:
            year, mon = year - 1, 12
    keys.reverse()

    rows = conn.execute(
        f"""SELECT substr(t.date, 1, 7) AS month,
                   COALESCE(SUM(CASE WHEN t.amount > 0 THEN t.amount END), 0) AS income,
                   COALESCE(SUM(CASE WHEN t.amount < 0 THEN -t.amount END), 0) AS expenses
            {_USER_TX} AND substr(t.date, 1, 7) BETWEEN ? AND ? AND {_EXCLUDED_SQL}
            GROUP BY 1""",
        (user_id, keys[0], keys[-1], *EXCLUDED_CATEGORIES),
    ).fetchall()
    by_month = {r["month"]: r for r in rows}
    return [
        {"month": k,
         "income": round(by_month[k]["income"], 2) if k in by_month else 0,
         "expenses": round(by_month[k]["expenses"], 2) if k in by_month else 0}
        for k in keys
    ]


def transactions(conn: sqlite3.Connection, user_id: int, month: str) -> list[dict]:
    rows = conn.execute(
        f"""SELECT t.id, t.date, t.description, t.amount, t.type, t.category, t.status,
                   a.name AS account_name, a.type AS account_type,
                   (COALESCE(t.category, '') IN ({', '.join('?' * len(EXCLUDED_CATEGORIES))})) AS internal
            {_USER_TX} AND substr(t.date, 1, 7) = ?
            ORDER BY t.date DESC""",
        (*EXCLUDED_CATEGORIES, user_id, month),
    ).fetchall()
    return [{**dict(r), "internal": bool(r["internal"])} for r in rows]
