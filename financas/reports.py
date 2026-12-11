"""Consultas do painel. TODAS filtram pelo perfil (via items.profile)."""
import json
import sqlite3
from datetime import date, timedelta

# Categorias que só movem dinheiro entre as próprias contas e não são receita nem
# despesa. O pagamento da fatura sai da conta corrente e entra no cartão; os gastos
# reais já aparecem um a um no cartão, então contá-lo duplicaria as despesas.
EXCLUDED_CATEGORIES = ("Credit card payment",)

# Investimentos: aplicar (incl. comprar cripto, que vem como "Variable income") não é
# despesa, e resgatar não é receita; o dinheiro só muda de lugar. Ficam fora dos
# totais e aparecem à parte como "investido no mês". Rendimentos e dividendos
# ("Proceeds interests and dividends") continuam contando como receita.
INVESTMENT_CATEGORIES = ("Investments", "Automatic investment", "Fixed income", "Mutual funds",
                         "Variable income", "Margin", "Pension")



def _sql_list(values: tuple[str, ...]) -> str:
    # Só para as constantes acima (nunca entrada do usuário)
    return ", ".join("'" + v.replace("'", "''") + "'" for v in values)


# Categoria efetiva: a da sua regra (rules.py), senão a da Pluggy
CATEGORY_SQL = "COALESCE(t.user_category, t.category)"
_CATEGORY = f"COALESCE({CATEGORY_SQL}, '')"
# Pagamento de fatura: pela categoria, ou a ponta da conta pareada com o pagamento
# recebido no cartão (transfers.find_bill_payments)
_IS_INTERNAL = (f"({_CATEGORY} IN ({_sql_list(EXCLUDED_CATEGORIES)}) OR EXISTS ("
                f"SELECT 1 FROM transactions bp WHERE bp.id = t.transfer_pair"
                f" AND bp.category IN ({_sql_list(EXCLUDED_CATEGORIES)})))")
# Transferência entre suas contas conectadas (par encontrado em transfers.py)
_IS_OWN_TRANSFER = "t.transfer_pair IS NOT NULL"
# Extraordinário: marcação sua (tabela extraordinary), à parte da categoria, para
# valores grandes e pontuais, como compra de carro ou imóvel e quitação de empréstimo.
# Fica fora da visão mensal (receitas, despesas, média) e aparece na de patrimônio.
# Saída ou entrada. A transação marcada mantém a categoria, e a marcação vence as
# demais classificações (um investimento marcado conta só como extraordinário).
_IS_EXTRAORDINARY = ("EXISTS (SELECT 1 FROM extraordinary x"
                     " WHERE x.transaction_id = t.id AND x.profile = i.profile)")
_IS_INVESTMENT = f"({_CATEGORY} IN ({_sql_list(INVESTMENT_CATEGORIES)}) AND NOT {_IS_EXTRAORDINARY})"
# Entra nos totais de receita e despesa
_EXCLUDED_SQL = f"NOT ({_IS_OWN_TRANSFER} OR {_IS_INTERNAL} OR {_IS_INVESTMENT} OR {_IS_EXTRAORDINARY})"
# O mesmo, com as extraordinárias contando (opção da visão acumulada): entradas são
# receita, saídas são despesa, na categoria de cada uma
_WITH_EXTRAORDINARY_SQL = f"NOT ({_IS_OWN_TRANSFER} OR {_IS_INTERNAL} OR {_IS_INVESTMENT})"


def _totals_filter(with_extraordinary: bool) -> str:
    return _WITH_EXTRAORDINARY_SQL if with_extraordinary else _EXCLUDED_SQL

