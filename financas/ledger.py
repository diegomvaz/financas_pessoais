"""Extrato diário: conferência dos saldos e das movimentações da Pluggy, dia a dia.

A Pluggy só informa o saldo de agora de cada conta e investimento. A cada sync, o app
grava esse saldo na tabela `balances` (save_balances), no dia da última atualização da
conexão na Pluggy (Brasília). Com isso, para cada conta corrente:

- saldo esperado no fim de um dia = o primeiro saldo gravado (a âncora), menos as
  transações que a Pluggy já tinha quando o informou, mais todas as transações datadas
  até esse dia. Antes da âncora, é estimado: não há saldo informado para comparar;
- em cada saldo gravado, a conferência compara o informado com a âncora mais as
  transações que a Pluggy recebeu entre as duas atualizações (pelo `createdAt`), e não
  pela data: o banco data o que é do fim de semana no próximo dia útil, e o saldo de
  domingo já inclui o lançamento de segunda. A diferença nova (a desta gravação menos a
  da anterior) aponta transação faltando, sobrando ou com valor errado entre as duas.

E cruzamentos que valem para todo o histórico (alerts):

- investimento × conta (match_investments): cada aplicação, resgate ou rendimento
  deveria ter a transação na conta. Em etapas, da mais exata para a mais aproximada:
  mesmo valor líquido até 3 dias; vários movimentos do mesmo investimento e dia numa
  transação só (a soma); duas transações do mesmo banco que somam o movimento (o
  resgate bruto e o imposto); valor até 3% diferente no mesmo banco até 5 dias (custos,
  liquidação em D+n); a soma do dia no mesmo banco. Um resgate e uma aplicação no mesmo
  banco e dia que se compensam são reaplicação e não passam pela conta. E o contrário:
  transação de investimento na conta sem o movimento;
- transferência para você mesmo (mesmo CPF/CNPJ dos dois lados ou categoria de
  transferência entre contas suas) sem a outra ponta nas contas conectadas;
- pagamento de fatura na conta sem o pagamento recebido no cartão, e vice-versa;
- investimento: a variação do saldo entre duas gravações menos aplicações mais
  resgates é o rendimento do período; negativo num CDB, ou grande demais, é estranho.
"""
import json
import sqlite3
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from . import db
from .reports import EXCLUDED_CATEGORIES, INVESTMENT_CATEGORIES, MOVEMENT_TYPES, available_months
from .transfers import same_person

DAYS_APART = 3            # cruzamento investimento × conta, valor exato
DAYS_SETTLE = 5           # ... no mesmo banco, valor aproximado (liquidação em D+n)
APPROX = 0.03             # diferença de valor aceita no casamento aproximado
ROUNDING = 0.02           # diferença que não vira aviso
CREATED_MARGIN = timedelta(minutes=5)  # transações criadas junto com a atualização da conexão
TAX_CATEGORIES = ("Taxes on investments",)
MIN_AMOUNT = 1.0          # movimentos menores (o Nubank abre e resgata CDBs de R$ 0,01) ficam de fora
CENT = 0.01
YIELD_LIMIT = 0.05        # variação de mais de 5% entre duas gravações sem movimento que explique
OWN_TRANSFER_CATEGORIES = ("Same person transfer",)


def _today() -> date:
    return (datetime.now(timezone.utc) - db.BRASILIA).date()


def _brasilia_day(iso: str | None) -> str | None:
    if not iso:
        return None
    return (db._parse(iso) - db.BRASILIA).date().isoformat()


# --- gravação dos saldos ------------------------------------------------------------

