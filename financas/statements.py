"""Faturas de cartão importadas de arquivo (OFX do Nubank) e a conferência com a Pluggy.

A Pluggy demora a trazer os lançamentos do cartão do Nubank (às vezes só quando a
fatura fecha), mas o app do Nubank exporta a fatura, aberta ou fechada, em OFX. Cada
arquivo importado vira uma fatura guardada (tabelas `statements` e `statement_lines`),
identificada pelo cartão e pelo mês do vencimento: o DTEND do OFX, o mesmo mês do
`creditCardMetadata.billForecastDate` da Pluggy. Importar de novo a mesma fatura troca
as linhas dela (a fatura aberta cresce a cada dia).

Cada linha do arquivo é casada com uma transação da Pluggy do mesmo cartão (compare):

- mesmo sentido (gasto ou crédito) e fatura igual ou vizinha;
- parcelas: o mesmo "n/total" (a data não serve: o arquivo põe a parcela no 1º dia
  da fatura e a Pluggy no dia da compra de cada mês);
- demais: até 7 dias de diferença (a Pluggy data algumas cobranças, como a da operadora
  de celular, dias antes do arquivo);
- valor igual ao centavo, ou até 5 centavos de diferença (o IOF da compra
  internacional às vezes difere em 1 centavo), ou qualquer valor quando a descrição é
  praticamente a mesma e a data está a até 3 dias (o valor mudou entre as fontes).

Diferença de até 2 centavos (arredondamento) conta como conferida; acima disso, é
"valor diferente". O valor de cada lado continua aparecendo como veio.

Os pares são escolhidos do melhor para o pior (mesma fatura, valor exato, menor
diferença de valor e de data, descrição mais parecida).

Uma linha sem par e com data depois da última compra que a Pluggy já trouxe desse
cartão (`cutoff`) é algo que a Pluggy ainda não tem: vira uma transação provisória
(id `ofx-...`, status `PROVISIONAL`), que conta nos totais como as outras. Quando a
Pluggy traz a transação, a provisória some no próximo reconcile (a cada sync e a cada
importação), e a categoria escolhida ou a marcação de extraordinário passam para a
transação da Pluggy. Sem par e com data até o `cutoff`, é divergência: aparece na
conferência, mas não vira transação, para nada contar duas vezes.
"""
import difflib
import hashlib
import json
import re
import sqlite3
import unicodedata
from datetime import date, datetime, timezone

from . import db

PROVISIONAL_PREFIX = "ofx-"
PROVISIONAL_STATUS = "PROVISIONAL"
BILL_PAYMENT = "Credit card payment"

DAYS_APART = 7          # diferença máxima de datas (lançamentos que não são parcelas)
DAYS_APART_CHANGED = 3  # ... quando o valor é diferente
CENTS_TOLERANCE = 0.05  # diferença de valor aceita sem olhar a descrição
ROUNDING = 0.02         # diferença de valor que ainda conta como conferida (não é divergência)
SIMILAR = 0.8           # descrição "praticamente a mesma" (difflib, de 0 a 1)


# --- leitura do OFX ---------------------------------------------------------------

def _tag(block: str, name: str) -> str | None:
    # OFX 1.x é SGML: o valor vai até a próxima tag ou o fim da linha, com ou sem </TAG>
    m = re.search(rf"<{name}>([^<\r\n]*)", block, re.I)
    return m.group(1).strip() if m else None


def _ofx_date(value: str | None) -> str:
    if not value or not re.match(r"\d{8}", value):
        raise ValueError(f"data inválida no arquivo: {value!r}")
    return f"{value[:4]}-{value[4:6]}-{value[6:8]}"


# "Loja - Parcela 3/4" (Nubank), "Pix no Crédito - Fulano - 11/12", "Loja 3/4" (Pluggy)
_INSTALLMENT = re.compile(r"(?:\s+-\s+parcela\s+|\s+-\s+|\s+)(\d{1,2})/(\d{1,2})\s*$", re.I)