# Receita x despesa:
# - Conta (BANK etc.): o sinal decide. Positivo entrou, negativo saiu.
# - Cartão (CREDIT): tudo é despesa; estorno e cashback abatem. O sinal do cartão
#   varia conforme a fonte: nos dados reais a compra vem positiva (type=DEBIT); no
#   sandbox, negativa (type=CREDIT). Por isso a convenção é detectada por cartão
#   pela maioria dos lançamentos (compras são muito mais numerosas que pagamentos):
#   `cs.purchase_sign` é o sinal de uma compra naquele cartão.
_CARD_SIGN_JOIN = """
    LEFT JOIN (SELECT account_id,
                      CASE WHEN SUM(amount > 0) > SUM(amount < 0) THEN 1 ELSE -1 END AS purchase_sign
               FROM transactions GROUP BY account_id) cs ON cs.account_id = t.account_id
"""
_IS_CARD = "COALESCE(a.type, '') = 'CREDIT'"
# Valor do ponto de vista do seu bolso: positivo = entrou, negativo = saiu
FLOW_SQL = f"(CASE WHEN {_IS_CARD} THEN -t.amount * cs.purchase_sign ELSE t.amount END)"
INCOME_SQL = f"(CASE WHEN NOT {_IS_CARD} AND t.amount > 0 THEN t.amount END)"
EXPENSE_SQL = f"(CASE WHEN {_IS_CARD} THEN -{FLOW_SQL} WHEN t.amount < 0 THEN -t.amount END)"

_USER_TX = """
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    JOIN items i    ON i.id = a.item_id
""" + _CARD_SIGN_JOIN + """
    WHERE i.profile = ?
"""


def accounts(conn: sqlite3.Connection, profile: str) -> list[dict]:
    rows = conn.execute(
        """SELECT a.id, a.name, a.type, a.subtype, a.number, a.balance, a.currency_code,
                  i.connector_name, a.synced_at
           FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.profile = ?
           ORDER BY i.connector_name, a.type, a.name""",
        (profile,),
    ).fetchall()
    return [dict(r) for r in rows]


def bank_balance(conn: sqlite3.Connection, profile: str, month: str, today: date | None = None) -> dict:
    """Saldo das contas BANK no fim do mês: `{"value", "date", "estimated"}`.

    No mês atual (ou depois), o saldo de agora (`date` = None). Num mês passado, a foto
    do último dia do mês (tabela snapshots), quando há; senão, estimado a partir do saldo
    de agora menos as movimentações das contas BANK depois do fim do mês. Na conta
    corrente toda entrada e saída é uma transação, então a estimativa só erra com o que a
    Pluggy não trouxe (ou trouxe a mais, como uma pendente que foi cancelada).
    """
    now = conn.execute(
        """SELECT COALESCE(SUM(a.balance), 0) FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? AND a.type = 'BANK'""",
        (profile,),
    ).fetchone()[0]
    if month >= (today or date.today()).strftime("%Y-%m"):
        return {"value": round(now, 2), "date": None, "estimated": False}
    end = _month_end(month)
    snap = conn.execute("SELECT accounts FROM snapshots WHERE profile = ? AND day = ?", (profile, end)).fetchone()
    if snap:
        return {"value": round(snap[0], 2), "date": end, "estimated": False}
    after = conn.execute(
        """SELECT COALESCE(SUM(t.amount), 0) FROM transactions t
           JOIN accounts a ON a.id = t.account_id JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? AND a.type = 'BANK' AND substr(t.date, 1, 10) > ?""",
        (profile, end),
    ).fetchone()[0]
    return {"value": round(now - after, 2), "date": end, "estimated": True}


def _month_end(month: str) -> str:
    """Último dia do mês (AAAA-MM-DD)."""
    return (date.fromisoformat(f"{_add_months(month, 1)}-01") - timedelta(days=1)).isoformat()


def available_months(conn: sqlite3.Connection, profile: str) -> list[str]:
    rows = conn.execute(
        f"SELECT DISTINCT substr(t.date, 1, 7) AS month {_USER_TX} ORDER BY month DESC",
        (profile,),
    ).fetchall()
    return [r["month"] for r in rows]


def month_summary(conn: sqlite3.Connection, profile: str, month: str, with_extraordinary: bool = False) -> dict:
    """Receitas, despesas e gastos por categoria de um mês (YYYY-MM); com
    `with_extraordinary`, as extraordinárias contam (ver period_summary)."""
    return {"month": month, **period_summary(conn, profile, month, month, with_extraordinary)}