def save_balances(conn: sqlite3.Connection, profile_id: str) -> int:
    """Grava o saldo de agora de cada conta e investimento do perfil, no dia da última
    atualização da conexão na Pluggy. A última do dia vale. Devolve quantos gravou."""
    ts = db.now()
    today = _today().isoformat()
    rows = []
    for r in conn.execute(
        """SELECT 'account' AS kind, a.id, a.balance, i.updated_at FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? AND a.balance IS NOT NULL
           UNION ALL
           SELECT 'investment', v.id, v.balance, i.updated_at FROM investments v JOIN items i ON i.id = v.item_id
           WHERE i.profile = ? AND v.balance IS NOT NULL AND (v.status IS NULL OR v.status != 'TOTAL_WITHDRAWAL' OR v.balance != 0)""",
        (profile_id, profile_id),
    ):
        day = min(_brasilia_day(r["updated_at"]) or today, today)
        rows.append((profile_id, r["kind"], r["id"], day, round(r["balance"], 2), r["updated_at"], ts))
    conn.executemany(
        """INSERT OR REPLACE INTO balances (profile, kind, ref_id, day, balance, observed_at, taken_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""", rows)
    return len(rows)


# --- leitura -----------------------------------------------------------------------

def _month_days(month: str, today: date) -> list[str]:
    first = date.fromisoformat(f"{month}-01")
    nxt = date(first.year + first.month // 12, first.month % 12 + 1, 1)
    last = min(nxt - timedelta(days=1), today)
    return [(first + timedelta(days=i)).isoformat() for i in range((last - first).days + 1)]


def _shift(day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def _days_apart(a: str, b: str) -> int:
    return abs((date.fromisoformat(a) - date.fromisoformat(b)).days)


def _bank_transactions(conn, profile_id):
    rows = []
    for r in conn.execute(
        """SELECT t.id, t.account_id, t.date, t.description, t.amount, t.status, t.transfer_pair,
                  COALESCE(json_extract(t.raw, '$.createdAt'), t.synced_at) AS created,
                  COALESCE(t.user_category, t.category) AS category, json_extract(t.raw, '$.paymentData') AS pd,
                  p.account_id AS pair_account, pa.type AS pair_type, pa.name AS pair_name
           FROM transactions t JOIN accounts a ON a.id = t.account_id JOIN items i ON i.id = a.item_id
           LEFT JOIN transactions p ON p.id = t.transfer_pair LEFT JOIN accounts pa ON pa.id = p.account_id
           WHERE i.profile = ? AND a.type = 'BANK'""",
        (profile_id,),
    ):
        row = dict(r)
        row["day"] = _brasilia_day(row.pop("date"))
        row["same_person"] = same_person(json.loads(row.pop("pd") or "null"))
        rows.append(row)
    return rows


def _movements(conn, profile_id):
    """Movimentos dos investimentos (as mesmas regras de reports.investment_movements):
    `flow` com o sinal da conta (aplicação sai, −), `gross` com o efeito no saldo do
    investimento (aplicação +, resgate −, rendimento pago não muda o saldo)."""
    rows = []
    for r in conn.execute(
        """SELECT m.id, m.investment_id, m.item_id, m.date, m.type, m.description, m.amount, m.net_amount,
                  json_extract(m.raw, '$.movementType') AS movement_type, v.name
           FROM investment_transactions m JOIN items i ON i.id = m.item_id
           LEFT JOIN investments v ON v.id = m.investment_id
           WHERE i.profile = ?""",
        (profile_id,),
    ):
        kind = r["type"]
        if kind == "SELL" and "rendimento" in (r["description"] or "").lower():
            kind = "INTEREST"
        net = r["net_amount"] if r["net_amount"] is not None else r["amount"]
        gross = r["amount"] if r["amount"] is not None else net
        if abs(net or 0) < MIN_AMOUNT:
            continue
        out = kind in ("BUY", "TAX") or (kind == "TRANSFER" and r["movement_type"] == "CREDIT")
        effect = 0.0 if kind == "INTEREST" else (abs(gross) if kind == "BUY" else -abs(gross))
        rows.append({"id": r["id"], "investment_id": r["investment_id"], "item_id": r["item_id"],
                     "day": r["date"][:10],  # data sem horário (meia-noite UTC)
                     "type": kind, "label": MOVEMENT_TYPES.get(kind, kind or "—"), "name": r["name"],
                     "flow": round(-abs(net) if out else abs(net), 2), "gross": round(effect, 2)})
    return rows


def _pick(options, day, item_id):
    return min(options, key=lambda t: (t["item_id"] != item_id, t["category"] not in INVESTMENT_CATEGORIES,
                                       _days_apart(t["day"], day)))


def match_investments(movements: list[dict], bank: list[dict]) -> tuple[dict, set]:
    """Casa os movimentos dos investimentos com transações das contas.

    Devolve {id do movimento: {"tx": [ids das transações], "diff": conta − movimento,
    "kind": "account" ou "reinvest"}} e o conjunto das transações casadas. Etapas
    na docstring do módulo; sempre preferindo a conta do mesmo banco, a categoria de
    investimento e a data mais próxima.
    """
    candidates = [t for t in bank if t["transfer_pair"] is None and abs(t["amount"]) >= MIN_AMOUNT]
    related = INVESTMENT_CATEGORIES + TAX_CATEGORIES
    used, matched = set(), {}

    def free(t):
        return t["id"] not in used

    def link(ms, txs, kind="account"):
        diff = round(sum(t["amount"] for t in txs) - sum(m["flow"] for m in ms), 2)
        for m in ms:
            matched[m["id"]] = {"tx": [t["id"] for t in txs], "diff": diff, "kind": kind}
        used.update(t["id"] for t in txs)

    def exact(amount, day, item_id):
        options = [t for t in candidates if free(t) and abs(t["amount"] - amount) < 0.005
                   and _days_apart(t["day"], day) <= DAYS_APART]
        return _pick(options, day, item_id) if options else None

    def groups():
        g = defaultdict(list)
        for m in movements:
            if m["id"] not in matched:
                g[(m["investment_id"], m["day"], m["flow"] > 0)].append(m)
        return g

    # 1. vários movimentos do mesmo investimento, dia e sentido numa transação só
    for ms in groups().values():
        if len(ms) > 1 and (t := exact(sum(m["flow"] for m in ms), ms[0]["day"], ms[0]["item_id"])):
            link(ms, [t])
    # 2. cada movimento, valor exato
    for m in sorted(movements, key=lambda m: m["day"]):
        if m["id"] not in matched and (t := exact(m["flow"], m["day"], m["item_id"])):
            link([m], [t])
    # 3. duas transações do mesmo banco que somam o movimento (resgate bruto e imposto)
    for m in movements:
        if m["id"] in matched:
            continue
        near = [t for t in candidates if free(t) and t["item_id"] == m["item_id"] and t["category"] in related
                and _days_apart(t["day"], m["day"]) <= DAYS_SETTLE]
        pair = next(((a, b) for i, a in enumerate(near) for b in near[i + 1:]
                     if a["day"] == b["day"] and abs(a["amount"] + b["amount"] - m["flow"]) < 0.005), None)
        if pair:
            link([m], list(pair))
    # 4. a soma do dia: os movimentos de um banco num dia e sentido × as transações de
    # investimento do mesmo banco, sentido e dia (ex.: quatro resgates, dois créditos)
    by_bank = defaultdict(list)
    for m in movements:
        if m["id"] not in matched:
            by_bank[(m["item_id"], m["day"], m["flow"] > 0)].append(m)
    for (item_id, day, incoming), ms in by_bank.items():
        txs = [t for t in candidates if free(t) and t["item_id"] == item_id and t["day"] == day
               and t["category"] in INVESTMENT_CATEGORIES and (t["amount"] > 0) == incoming]
        total = sum(m["flow"] for m in ms)
        if txs and abs(sum(t["amount"] for t in txs) - total) <= max(1.0, 0.005 * abs(total)):
            link(ms, txs)
    # 5. valor aproximado, no mesmo banco e sentido, transação de investimento. Os pares
    # são escolhidos do melhor para o pior (menor diferença relativa, depois de datas)
    pairs = []
    for m in movements:
        if m["id"] in matched:
            continue
        tolerance = max(1.0, APPROX * abs(m["flow"]))
        for t in candidates:
            if (free(t) and t["item_id"] == m["item_id"] and t["category"] in INVESTMENT_CATEGORIES
                    and (t["amount"] > 0) == (m["flow"] > 0) and abs(t["amount"] - m["flow"]) <= tolerance
                    and _days_apart(t["day"], m["day"]) <= DAYS_SETTLE):
                pairs.append((abs(t["amount"] - m["flow"]) / abs(m["flow"]), _days_apart(t["day"], m["day"]), m, t))
    for _, _, m, t in sorted(pairs, key=lambda p: p[:2]):
        if m["id"] not in matched and free(t):
            link([m], [t])
    # 6. reaplicação: resgate e aplicação no mesmo banco e dia que se compensam
    by_day = defaultdict(list)
    for m in movements:
        if m["id"] not in matched:
            by_day[(m["item_id"], m["day"])].append(m)
    for ms in by_day.values():
        ins, outs = [m for m in ms if m["flow"] > 0], [m for m in ms if m["flow"] < 0]
        if ins and outs:
            net = sum(m["flow"] for m in ms)
            if abs(net) <= max(1.0, APPROX * max(sum(m["flow"] for m in ins), -sum(m["flow"] for m in outs))):
                link(ms, [], "reinvest")
    return matched, used


def _balances(conn, profile_id, kind):
    obs = defaultdict(list)
    for r in conn.execute("SELECT ref_id, day, balance, observed_at FROM balances WHERE profile = ? AND kind = ? ORDER BY day",
                          (profile_id, kind)):
        obs[r["ref_id"]].append((r["day"], r["balance"], r["observed_at"]))
    return obs


def _known_at(observed_at: str | None, day: str) -> datetime:
    """Até quando a Pluggy já tinha recebido as transações incluídas num saldo informado."""
    if observed_at:
        return db._parse(observed_at) + CREATED_MARGIN
    return datetime.fromisoformat(f"{day}T23:59:59-03:00")


def _balance_day_limit(day: str) -> str:
    """Até que data o saldo informado num dia inclui as transações já criadas: no fim de
    semana, o banco já desconta o que data no próximo dia útil (o débito de segunda está
    no saldo de domingo); um agendado para depois ainda não (feriados não contam)."""
    d = date.fromisoformat(day)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d.isoformat()


def _account_days(txs: list[dict], obs: list[tuple], days: list[str]) -> dict:
    """Saldo esperado de uma conta em cada dia do mês, e a conferência com o informado.

    `obs`: os saldos gravados (dia, saldo, quando a Pluggy atualizou), do mais antigo ao
    mais novo; o primeiro é a âncora. Sem nenhum, não há como saber o saldo (None)."""
    if not obs:
        return None
    for t in txs:
        t["_created"] = db._parse(t["created"]) if t.get("created") else None

    def known(o):  # soma das transações que a Pluggy já tinha e que já estão num saldo informado
        limit, last_day = _known_at(o[2], o[0]), _balance_day_limit(o[0])
        return sum(t["amount"] for t in txs
                   if (t["_created"] is None or t["_created"] <= limit) and t["day"] <= last_day)

    anchor_day, anchor = obs[0][0], obs[0][1]
    base = anchor - known(obs[0])  # o saldo "antes" de todas as transações que estão aqui

    def expected(day: str) -> float:
        return base + sum(t["amount"] for t in txs if t["day"] <= day)

    # Em cada gravação: informado − esperado pelas transações que a Pluggy já tinha, e a
    # diferença nova em relação à gravação anterior. `ahead`: o que o saldo informado já
    # incluía de transações datadas depois do dia (ou deixava de fora de antes)
    checks, previous = {}, 0.0
    for o in obs:
        day, reported = o[0], o[1]
        at_obs = base + known(o)
        diff = round(reported - at_obs, 2) + 0.0  # + 0.0: sem "-0.0"
        checks[day] = {"reported": reported, "diff": diff, "new_diff": round(diff - previous, 2) + 0.0,
                       "ahead": round(at_obs - expected(day), 2) + 0.0,
                       "reference": day == anchor_day}  # a âncora: bate por construção, não confere nada
        previous = diff
    result = {"anchor": anchor_day, "opening": round(expected(_shift(days[0], -1)), 2), "days": {}}
    for day in days:
        flows = [t["amount"] for t in txs if t["day"] == day]
        result["days"][day] = {
            "inflow": round(sum(v for v in flows if v > 0), 2),
            "outflow": round(-sum(v for v in flows if v < 0), 2),
            "expected": round(expected(day), 2),
            "estimated": day < anchor_day,
            **(checks.get(day) or {"reported": None, "diff": None, "new_diff": None, "ahead": None, "reference": False}),
        }
    return result


def _investment_day(moves: list[dict], obs: list[tuple], day: str, cdb: bool) -> dict | None:
    """Saldo do investimento no fim do dia calculado pelos movimentos: a gravação anterior
    (de antes do dia) mais o efeito dos movimentos desde então. Antes da primeira gravação,
    ela menos os movimentos até lá (estimado, sem o rendimento). No dia com saldo gravado,
    a diferença informado − calculado é o rendimento desde a gravação anterior;
    `unexplained` quando foge do esperado (o mesmo critério do alerta de rendimento)."""
    if not obs:
        return None
    prev = [o for o in obs if o[0] < day]
    if prev:
        base_day, base = prev[-1]
        expected = base + sum(m["gross"] for m in moves if base_day < m["day"] <= day)
    else:
        first_day, first = obs[0]
        expected = first - sum(m["gross"] for m in moves if day < m["day"] <= first_day)
    reported = next((b for d, b in obs if d == day), None)
    diff = round(reported - expected, 2) + 0.0 if reported is not None and prev else None
    unexplained = diff is not None and prev[-1][1] > 0 and (
        (cdb and diff < -CENT) or abs(diff) > YIELD_LIMIT * prev[-1][1])
    return {"expected": round(expected, 2) + 0.0, "estimated": not prev and day < obs[0][0],
            "reported": reported, "diff": diff, "unexplained": unexplained,
            "reference": reported is not None and not prev}  # a 1ª gravação: o calculado parte dela


def daily_ledger(conn: sqlite3.Connection, profile_id: str, month: str, today: date | None = None) -> dict:
    """O extrato diário de um mês (AAAA-MM): contas, investimentos, para onde o dinheiro
    foi e os alertas. Dias depois de hoje ficam de fora."""
    today = today or _today()
    days = _month_days(month, today)
    if not days:
        raise ValueError("Mês no futuro")
    start, end = days[0], days[-1]

    accounts = [dict(r) for r in conn.execute(
        """SELECT a.id, a.name, a.type, a.balance, i.connector_name FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? ORDER BY a.type DESC, a.name""", (profile_id,))]
    names = {a["id"]: a["name"] for a in accounts}
    bank_accounts = [a for a in accounts if a["type"] == "BANK"]
    bank = _bank_transactions(conn, profile_id)
    item_of = {r["id"]: r["item_id"] for r in conn.execute(
        "SELECT a.id, a.item_id FROM accounts a JOIN items i ON i.id = a.item_id WHERE i.profile = ?", (profile_id,))}
    for t in bank:
        t["item_id"] = item_of.get(t["account_id"])
    movements = _movements(conn, profile_id)
    investments = {r["id"]: dict(r) for r in conn.execute(
        """SELECT v.id, v.name, v.type, v.subtype, v.balance, v.status, v.item_id FROM investments v
           JOIN items i ON i.id = v.item_id WHERE i.profile = ?""", (profile_id,))}

    # Cruzamento investimento × conta numa janela em volta do mês
    lo, hi = _shift(start, -DAYS_APART - 2), _shift(end, DAYS_APART + 2)
    window_moves = [m for m in movements if lo <= m["day"] <= hi]
    window_bank = [t for t in bank if lo <= t["day"] <= hi]
    matched, used = match_investments(window_moves, window_bank)
    bank_by_id = {t["id"]: t for t in bank}
    in_month = lambda d: start <= d <= end  # noqa: E731

    alerts = []

    def alert(day, kind, severity, message, amount=None, account_id=None, ref=None):
        alerts.append({"day": day, "kind": kind, "severity": severity, "message": message,
                       "amount": None if amount is None else round(amount, 2),
                       "account": names.get(account_id), "ref": ref})

    # Contas: saldo esperado × informado
    account_obs = _balances(conn, profile_id, "account")
    account_rows, account_days = [], {}
    for a in bank_accounts:
        txs = [t for t in bank if t["account_id"] == a["id"]]
        calc = _account_days(txs, account_obs.get(a["id"], []), days)
        month_txs = [t for t in txs if in_month(t["day"])]
        reported = [(o[0], o[1]) for o in account_obs.get(a["id"], []) if in_month(o[0])]
        row = {"id": a["id"], "name": a["name"], "institution": a["connector_name"],
               "inflow": round(sum(t["amount"] for t in month_txs if t["amount"] > 0), 2),
               "outflow": round(-sum(t["amount"] for t in month_txs if t["amount"] < 0), 2),
               "opening": calc and calc["opening"], "closing": calc and calc["days"][end]["expected"],
               "estimated": bool(calc) and calc["days"][end]["estimated"],
               "reported": reported[-1][1] if reported else None, "reported_day": reported[-1][0] if reported else None,
               "observations": len(reported), "reported_diff": None, "reference": False}
        if calc:
            row["opening_estimated"] = _shift(start, -1) < calc["anchor"]
            account_days[a["id"]] = calc["days"]
            if reported:
                row["reported_diff"] = calc["days"][reported[-1][0]]["diff"]
                row["reference"] = calc["days"][reported[-1][0]]["reference"]
            for day in days:
                c = calc["days"][day]
                if c["new_diff"] and abs(c["new_diff"]) >= CENT:
                    alert(day, "balance", "error",
                          "Saldo informado pela Pluggy diferente do esperado pelas transações: falta, sobra ou "
                          "tem valor errado alguma transação desde a gravação anterior (se a diferença sumir na "
                          "seguinte, foi só o horário da atualização)", c["new_diff"], a["id"])
        account_rows.append(row)

    # Investimentos: movimentos, saldos gravados e rendimento entre gravações
    inv_obs = _balances(conn, profile_id, "investment")
    inv_rows, inv_days = [], defaultdict(list)
    ids = {m["investment_id"] for m in movements if in_month(m["day"])} | {
        i for i, o in inv_obs.items() if any(in_month(x[0]) for x in o)}
    for inv_id in ids:
        info = investments.get(inv_id) or {}
        moves = [m for m in movements if m["investment_id"] == inv_id]
        obs = [(o[0], o[1]) for o in inv_obs.get(inv_id, [])]
        cdb = info.get("type") == "FIXED_INCOME" and info.get("subtype") != "TREASURY"
        name = info.get("name") or (moves[0]["name"] if moves else None)
        month_moves = [m for m in moves if in_month(m["day"])]
        month_obs = [(d, b) for d, b in obs if in_month(d)]
        calc = {day: _investment_day(moves, obs, day, cdb) for day in days}
        for day in days:
            c = calc[day]
            if c and c["unexplained"]:
                alert(day, "yield", "warning",
                      f"{name or 'Investimento'}: o saldo variou {c['diff']:+.2f} além das aplicações e "
                      "resgates desde a gravação anterior. Pode faltar um movimento", c["diff"])
            day_moves = [m for m in month_moves if m["day"] == day]
            if day_moves or (c and c["reported"] is not None):
                inv_days[day].append({"id": inv_id, "name": info.get("name") or (day_moves[0]["name"] if day_moves else name),
                                      "movements": [{k: m[k] for k in ("id", "type", "label", "flow")} for m in day_moves],
                                      **(c or {"expected": None, "estimated": False, "reported": None, "diff": None,
                                               "unexplained": False, "reference": False})})
        opening = _investment_day(moves, obs, _shift(start, -1), cdb)
        diffs = [c["diff"] for c in calc.values() if c and c["diff"] is not None]
        last = calc[month_obs[-1][0]] if month_obs else None
        inv_rows.append({"id": inv_id, "name": name,
                         "type": info.get("type"), "subtype": info.get("subtype"), "status": info.get("status"),
                         "opening": opening and opening["expected"], "opening_estimated": bool(opening and opening["estimated"]),
                         "closing": calc[end] and calc[end]["expected"],
                         "applied": round(-sum(m["flow"] for m in month_moves if m["flow"] < 0), 2),
                         "withdrawn": round(sum(m["flow"] for m in month_moves if m["flow"] > 0), 2),
                         "income": round(sum(diffs), 2) if diffs else None,
                         "reported": month_obs[-1][1] if month_obs else None,
                         "reported_day": month_obs[-1][0] if month_obs else None,
                         "reported_diff": last and last["diff"], "reference": bool(last and last["reference"]), "unexplained": any(c and c["unexplained"] for c in calc.values()),
                         "observations": len(month_obs)})
    inv_rows.sort(key=lambda r: -(r["reported"] or 0) - r["applied"] - r["withdrawn"])

    # Cruzamentos
    diffs_seen = set()
    for m in window_moves:
        if not in_month(m["day"]):
            continue
        link = matched.get(m["id"])
        if link is None:
            alert(m["day"], "investment_without_account", "error",
                  f"{m['label']} em {m['name'] or 'investimento'} sem a transação correspondente nas contas conectadas "
                  f"(nem de valor parecido, até {DAYS_SETTLE} dias)", m["flow"], ref=m["id"])
        elif link["kind"] == "account" and abs(link["diff"]) > ROUNDING and tuple(link["tx"]) not in diffs_seen:
            diffs_seen.add(tuple(link["tx"]))
            tx = bank_by_id[link["tx"][0]]
            alert(m["day"], "investment_amount_diff", "warning",
                  f"{m['label']} em {m['name'] or 'investimento'}: o valor que entrou ou saiu da conta ({tx['day']}) "
                  "difere do informado no investimento (custos, imposto ou valor errado na Pluggy)",
                  link["diff"], tx["account_id"], m["id"])
    for t in window_bank:
        if not in_month(t["day"]) or t["id"] in used:
            continue
        if t["category"] in INVESTMENT_CATEGORIES and t["transfer_pair"] is None and abs(t["amount"]) >= MIN_AMOUNT:
            alert(t["day"], "account_without_investment", "warning",
                  f"Transação de investimento na conta sem o movimento nos investimentos conectados: {t['description']}",
                  t["amount"], t["account_id"], t["id"])
        elif t["transfer_pair"] is None and (t["same_person"] or t["category"] in OWN_TRANSFER_CATEGORIES):
            alert(t["day"], "own_transfer", "warning",
                  f"Transferência entre contas suas sem a outra ponta nas contas conectadas: {t['description']}",
                  t["amount"], t["account_id"], t["id"])
        elif t["transfer_pair"] is None and t["category"] in EXCLUDED_CATEGORIES:
            alert(t["day"], "bill_without_card", "warning",
                  f"Pagamento de fatura sem o pagamento recebido num cartão conectado: {t['description']}",
                  t["amount"], t["account_id"], t["id"])
    for r in conn.execute(
        """SELECT t.id, t.account_id, t.date, t.description, t.amount FROM transactions t
           JOIN accounts a ON a.id = t.account_id JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? AND a.type = 'CREDIT' AND t.transfer_pair IS NULL
             AND COALESCE(t.user_category, t.category) IN ({})""".format(", ".join("?" * len(EXCLUDED_CATEGORIES))),
        (profile_id, *EXCLUDED_CATEGORIES),
    ):
        day = _brasilia_day(r["date"])
        if in_month(day):
            alert(day, "card_without_account", "warning",
                  f"Pagamento recebido no cartão sem a saída numa conta conectada: {r['description']}",
                  abs(r["amount"]), r["account_id"], r["id"])

    # Para onde o dinheiro foi, dia a dia (pela ponta da conta)
    flows = defaultdict(list)
    moves_by_tx = defaultdict(list)
    reinvested = defaultdict(list)
    for m in window_moves:
        link = matched.get(m["id"])
        if link and link["kind"] == "reinvest":
            reinvested[(m["item_id"], m["day"])].append(m)
        elif link:
            for tx_id in link["tx"]:
                moves_by_tx[tx_id].append(m)
    for (_, day), ms in reinvested.items():
        if in_month(day):
            source = next((m["name"] for m in ms if m["flow"] > 0), None) or "Investimento"
            target = next((m["name"] for m in ms if m["flow"] < 0), None) or "Investimento"
            flows[day].append({"kind": "reinvest", "from": source, "to": target,
                               "amount": round(-sum(m["flow"] for m in ms if m["flow"] < 0), 2)})
    for t in bank:
        if not in_month(t["day"]):
            continue
        name = names.get(t["account_id"])
        if t["id"] in moves_by_tx:
            inv = moves_by_tx[t["id"]][0]["name"] or "Investimento"
            flows[t["day"]].append({"kind": "investment", "from": name if t["amount"] < 0 else inv,
                                    "to": inv if t["amount"] < 0 else name, "amount": abs(t["amount"])})
        elif t["transfer_pair"] and t["pair_type"] == "CREDIT":
            flows[t["day"]].append({"kind": "card", "from": name, "to": t["pair_name"], "amount": abs(t["amount"])})
        elif t["transfer_pair"] and t["amount"] < 0:  # entre contas: uma vez, pela saída
            flows[t["day"]].append({"kind": "transfer", "from": name, "to": t["pair_name"], "amount": -t["amount"]})
        elif not t["transfer_pair"]:
            kind = "income" if t["amount"] > 0 else "expense"
            flows[t["day"]].append({"kind": kind, "from": t["description"] if kind == "income" else name,
                                    "to": name if kind == "income" else t["description"], "amount": abs(t["amount"])})

    # Dias: só os que têm alguma coisa
    alerts.sort(key=lambda a: (a["day"], a["severity"] != "error"))
    result_days = []
    for day in days:
        accs = []
        for a in bank_accounts:
            calc = account_days.get(a["id"], {}).get(day)
            txs = [{k: t[k] for k in ("id", "description", "amount", "category", "status")}
                   | {"kind": _tx_kind(t, matched_tx=t["id"] in used)}
                   for t in bank if t["account_id"] == a["id"] and t["day"] == day]
            if txs or (calc and calc["reported"] is not None):
                accs.append({"id": a["id"], "name": a["name"], **(calc or {}), "transactions": txs})
        day_alerts = [i for i, al in enumerate(alerts) if al["day"] == day]
        if accs or inv_days.get(day) or day_alerts:
            result_days.append({"day": day, "accounts": accs, "investments": inv_days.get(day, []),
                                "flows": flows.get(day, []), "alerts": day_alerts})

    first_obs = conn.execute("SELECT MIN(day) FROM balances WHERE profile = ?", (profile_id,)).fetchone()[0]
    return {"month": month, "months": available_months(conn, profile_id), "start": start, "end": end,
            "recording_since": first_obs, "accounts": account_rows, "investments": inv_rows,
            "days": result_days, "alerts": alerts}


def _tx_kind(t: dict, matched_tx: bool) -> str | None:
    if matched_tx:
        return "investment"
    if t["transfer_pair"]:
        return "card" if t["pair_type"] == "CREDIT" else "transfer"
    return None