def split_installment(description: str | None) -> tuple[str, str | None]:
    """Descrição sem o "n/total" do fim, e o "n/total" (None se não é parcela)."""
    text = (description or "").strip()
    m = _INSTALLMENT.search(text)
    if m and 1 <= int(m.group(1)) <= int(m.group(2)) and int(m.group(2)) > 1:
        return text[:m.start()].strip(), f"{int(m.group(1))}/{int(m.group(2))}"
    return text, None


def parse_ofx(text: str) -> dict:
    """Lê a fatura de cartão de um OFX. `bill`: mês do vencimento (o do DTEND).

    Linhas: `amount` com o sinal do arquivo (negativo = gasto), `key` única na fatura.
    O FITID não basta: no Nubank ele se repete entre as parcelas da mesma compra e
    entre a compra internacional e o IOF dela.
    """
    if "<OFX>" not in text.upper():
        raise ValueError("O arquivo não é um OFX")
    m = re.search(r"<CCSTMTRS>(.*?)</CCSTMTRS>", text, re.S | re.I)
    if not m:
        raise ValueError("O arquivo não é a fatura de um cartão de crédito")
    body = m.group(1)
    end = _tag(body, "DTEND")
    if not end:
        raise ValueError("O arquivo não informa o período da fatura (DTEND)")
    start = _tag(body, "DTSTART")
    lines, seen = [], set()
    for block in re.findall(r"<STMTTRN>(.*?)</STMTTRN>", body, re.S | re.I):
        fitid, amount = _tag(block, "FITID"), _tag(block, "TRNAMT")
        if not fitid or amount is None:
            raise ValueError("Lançamento sem FITID ou valor no arquivo")
        description = _tag(block, "MEMO") or _tag(block, "NAME") or ""
        _, installment = split_installment(description)
        key = fitid + (f":{installment}" if installment else "") + (":iof" if description.upper().startswith("IOF") else "")
        unique, n = key, 2
        while unique in seen:
            unique, n = f"{key}:{n}", n + 1
        seen.add(unique)
        lines.append({"key": unique, "fitid": fitid, "type": _tag(block, "TRNTYPE"),
                      "date": _ofx_date(_tag(block, "DTPOSTED")),
                      "amount": round(float(amount.replace(",", ".")), 2),
                      "description": description, "installment": installment})
    return {"bill": _ofx_date(end)[:7], "period_start": _ofx_date(start) if start else None,
            "period_end": _ofx_date(end), "org": _tag(text, "ORG"), "file_account": _tag(body, "ACCTID"),
            "lines": lines}


# --- casamento com a Pluggy -------------------------------------------------------

def _norm(description: str | None) -> str:
    base, _ = split_installment(description)
    base = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "", base)