def period_summary(conn: sqlite3.Connection, profile: str, start: str, end: str,
                   with_extraordinary: bool = False) -> dict:
    """Receitas, despesas e gastos por categoria somados de `start` a `end` (YYYY-MM,
    inclusive). `with_extraordinary`: as extraordinárias contam nos totais e categorias
    (`extraordinary` continua trazendo o saldo delas, à parte)."""
    params = (profile, start, end)
    included = _totals_filter(with_extraordinary)
    period = "substr(t.date, 1, 7) BETWEEN ? AND ?"
    totals = conn.execute(
        f"""SELECT
              COALESCE(SUM(CASE WHEN {included} THEN {INCOME_SQL} END), 0) AS income,
              COALESCE(SUM(CASE WHEN {included} THEN {EXPENSE_SQL} END), 0) AS expenses,
              -- aplicado menos resgatado (negativo = resgatou mais do que aplicou)
              COALESCE(SUM(CASE WHEN {_IS_INVESTMENT} THEN -{FLOW_SQL} END), 0) AS invested,
              -- saídas menos entradas extraordinárias (positivo = saiu)
              COALESCE(SUM(CASE WHEN {_IS_EXTRAORDINARY} THEN -{FLOW_SQL} END), 0) AS extraordinary
            {_USER_TX} AND {period}""",
        params,
    ).fetchone()
    categories = conn.execute(
        f"""SELECT COALESCE({CATEGORY_SQL}, 'Sem categoria') AS category,
                   SUM({EXPENSE_SQL}) AS total, COUNT(*) AS count,
                   -- a parte extraordinária do total (só com with_extraordinary), para empilhar
                   COALESCE(SUM(CASE WHEN {_IS_EXTRAORDINARY} THEN {EXPENSE_SQL} END), 0) AS extra
            {_USER_TX} AND {period} AND {EXPENSE_SQL} IS NOT NULL AND {included}
            GROUP BY 1 HAVING total > 0 ORDER BY total DESC""",
        params,
    ).fetchall()
    return {
        "income": round(totals["income"], 2),
        "expenses": round(totals["expenses"], 2),
        "invested": round(totals["invested"], 2),
        "extraordinary": round(totals["extraordinary"], 2),
        "categories": [{**dict(r), "total": round(r["total"], 2), "extra": round(r["extra"], 2)} for r in categories],
    }


def months_between(start: str, end: str) -> int:
    """Quantos meses de `start` a `end` (YYYY-MM, inclusive); 0 se `end` vem antes."""
    (y1, m1), (y2, m2) = map(int, start.split("-")), map(int, end.split("-"))
    return max(0, (y2 * 12 + m2) - (y1 * 12 + m1) + 1)


def period(conn: sqlite3.Connection, profile: str, start: str, end: str, today: date | None = None,
           with_extraordinary: bool = False) -> dict:
    """Visão acumulada de `start` a `end` (YYYY-MM, inclusive): totais, série mês a mês,
    transações e `average_months`, o divisor da média mensal: os meses do período do
    primeiro mês com dados até o mês atual (meses futuros só teriam parcelas do cartão,
    e meses antes do histórico não são de gasto zero)."""
    current = (today or date.today()).strftime("%Y-%m")
    months = available_months(conn, profile)
    first = months[-1] if months else start
    average_months = max(1, months_between(max(start, first), min(end, current)))
    return {
        "from": start,
        "to": end,
        "with_extraordinary": with_extraordinary,
        "summary": period_summary(conn, profile, start, end, with_extraordinary),
        "series": monthly_series(conn, profile, end, months_between(start, end), today=today,
                                 with_extraordinary=with_extraordinary),
        "average_months": average_months,
        "transactions": _transaction_rows(conn, profile, "substr(t.date, 1, 7) BETWEEN ? AND ?", (start, end)),
    }


def _add_months(month: str, n: int) -> str:
    year, mon = map(int, month.split("-"))
    year, mon = divmod(year * 12 + mon - 1 + n, 12)
    return f"{year:04d}-{mon + 1:02d}"


AVERAGE_WINDOW = 12  # meses da média de receitas


def monthly_series(conn: sqlite3.Connection, profile: str, until: str, months: int = 6,
                   today: date | None = None, with_extraordinary: bool = False) -> list[dict]:
    """Receitas e despesas dos `months` meses até `until` (inclusive), sem lacunas.

    `income_avg`: média mensal das receitas em 12 meses. A janela é o mês e os 11
    anteriores; sem histórico para trás, ela começa no primeiro mês com dados e
    avança até completar 12. Nunca passa do mês atual (meses futuros só têm
    parcelas), então com menos de 12 meses de dados a média é sobre os que existem.

    `expenses_extra`: a parte extraordinária das despesas (já incluída nelas; zero sem
    `with_extraordinary`), para o gráfico empilhar normais e extraordinárias.
    """
    keys = [_add_months(until, -i) for i in range(months - 1, -1, -1)]
    rows = conn.execute(
        f"""SELECT substr(t.date, 1, 7) AS month,
                   COALESCE(SUM({INCOME_SQL}), 0) AS income,
                   COALESCE(SUM({EXPENSE_SQL}), 0) AS expenses,
                   COALESCE(SUM(CASE WHEN {_IS_EXTRAORDINARY} THEN {EXPENSE_SQL} END), 0) AS expenses_extra
            {_USER_TX} AND {_totals_filter(with_extraordinary)}
            GROUP BY 1""",
        (profile,),
    ).fetchall()
    by_month = {r["month"]: r for r in rows}
    current = (today or date.today()).strftime("%Y-%m")
    first = min(by_month, default=until)

    def income(m: str) -> float:
        return by_month[m]["income"] if m in by_month else 0

    def income_avg(m: str) -> float:
        start = max(_add_months(m, -(AVERAGE_WINDOW - 1)), first)
        window = [w for w in (_add_months(start, i) for i in range(AVERAGE_WINDOW)) if w <= max(current, m)]
        return sum(income(w) for w in window) / len(window)

    # Despesas de cada mês por categoria (a original, sem traduzir), com as mesmas regras
    # dos totais: o gráfico mostra a evolução de uma categoria escolhida
    by_category: dict[str, dict[str, float]] = {}
    for r in conn.execute(
        f"""SELECT substr(t.date, 1, 7) AS month, COALESCE({CATEGORY_SQL}, 'Sem categoria') AS category,
                   SUM({EXPENSE_SQL}) AS total
            {_USER_TX} AND substr(t.date, 1, 7) BETWEEN ? AND ? AND {EXPENSE_SQL} IS NOT NULL
              AND {_totals_filter(with_extraordinary)}
            GROUP BY 1, 2""",
        (profile, keys[0], keys[-1]),
    ):
        by_category.setdefault(r["month"], {})[r["category"]] = round(r["total"], 2)

    return [
        {"month": k,
         "income": round(income(k), 2),
         "income_avg": round(income_avg(k), 2),
         "expenses": round(by_month[k]["expenses"], 2) if k in by_month else 0,
         "expenses_extra": round(by_month[k]["expenses_extra"], 2) if k in by_month else 0,
         "categories": by_category.get(k, {})}
        for k in keys
    ]


INVESTMENT_TYPES = {"FIXED_INCOME": "Renda fixa", "EQUITY": "Renda variável", "MUTUAL_FUND": "Fundo",
                    "SECURITY": "Previdência", "ETF": "ETF", "COE": "COE"}


# Subtipo do investimento. A Pluggy cadastra fundos de infraestrutura (FI-Infra, como o
# BDIF11) como fundo imobiliário; o emissor entrega: tem "INFRA" no nome
_SUBTYPE_SQL = ("CASE WHEN v.subtype = 'REAL_ESTATE_FUND'"
                " AND upper(json_extract(v.raw, '$.issuer')) LIKE '%INFRA%'"
                " THEN 'INFRASTRUCTURE_FUND' ELSE v.subtype END")