def _similarity(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return 1.0 if a == b else difflib.SequenceMatcher(None, a, b).ratio()


def _month_index(ym: str) -> int:
    return int(ym[:4]) * 12 + int(ym[5:7])


def _brasilia_day(iso: str) -> str:
    return (db._parse(iso) - db.BRASILIA).date().isoformat()


def _today_brasilia() -> str:
    return (datetime.now(timezone.utc) - db.BRASILIA).date().isoformat()


def _days(a: str, b: str) -> int:
    return abs((date.fromisoformat(a) - date.fromisoformat(b)).days)


def purchase_sign(conn: sqlite3.Connection, account_id: str) -> int:
    """Sinal de uma compra no cartão, pela maioria dos lançamentos (ver reports._CARD_SIGN_JOIN)."""
    pos, neg = conn.execute(
        "SELECT COALESCE(SUM(amount > 0), 0), COALESCE(SUM(amount < 0), 0) FROM transactions WHERE account_id = ?",
        (account_id,)).fetchone()
    return 1 if pos > neg else -1


def _api_rows(conn: sqlite3.Connection, account_id: str) -> list[dict]:
    sign = purchase_sign(conn, account_id)
    rows = []
    for r in conn.execute(
        """SELECT id, date, description, amount, status, COALESCE(user_category, category) AS category, raw
           FROM transactions WHERE account_id = ? AND id NOT LIKE ?""",
        (account_id, PROVISIONAL_PREFIX + "%"),
    ):
        raw = json.loads(r["raw"] or "{}")
        meta = raw.get("creditCardMetadata") or {}
        installment = None
        if isinstance(meta.get("totalInstallments"), int) and meta["totalInstallments"] > 1 and meta.get("installmentNumber"):
            installment = f"{meta['installmentNumber']}/{meta['totalInstallments']}"
        else:
            installment = split_installment(r["description"])[1]
        day = _brasilia_day(r["date"])
        rows.append({"id": r["id"], "date": day, "description": r["description"], "status": r["status"],
                     "category": r["category"], "flow": round(-r["amount"] * sign, 2),
                     "bill": meta.get("billForecastDate") or day[:7], "installment": installment,
                     "norm": _norm(r["description"])})
    return rows


def _score(line: dict, api: dict) -> tuple | None:
    """Quão bem uma linha do arquivo e uma transação da Pluggy se casam (menor é melhor);
    None se não podem ser a mesma."""
    bills_apart = abs(_month_index(line["bill"]) - _month_index(api["bill"]))
    if bills_apart > 1 or (line["amount"] > 0) != (api["flow"] > 0):
        return None
    both_installments = line["installment"] and api["installment"]
    if both_installments and line["installment"] != api["installment"]:
        return None
    days = 0 if both_installments else _days(line["date"], api["date"])
    if days > DAYS_APART:
        return None
    diff = round(abs(abs(line["amount"]) - abs(api["flow"])), 2)
    if diff <= CENTS_TOLERANCE:  # a descrição só desempata (sem o difflib, que é lento)
        return (bills_apart, diff > 0, diff, days, -(line["norm"] == api["norm"]))
    if days > DAYS_APART_CHANGED:
        return None
    similarity = _similarity(line["norm"], api["norm"])
    return (bills_apart, True, diff, days, -similarity) if similarity >= SIMILAR else None


def compare(conn: sqlite3.Connection, account_id: str) -> dict:
    """Casa as linhas de todas as faturas importadas do cartão com as transações da Pluggy.

    Devolve `lines` (cada linha com `match`, a transação da Pluggy ou None, e `status`:
    'ok', 'diff' (valor diferente), 'provisional' ou 'only_file'), `api` (as transações da
    Pluggy, com `matched`) e `cutoff`, a data da última compra que a Pluggy trouxe.
    """
    lines = []
    for r in conn.execute(
        """SELECT l.bill, l.key, l.date, l.amount, l.description, l.installment, s.filename
           FROM statement_lines l JOIN statements s ON s.account_id = l.account_id AND s.bill = l.bill
           WHERE l.account_id = ?""",
        (account_id,),
    ):
        lines.append({**dict(r), "norm": _norm(r["description"])})
    api = _api_rows(conn, account_id)
    bills = {line["bill"] for line in lines}
    near = {_month_index(b) + d for b in bills for d in (-1, 0, 1)}
    candidates = [a for a in api if _month_index(a["bill"]) in near]

    pairs = []
    for i, line in enumerate(lines):
        for j, a in enumerate(candidates):
            score = _score(line, a)
            if score is not None:
                pairs.append((score, i, j))
    pairs.sort()
    used_line, used_api = {}, set()
    for _, i, j in pairs:
        if i not in used_line and j not in used_api:
            used_line[i] = j
            used_api.add(j)

    today = _today_brasilia()
    purchases = [a["date"] for a in api if not a["installment"] and a["date"] <= today]
    cutoff = max(purchases) if purchases else None
    for i, line in enumerate(lines):
        match = candidates[used_line[i]] if i in used_line else None
        line["match"] = match
        if match:
            gap = abs(round(abs(line["amount"]) - abs(match["flow"]), 2))
            line["status"] = "ok" if gap <= ROUNDING else "diff"
            match["matched"] = True
        else:
            line["status"] = "provisional" if cutoff is None or line["date"] > cutoff else "only_file"
    return {"lines": lines, "api": api, "cutoff": cutoff}


# --- transações provisórias --------------------------------------------------------

def provisional_id(account_id: str, bill: str, key: str) -> str:
    return PROVISIONAL_PREFIX + hashlib.sha1(f"{account_id}|{bill}|{key}".encode()).hexdigest()[:24]


def _guess_category(line: dict, api: list[dict]) -> str | None:
    """Categoria da provisória: a da compra mais recente da Pluggy com a mesma descrição."""
    if line["amount"] > 0 and line["description"].lower().startswith("pagamento"):
        return BILL_PAYMENT
    if line["description"].upper().startswith("IOF"):
        same = [a for a in api if (a["description"] or "").upper().startswith("IOF")]
    else:
        same = [a for a in api if a["norm"] == line["norm"]]
    same = [a for a in same if a["category"]]
    return max(same, key=lambda a: a["date"])["category"] if same else None


def _carry_over(conn: sqlite3.Connection, profile_id: str, old_id: str, new_id: str | None) -> None:
    """A categoria escolhida e a marcação de extraordinário da provisória passam para a
    transação da Pluggy que a substitui (se ela ainda não tem as suas)."""
    if new_id:
        conn.execute(
            """UPDATE category_rules SET match = ? WHERE profile = ? AND kind = 'transaction' AND match = ?
                 AND NOT EXISTS (SELECT 1 FROM category_rules WHERE profile = ? AND kind = 'transaction' AND match = ?)""",
            (new_id, profile_id, old_id, profile_id, new_id))
        conn.execute("UPDATE OR IGNORE extraordinary SET transaction_id = ? WHERE profile = ? AND transaction_id = ?",
                     (new_id, profile_id, old_id))
    conn.execute("DELETE FROM category_rules WHERE profile = ? AND kind = 'transaction' AND match = ?", (profile_id, old_id))
    conn.execute("DELETE FROM extraordinary WHERE profile = ? AND transaction_id = ?", (profile_id, old_id))


def reconcile(conn: sqlite3.Connection, profile_id: str) -> int:
    """Cria, atualiza e remove as transações provisórias do perfil. Rode dentro de uma
    transação do banco, antes de transfers.match_transfers e rules.apply_rules.
    Devolve quantas provisórias ficaram."""
    existing = {r["id"]: r["account_id"] for r in conn.execute(
        """SELECT t.id, t.account_id FROM transactions t JOIN accounts a ON a.id = t.account_id
           JOIN items i ON i.id = a.item_id WHERE i.profile = ? AND t.id LIKE ?""",
        (profile_id, PROVISIONAL_PREFIX + "%"))}
    accounts = [r[0] for r in conn.execute(
        """SELECT DISTINCT s.account_id FROM statements s JOIN accounts a ON a.id = s.account_id
           JOIN items i ON i.id = a.item_id WHERE i.profile = ?""", (profile_id,))]
    wanted, replaced_by = {}, {}
    for account_id in accounts:
        result = compare(conn, account_id)
        sign = purchase_sign(conn, account_id)
        for line in result["lines"]:
            tx_id = provisional_id(account_id, line["bill"], line["key"])
            if line["status"] == "provisional":
                wanted[tx_id] = (account_id, line, sign, _guess_category(line, result["api"]))
            elif line["match"]:
                replaced_by[tx_id] = line["match"]["id"]
    for tx_id in existing.keys() - wanted.keys():
        _carry_over(conn, profile_id, tx_id, replaced_by.get(tx_id))
        conn.execute("DELETE FROM transactions WHERE id = ?", (tx_id,))
    ts = db.now()
    rows = []
    for tx_id, (account_id, line, sign, category) in wanted.items():
        amount = round(-line["amount"] * sign, 2)  # na convenção de sinal do cartão
        when = f"{line['date']}T03:00:00.000Z"     # meia-noite de Brasília
        raw = {"id": tx_id, "source": "ofx", "accountId": account_id, "date": when,
               "description": line["description"], "amount": amount, "currencyCode": "BRL",
               "status": PROVISIONAL_STATUS, "category": category,
               "creditCardMetadata": {"billForecastDate": line["bill"]},
               "statement": {"bill": line["bill"], "key": line["key"], "file": line["filename"],
                             "installment": line["installment"], "amount": line["amount"]}}
        rows.append((tx_id, account_id, when, line["description"], amount, "BRL", category,
                     "DEBIT" if line["amount"] < 0 else "CREDIT", PROVISIONAL_STATUS,
                     json.dumps(raw, ensure_ascii=False), ts))
    conn.executemany(
        """INSERT INTO transactions (id, account_id, date, description, amount, currency_code, category,
                                     type, status, raw, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET date=excluded.date, description=excluded.description,
             amount=excluded.amount, category=excluded.category, type=excluded.type,
             status=excluded.status, raw=excluded.raw, synced_at=excluded.synced_at""",
        rows)
    return len(wanted)


def refresh(conn: sqlite3.Connection, profile_id: str) -> None:
    """Reconcilia as provisórias e recalcula o que depende delas (pares e regras)."""
    from . import rules, transfers  # rules importa reports, que não depende deste módulo

    with db.transaction(conn, immediate=True):
        reconcile(conn, profile_id)
    transfers.match_transfers(conn, profile_id)
    rules.apply_rules(conn, profile_id)


# --- importação e consulta ---------------------------------------------------------

def credit_accounts(conn: sqlite3.Connection, profile_id: str) -> list[dict]:
    return [dict(r) for r in conn.execute(
        """SELECT a.id, a.name, i.connector_name FROM accounts a JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? AND a.type = 'CREDIT' ORDER BY i.connector_name, a.name""",
        (profile_id,))]


def choose_account(conn: sqlite3.Connection, profile_id: str, parsed: dict, account_id: str | None = None) -> str:
    """O cartão da fatura: o escolhido; senão o que já recebeu arquivos da mesma conta;
    senão o que tem mais lançamentos de mesmo valor perto da fatura."""
    cards = {c["id"] for c in credit_accounts(conn, profile_id)}
    if account_id:
        if account_id not in cards:
            raise LookupError("Cartão não encontrado neste perfil")
        return account_id
    if not cards:
        raise ValueError("Nenhum cartão de crédito conectado neste perfil")
    if parsed["file_account"]:
        for (known,) in conn.execute("SELECT account_id FROM statements WHERE file_account = ?", (parsed["file_account"],)):
            if known in cards:
                return known
    if len(cards) == 1:
        return next(iter(cards))
    near = {_month_index(parsed["bill"]) + d for d in (-1, 0, 1)}
    amounts = {abs(line["amount"]) for line in parsed["lines"]}
    scores = {}
    for card in cards:
        flows = {abs(a["flow"]) for a in _api_rows(conn, card) if _month_index(a["bill"]) in near}
        scores[card] = len(amounts & flows)
    ranked = sorted(scores.items(), key=lambda kv: -kv[1])
    if ranked[0][1] == 0 or (len(ranked) > 1 and ranked[0][1] == ranked[1][1]):
        raise ValueError("Não deu para saber de qual cartão é a fatura: escolha o cartão")
    return ranked[0][0]


def import_ofx(conn: sqlite3.Connection, profile_id: str, filename: str, content: str,
               account_id: str | None = None) -> dict:
    """Importa (ou troca) a fatura do arquivo e reconcilia as provisórias."""
    parsed = parse_ofx(content)
    account_id = choose_account(conn, profile_id, parsed, account_id)
    with db.transaction(conn, immediate=True):
        conn.execute("DELETE FROM statements WHERE account_id = ? AND bill = ?", (account_id, parsed["bill"]))
        conn.execute(
            """INSERT INTO statements (account_id, bill, source, filename, file_account, period_start, period_end, imported_at)
               VALUES (?, ?, 'ofx', ?, ?, ?, ?, ?)""",
            (account_id, parsed["bill"], filename, parsed["file_account"], parsed["period_start"],
             parsed["period_end"], db.now()))
        conn.executemany(
            """INSERT INTO statement_lines (account_id, bill, key, date, amount, description, installment, raw)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            [(account_id, parsed["bill"], line["key"], line["date"], line["amount"], line["description"],
              line["installment"], json.dumps(line, ensure_ascii=False)) for line in parsed["lines"]])
    refresh(conn, profile_id)
    return next(s for s in list_statements(conn, profile_id)
                if s["account_id"] == account_id and s["bill"] == parsed["bill"])


def delete_statement(conn: sqlite3.Connection, profile_id: str, account_id: str, bill: str) -> bool:
    if account_id not in {c["id"] for c in credit_accounts(conn, profile_id)}:
        return False
    cur = conn.execute("DELETE FROM statements WHERE account_id = ? AND bill = ?", (account_id, bill))
    if cur.rowcount:
        refresh(conn, profile_id)
    return bool(cur.rowcount)


def _api_view(a: dict) -> dict:
    return {k: a[k] for k in ("id", "date", "description", "flow", "status", "category", "installment", "bill")}


def _is_payment(description: str | None, category: str | None, amount: float) -> bool:
    return category == BILL_PAYMENT or (amount > 0 and (description or "").lower().startswith("pagamento"))


def _statement_rows(conn: sqlite3.Connection, profile_id: str) -> list[dict]:
    return [dict(r) for r in conn.execute(
        """SELECT s.account_id, s.bill, s.filename, s.period_start, s.period_end, s.imported_at,
                  a.name AS account_name, i.connector_name
           FROM statements s JOIN accounts a ON a.id = s.account_id JOIN items i ON i.id = a.item_id
           WHERE i.profile = ? ORDER BY s.bill DESC, a.name""",
        (profile_id,))]


def _build(statement: dict, result: dict) -> dict:
    """A conferência de uma fatura: linhas casadas, divergências e totais."""
    bill = statement["bill"]
    rows = []
    for line in result["lines"]:
        if line["bill"] != bill:
            continue
        match = line["match"]
        rows.append({"status": line["status"],
                     "file": {k: line[k] for k in ("key", "date", "description", "amount", "installment")},
                     "api": _api_view(match) if match else None,
                     "diff": round(abs(match["flow"]) - abs(line["amount"]), 2) if match else None,
                     "provisional_id": provisional_id(statement["account_id"], bill, line["key"])
                     if line["status"] == "provisional" else None})
    only_api = [a for a in result["api"] if a["bill"] == bill and not a.get("matched")]
    rows += [{"status": "only_api", "file": None, "api": _api_view(a), "diff": None, "provisional_id": None}
             for a in only_api]
    rows.sort(key=lambda r: ((r["file"] or r["api"])["date"]), reverse=True)

    file_lines = [r["file"] for r in rows if r["file"]]
    api_lines = [a for a in result["api"] if a["bill"] == bill]
    counts = {s: 0 for s in ("ok", "diff", "provisional", "only_file", "only_api")}
    for r in rows:
        counts[r["status"]] += 1
    return {
        **statement,
        "cutoff": result["cutoff"],
        "counts": counts,
        "lines": len(file_lines),
        # Gastos da fatura menos estornos e créditos, sem o pagamento da fatura anterior
        "file_total": round(-sum(f["amount"] for f in file_lines
                                 if not _is_payment(f["description"], None, f["amount"])), 2),
        "api_total": round(-sum(a["flow"] for a in api_lines
                                if not _is_payment(a["description"], a["category"], a["flow"])), 2),
        # O que as provisórias desta fatura somam nas despesas (estornos abatem)
        "provisional_total": round(-sum(r["file"]["amount"] for r in rows if r["status"] == "provisional"), 2),
        "rows": rows,
    }


def list_statements(conn: sqlite3.Connection, profile_id: str, with_rows: bool = False) -> list[dict]:
    statements = _statement_rows(conn, profile_id)
    results = {account_id: compare(conn, account_id) for account_id in {s["account_id"] for s in statements}}
    built = [_build(s, results[s["account_id"]]) for s in statements]
    if not with_rows:
        for b in built:
            b.pop("rows")
    return built


def statement_detail(conn: sqlite3.Connection, profile_id: str, account_id: str, bill: str) -> dict | None:
    statement = next((s for s in _statement_rows(conn, profile_id)
                      if s["account_id"] == account_id and s["bill"] == bill), None)
    if statement is None:
        return None
    return _build(statement, compare(conn, account_id))