def net_worth(conn: sqlite3.Connection, profile: str) -> dict:
    """Patrimônio atual: investimentos + saldo das contas bancárias, e a composição.

    É o patrimônio financeiro do que está conectado: bens (imóvel, carro) e dívidas
    de empréstimo e financiamento não entram, nem a fatura dos cartões (gasto ainda a
    pagar). `items`: cada aplicação (as de mesmo nome na mesma conexão somadas, como
    os vários CDBs de um cofrinho) e as contas correntes numa linha só (os bancos em
    `institution`), do maior para o menor saldo. Ficam de fora da lista as aplicações
    de menos de R$ 1 (CDBs de centavos), mas os totais contam tudo. `applied`: o valor
    aplicado, quando a Pluggy informa.
    """
    # Nome do banco de cada conexão: a conta corrente dela (o conector é "MeuPluggy")
    bank = {r["item_id"]: r["name"] for r in conn.execute(
        """SELECT a.item_id, MIN(a.name) AS name FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? AND a.type = 'BANK' GROUP BY a.item_id""", (profile,))}
    items, invested = [], 0.0
    for r in conn.execute(
        f"""SELECT v.item_id, v.name, v.type, {_SUBTYPE_SQL} AS subtype, SUM(v.balance) AS balance,
                  -- só os que ainda têm saldo: os resgatados não contam no aplicado nem no vencimento
                  SUM(CASE WHEN v.balance > 0 THEN json_extract(v.raw, '$.amountOriginal') END) AS applied,
                  MIN(CASE WHEN v.balance > 0 THEN json_extract(v.raw, '$.dueDate') END) AS due_date
           FROM investments v JOIN items i ON i.id = v.item_id
           WHERE i.profile = ? GROUP BY 1, 2, 3, 4""",
        (profile,),
    ):
        invested += r["balance"] or 0
        if (r["balance"] or 0) >= 1:
            items.append({"kind": "investment", "key": _investment_key(r), "name": r["name"],
                          "type": INVESTMENT_TYPES.get(r["type"], r["type"]),
                          "subtype": r["subtype"], "institution": bank.get(r["item_id"]),
                          "balance": round(r["balance"], 2),
                          "applied": round(r["applied"], 2) if r["applied"] else None,
                          "due_date": (r["due_date"] or "")[:10] or None})
    banks = [a for a in accounts(conn, profile) if a["type"] == "BANK" and round(a["balance"] or 0, 2) != 0]
    in_accounts = sum(a["balance"] for a in banks)
    if banks:
        banks.sort(key=lambda a: -a["balance"])
        items.append({"kind": "account", "key": None, "name": "Contas correntes", "type": "Conta", "subtype": None,
                      "institution": ", ".join(a["name"] for a in banks), "balance": round(in_accounts, 2),
                      "applied": None, "due_date": None})
    items.sort(key=lambda x: -x["balance"])
    return {"investments": round(invested, 2), "accounts": round(in_accounts, 2),
            "total": round(invested + in_accounts, 2), "items": items}


def _investment_key(r) -> str:
    """Identifica uma linha da composição: as aplicações de mesmo nome na mesma conexão."""
    return "|".join(str(r[k] or "") for k in ("item_id", "name", "type", "subtype"))


# Tipos de movimentação da Pluggy
MOVEMENT_TYPES = {"BUY": "Aplicação", "SELL": "Resgate", "INTEREST": "Rendimento", "TAX": "Imposto",
                  "TRANSFER": "Transferência", "AMORTIZATION": "Amortização"}


def investment_movements(conn: sqlite3.Connection, profile: str, since: str, until: str) -> list[dict]:
    """Movimentações dos investimentos entre os meses `since` e `until` (AAAA-MM), da
    mais nova para a mais antiga. `key` liga cada uma à linha da composição (net_worth).
    `amount`: o líquido, o que entrou ou saiu da conta (o bruto quando falta); `flow`:
    o mesmo com o sinal da conta, como nas transações (aplicação e imposto saem, −;
    resgate, rendimento e amortização entram, +).
    Rendimento de fundo imobiliário vem da Pluggy como venda com a descrição
    "Rendimento"; aqui vira Rendimento. Ficam de fora as de menos de R$ 1 (o Nubank
    abre e resgata CDBs de R$ 0,01 aos montes), que só poluiriam a lista."""
    bank = {r["item_id"]: r["name"] for r in conn.execute(
        """SELECT a.item_id, MIN(a.name) AS name FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? AND a.type = 'BANK' GROUP BY a.item_id""", (profile,))}
    rows = conn.execute(
        f"""SELECT m.id, m.date, m.type, m.description, m.quantity, m.value, m.amount, m.net_amount,
                  json_extract(m.raw, '$.movementType') AS movement_type,
                  v.item_id, v.name, v.type AS inv_type, {_SUBTYPE_SQL} AS subtype
           FROM investment_transactions m
           JOIN investments v ON v.id = m.investment_id
           JOIN items i ON i.id = v.item_id
           WHERE i.profile = ? AND substr(m.date, 1, 7) BETWEEN ? AND ?
           ORDER BY m.date DESC, m.id""",
        (profile, since, until),
    ).fetchall()
    result = []
    for r in rows:
        kind = r["type"]
        if kind == "SELL" and "rendimento" in (r["description"] or "").lower():
            kind = "INTEREST"
        amount = r["net_amount"] if r["net_amount"] is not None else r["amount"]
        if abs(amount or 0) < 1:
            continue
        # entra na aplicação (sai da conta): compra, imposto, transferência de entrada
        out = kind in ("BUY", "TAX") or (kind == "TRANSFER" and r["movement_type"] == "CREDIT")
        result.append({
            "id": r["id"], "date": r["date"], "key": _investment_key({**dict(r), "type": r["inv_type"]}),
            "name": r["name"], "subtype": r["subtype"], "institution": bank.get(r["item_id"]),
            "type": kind, "label": MOVEMENT_TYPES.get(kind, kind or "—"),
            "quantity": r["quantity"], "price": r["value"], "amount": round(amount or 0, 2),
            "flow": round(-amount if out else amount, 2),
        })
    return result


def wealth(conn: sqlite3.Connection, profile: str, until: str, months: int = 12,
           net_worth_now: float | None = None) -> dict:
    """Visão de patrimônio: para onde foi o dinheiro em cada mês, até `until` (inclusive).

    Por mês: o resultado da visão mensal (receitas − despesas, com as receitas do
    mês), a média de receitas do período (`income_avg`, ver `_flat_income_average`, para a
    tela mostrar o resultado pela média), o investido (aplicado − resgatado), o extraordinário
    (saídas − entradas) e a sobra = resultado − investido − extraordinário, o que
    ficou (ou saiu) do dinheiro em conta. A sobra é uma aproximação: compras no
    cartão contam no mês da compra, e a conta só paga a fatura depois.
    Com `net_worth_now` (o patrimônio de hoje), traz o patrimônio no fim de cada mês
    (`net_worth`): o de hoje no mês atual; a última foto do mês (tabela snapshots,
    gravada a cada sync) quando há; senão, estimado andando para trás a partir do mês
    seguinte: menos o que mudou nele (resultado + entradas − saídas extraordinárias;
    investir só muda o dinheiro de lugar). A estimativa não vê valorização nem perda
    dos investimentos, nem o que não está conectado (`net_worth_estimated`).
    Traz também as transações extraordinárias do período.
    """
    keys = [_add_months(until, -i) for i in range(months - 1, -1, -1)]
    rows = conn.execute(
        f"""SELECT substr(t.date, 1, 7) AS month,
                   COALESCE(SUM(CASE WHEN {_EXCLUDED_SQL} THEN {INCOME_SQL} END), 0) AS income,
                   COALESCE(SUM(CASE WHEN {_EXCLUDED_SQL} THEN {EXPENSE_SQL} END), 0) AS expenses,
                   COALESCE(SUM(CASE WHEN {_IS_INVESTMENT} THEN -{FLOW_SQL} END), 0) AS invested,
                   COALESCE(SUM(CASE WHEN {_IS_EXTRAORDINARY} THEN -{FLOW_SQL} END), 0) AS extraordinary
            {_USER_TX} AND substr(t.date, 1, 7) >= ?
            GROUP BY 1""",
        (profile, keys[0]),
    ).fetchall()
    by_month = {r["month"]: r for r in rows}
    avg = _flat_income_average(keys, by_month)
    series = []
    for k in keys:
        r = by_month.get(k)
        income, expenses, invested, extra = (
            (r["income"], r["expenses"], r["invested"], r["extraordinary"]) if r else (0, 0, 0, 0))
        result = income - expenses
        series.append({"month": k, "income": round(income, 2), "income_avg": avg[k], "expenses": round(expenses, 2),
                       "result": round(result, 2), "invested": round(invested, 2),
                       "extraordinary": round(extra, 2), "free": round(result - invested - extra, 2)})
    if net_worth_now is not None:
        _net_worth_by_month(conn, profile, series, by_month, net_worth_now)
    extraordinary = _transaction_rows(
        conn, profile, f"{_IS_EXTRAORDINARY} AND substr(t.date, 1, 7) BETWEEN ? AND ?", (keys[0], keys[-1]))
    return {"series": series, "extraordinary": extraordinary,
            "movements": investment_movements(conn, profile, keys[0], keys[-1])}


def _flat_income_average(keys: list[str], by_month: dict) -> dict[str, float]:
    """A média de receitas do Patrimônio: o total do período dividido pelos meses dele.

    A mesma em todos os meses, a partir do primeiro com dados (antes dele, zero: não
    havia histórico). Assim a soma das médias é o total das receitas, e o economizado
    somado mês a mês pela média bate com o das receitas do mês. Os centavos do
    arredondamento ficam no último mês, para a soma ser exata.
    """
    # by_month pode trazer meses depois do período (parcelas futuras): ficam de fora
    first = min((k for k in by_month if k <= keys[-1]), default=keys[-1])
    with_data = [k for k in keys if k >= first]
    total = round(sum(r["income"] for k, r in by_month.items() if k in with_data), 2)
    each = round(total / len(with_data), 2)
    avg = {k: (each if k in with_data else 0) for k in keys}
    avg[keys[-1]] = round(total - each * (len(with_data) - 1), 2)
    return avg


def _net_worth_by_month(conn: sqlite3.Connection, profile: str, series: list[dict], by_month: dict,
                        net_worth_now: float) -> None:
    """Preenche `net_worth` e `net_worth_estimated` em cada mês da série (ver wealth)."""
    now = date.today().strftime("%Y-%m")
    first = series[0]["month"]
    snaps = {r["month"]: r["total"] for r in conn.execute(
        """SELECT substr(day, 1, 7) AS month, total FROM snapshots s
           WHERE profile = ? AND day >= ? AND day = (
               SELECT MAX(day) FROM snapshots s2
               WHERE s2.profile = s.profile AND substr(s2.day, 1, 7) = substr(s.day, 1, 7))""",
        (profile, f"{first}-01"))}
    values = {}
    # de hoje para trás; meses depois do atual só teriam parcelas futuras do cartão
    month, running = now, None
    while month >= first:
        if month == now:
            value, estimated = net_worth_now, False
        elif month in snaps:
            value, estimated = snaps[month], False
        else:
            value, estimated = running, True
        values[month] = (value, estimated)
        r = by_month.get(month)
        change = (r["income"] - r["expenses"] - r["extraordinary"]) if r else 0
        running = value - change
        month = _add_months(month, -1)
    for s in series:
        value, estimated = values.get(s["month"], (None, True))
        s["net_worth"] = round(value, 2) if value is not None else None
        s["net_worth_estimated"] = estimated


def categories(conn: sqlite3.Connection, profile: str) -> dict:
    """Categorias com ao menos uma transação no perfil (a efetiva: a sua regra ou a da
    Pluggy), para escolher uma. As que não têm transação ficam de fora. `income` e
    `expense`: as que têm ao menos uma entrada ou uma saída (pelo `flow`), para a escolha
    mostrar só as do mesmo sentido da transação."""
    rows = conn.execute(
        f"""SELECT {CATEGORY_SQL} AS c, MAX({FLOW_SQL} > 0) AS has_in, MAX({FLOW_SQL} < 0) AS has_out
            {_USER_TX} AND {CATEGORY_SQL} IS NOT NULL GROUP BY c ORDER BY c""",
        (profile,),
    ).fetchall()
    return {
        "categories": [r["c"] for r in rows],
        "income": [r["c"] for r in rows if r["has_in"]],
        "expense": [r["c"] for r in rows if r["has_out"]],
    }


def transactions(conn: sqlite3.Connection, profile: str, month: str) -> list[dict]:
    return _transaction_rows(conn, profile, "substr(t.date, 1, 7) = ?", (month,))


def _transaction_rows(conn: sqlite3.Connection, profile: str, where: str, params: tuple) -> list[dict]:
    rows = conn.execute(
        f"""SELECT t.id, t.date, t.description, t.amount, {FLOW_SQL} AS flow, t.type,
                   {CATEGORY_SQL} AS category, t.category AS pluggy_category, t.status,
                   a.name AS account_name, a.type AS account_type, t.card_number,
                   CASE WHEN EXISTS (SELECT 1 FROM category_rules r WHERE r.kind = 'transaction'
                                     AND r.match = t.id AND r.profile = i.profile) THEN 'manual'
                        WHEN t.user_category IS NOT NULL THEN 'rule' ELSE 'pluggy' END AS category_source,
                   {_IS_EXTRAORDINARY} AS extraordinary,
                   t.id LIKE 'ofx-%' AS provisional,
                   CASE WHEN {_IS_EXTRAORDINARY} THEN 'extraordinary'
                        WHEN {_IS_INTERNAL} THEN 'internal'
                        WHEN {_IS_OWN_TRANSFER} THEN 'transfer'
                        WHEN {_IS_INVESTMENT} THEN 'investment' END AS kind
            {_USER_TX} AND {where}
            ORDER BY t.date DESC""",
        (profile, *params),
    ).fetchall()
    # kind: 'extraordinary', 'transfer' (entre suas contas), 'internal' (pagamento de
    # fatura) e 'investment' ficam fora dos totais da visão mensal
    # provisional: lançamento da fatura importada em arquivo que a Pluggy ainda não trouxe (statements.py)
    return [{**dict(r), "extraordinary": bool(r["extraordinary"]), "provisional": bool(r["provisional"])} for r in rows]


def transaction_detail(conn: sqlite3.Connection, profile: str, tx_id: str) -> dict | None:
    """Uma transação com tudo o que se sabe dela, para o modal de detalhes.

    Além dos campos da lista: o JSON completo da Pluggy (`raw`: horário, PIX, cartão,
    estabelecimento...), a conexão, a regra sua que deu a categoria (`rule`) e a outra
    ponta da transferência ou do pagamento de fatura (`pair`).
    """
    from .rules import applied_rule  # rules importa este módulo

    found = _transaction_rows(conn, profile, "t.id = ?", (tx_id,))
    if not found:
        return None
    tx = found[0]
    extra = conn.execute(
        """SELECT t.raw, t.transfer_pair, t.synced_at, i.connector_name, a.number AS account_number
           FROM transactions t JOIN accounts a ON a.id = t.account_id JOIN items i ON i.id = a.item_id
           WHERE t.id = ?""",
        (tx_id,),
    ).fetchone()
    tx.update(raw=json.loads(extra["raw"] or "{}"), connector_name=extra["connector_name"],
              account_number=extra["account_number"], synced_at=extra["synced_at"])
    tx["rule"] = applied_rule(conn, profile, tx_id) if tx["category_source"] != "pluggy" else None
    pair = extra["transfer_pair"] and _transaction_rows(conn, profile, "t.id = ?", (extra["transfer_pair"],))
    tx["pair"] = {k: pair[0][k] for k in ("id", "date", "description", "flow", "account_name", "account_type",
                                           "card_number")} if pair else None
    tx["installments"] = _installments(conn, tx["raw"])
    return tx


def _installments(conn: sqlite3.Connection, raw: dict) -> dict | None:
    """Compra parcelada no cartão: valor total e quantas parcelas estão no banco.

    A Pluggy não manda o total (`totalAmount` vem vazio). As parcelas da mesma compra
    têm o mesmo cartão, a mesma data da compra (com milissegundos) e o mesmo número de
    parcelas. Com todas aqui, o total é a soma; faltando alguma (as de antes do
    histórico), é estimado como parcela × quantidade.
    """
    meta = raw.get("creditCardMetadata") or {}
    count, purchase = meta.get("totalInstallments"), meta.get("purchaseDate")
    if not (isinstance(count, int) and count > 1 and purchase):
        return None
    by_number = {}
    for r in conn.execute(
        """SELECT json_extract(raw, '$.creditCardMetadata.installmentNumber') AS n, amount FROM transactions
           WHERE account_id = ? AND json_extract(raw, '$.creditCardMetadata.purchaseDate') = ?
             AND json_extract(raw, '$.creditCardMetadata.totalInstallments') = ?""",
        (raw.get("accountId"), purchase, count),
    ):
        by_number[r["n"]] = abs(r["amount"])
    exact = len(by_number) == count
    total = sum(by_number.values()) if exact else abs(raw.get("amount") or 0) * count
    if meta.get("totalAmount"):  # se um dia a Pluggy mandar, vale o dela
        total, exact = abs(meta["totalAmount"]), True
    return {"count": count, "known": len(by_number), "total": round(total, 2), "exact": exact}
