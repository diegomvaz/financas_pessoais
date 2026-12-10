"""Banco de dados local (SQLite)."""
import json
import os
import sqlite3
from contextlib import contextmanager
import calendar
from datetime import datetime, timedelta, timezone
from pathlib import Path

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "financas.db"


def db_path() -> Path:
    return Path(os.getenv("DB_PATH") or DEFAULT_DB_PATH)

SCHEMA_VERSION = 12

SCHEMA = [
    """CREATE TABLE IF NOT EXISTS items (
        id              TEXT PRIMARY KEY,           -- ID da conexão na Pluggy
        profile         TEXT NOT NULL,              -- perfil dono: 'pessoal' ou 'demo'
        connector_name  TEXT,                       -- nome do banco
        status          TEXT,                       -- UPDATED, LOGIN_ERROR, OUTDATED...
        updated_at      TEXT,                       -- última atualização na Pluggy
        synced_at       TEXT,                       -- último sync local
        sync_error      TEXT,                       -- erro do último sync, se houver
        created_at      TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS accounts (
        id              TEXT PRIMARY KEY,
        item_id         TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        type            TEXT,                       -- BANK, CREDIT
        subtype         TEXT,                       -- CHECKING_ACCOUNT, CREDIT_CARD...
        name            TEXT,
        number          TEXT,
        balance         REAL,
        currency_code   TEXT,
        synced_at       TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS transactions (
        id              TEXT PRIMARY KEY,
        account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date            TEXT NOT NULL,              -- ISO 8601 (UTC)
        description     TEXT,
        amount          REAL NOT NULL,              -- na moeda da conta; positivo = entrada, negativo = saída
        currency_code   TEXT,
        category        TEXT,                       -- categoria da Pluggy (em inglês)
        category_id     TEXT,
        type            TEXT,                       -- DEBIT / CREDIT (no cartão nem sempre indica a direção)
        status          TEXT,                       -- POSTED / PENDING
        raw             TEXT NOT NULL,              -- JSON completo da Pluggy
        synced_at       TEXT NOT NULL,
        transfer_pair   TEXT,                       -- outra ponta de uma transferência entre suas contas (transfers.py)
        user_category   TEXT,                       -- categoria dada por uma regra sua (rules.py); vence a da Pluggy
        card_number     TEXT                        -- final do cartão usado (cartões virtuais têm finais próprios)
    )""",
    """CREATE TABLE IF NOT EXISTS category_rules (
        id              INTEGER PRIMARY KEY,
        profile         TEXT NOT NULL,
        kind            TEXT NOT NULL DEFAULT 'description',  -- 'description' ou 'card'
        match           TEXT NOT NULL,              -- trecho da descrição (sem diferenciar maiúsculas) ou final do cartão
        category        TEXT NOT NULL,
        created_at      TEXT NOT NULL
    )""",
    # Investimentos de cada conexão (GET /investments), trocados por inteiro a cada sync
    """CREATE TABLE IF NOT EXISTS investments (
        id              TEXT PRIMARY KEY,
        item_id         TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        type            TEXT,                       -- FIXED_INCOME, EQUITY, MUTUAL_FUND...
        subtype         TEXT,                       -- CDB, TREASURY, REAL_ESTATE_FUND...
        name            TEXT,
        balance         REAL,                       -- saldo atual (bruto)
        status          TEXT,                       -- ACTIVE, TOTAL_WITHDRAWAL...
        raw             TEXT NOT NULL,              -- JSON completo da Pluggy
        synced_at       TEXT NOT NULL
    )""",
    # Transações marcadas como extraordinárias (valores grandes e pontuais), à parte da
    # categoria. Sem chave estrangeira, como as regras: a marcação sobrevive se as
    # transações forem baixadas de novo.
    """CREATE TABLE IF NOT EXISTS extraordinary (
        profile         TEXT NOT NULL,
        transaction_id  TEXT NOT NULL,
        created_at      TEXT NOT NULL,
        PRIMARY KEY (profile, transaction_id)
    )""",
    # Movimentações de cada investimento (GET /investments/{id}/transactions): compra,
    # venda, rendimento, imposto. Sem FK para investments, que é trocada inteira a cada sync
    """CREATE TABLE IF NOT EXISTS investment_transactions (
        id              TEXT PRIMARY KEY,
        investment_id   TEXT NOT NULL,
        item_id         TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        date            TEXT NOT NULL,
        type            TEXT,                       -- BUY, SELL, INTEREST, TAX, TRANSFER, AMORTIZATION
        description     TEXT,
        quantity        REAL,
        value           REAL,                       -- preço da cota
        amount          REAL,                       -- bruto
        net_amount      REAL,                       -- líquido: o que entrou ou saiu da conta
        raw             TEXT NOT NULL,
        synced_at       TEXT NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_invtx_investment ON investment_transactions(investment_id)",
    # Foto do patrimônio de cada dia (data de Brasília), gravada a cada sync: a Pluggy só
    # dá o saldo de agora, então o histórico mês a mês vem daqui. A última do dia vale.
    """CREATE TABLE IF NOT EXISTS snapshots (
        profile         TEXT NOT NULL,
        day             TEXT NOT NULL,              -- AAAA-MM-DD
        investments     REAL NOT NULL,
        accounts        REAL NOT NULL,
        total           REAL NOT NULL,
        items           TEXT NOT NULL,              -- JSON da composição (reports.net_worth)
        taken_at        TEXT NOT NULL,
        PRIMARY KEY (profile, day)
    )""",
    # Faturas de cartão importadas de arquivo (OFX do Nubank), uma por cartão e mês de
    # vencimento (statements.py). Servem para conferir com a Pluggy e, enquanto ela não
    # traz um lançamento, para criá-lo como transação provisória.
    """CREATE TABLE IF NOT EXISTS statements (
        account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        bill            TEXT NOT NULL,              -- mês do vencimento (AAAA-MM), o billForecastDate da Pluggy
        source          TEXT NOT NULL,              -- 'ofx'
        filename        TEXT,
        file_account    TEXT,                       -- conta no arquivo (ACCTID do OFX), para reconhecer o cartão
        period_start    TEXT,                       -- AAAA-MM-DD
        period_end      TEXT,
        imported_at     TEXT NOT NULL,
        PRIMARY KEY (account_id, bill)
    )""",
    """CREATE TABLE IF NOT EXISTS statement_lines (
        account_id      TEXT NOT NULL,
        bill            TEXT NOT NULL,
        key             TEXT NOT NULL,              -- FITID + parcela/IOF (o FITID se repete entre eles)
        date            TEXT NOT NULL,              -- AAAA-MM-DD (Brasília)
        amount          REAL NOT NULL,              -- do ponto de vista do bolso: negativo = gasto
        description     TEXT,
        installment     TEXT,                       -- "3/4" nas parcelas
        raw             TEXT NOT NULL,              -- campos do arquivo
        PRIMARY KEY (account_id, bill, key),
        FOREIGN KEY (account_id, bill) REFERENCES statements(account_id, bill) ON DELETE CASCADE
    )""",
    # Saldo de cada conta (e cartão) e de cada investimento, como a Pluggy informou, por dia
    # (ledger.py). A Pluggy só dá o saldo de agora: este é o histórico que permite conferir,
    # dia a dia, o saldo informado com o esperado pelas transações. Não volta se o banco
    # for apagado. O dia é o da última atualização da conexão na Pluggy (Brasília); a
    # última do dia vale.
    """CREATE TABLE IF NOT EXISTS balances (
        profile         TEXT NOT NULL,
        kind            TEXT NOT NULL,              -- 'account' ou 'investment'
        ref_id          TEXT NOT NULL,              -- id da conta ou do investimento na Pluggy
        day             TEXT NOT NULL,              -- AAAA-MM-DD (Brasília)
        balance         REAL NOT NULL,
        observed_at     TEXT,                       -- quando a Pluggy atualizou a conexão
        taken_at        TEXT NOT NULL,              -- quando foi gravado aqui
        PRIMARY KEY (kind, ref_id, day)
    )""",
    "CREATE INDEX IF NOT EXISTS idx_balances_profile ON balances(profile, day)",
    "CREATE INDEX IF NOT EXISTS idx_items_profile ON items(profile)",
    "CREATE INDEX IF NOT EXISTS idx_accounts_item ON accounts(item_id)",
    "CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date)",
]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path: Path | None = None) -> sqlite3.Connection:
    path = Path(path or db_path())
    path.parent.mkdir(parents=True, exist_ok=True)
    # isolation_level=None: transações explícitas via transaction()
    conn = sqlite3.connect(path, timeout=30, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")  # leitura e escrita simultâneas (api + sync)
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection, immediate: bool = False):
    conn.execute("BEGIN IMMEDIATE" if immediate else "BEGIN")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def _add_column(conn: sqlite3.Connection, table: str, column: str, decl: str) -> bool:
    if column in {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}:
        return False
    conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")
    return True


def migrate(conn: sqlite3.Connection) -> None:
    """Cria/atualiza o schema. Seguro com vários processos subindo juntos."""
    with transaction(conn, immediate=True):
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version >= SCHEMA_VERSION:
            return
        if version >= 2:
            # Migrações sem perda de dados: só adiciona o que falta
            _add_column(conn, "transactions", "transfer_pair", "TEXT")   # 3: transfers.py
            _add_column(conn, "transactions", "user_category", "TEXT")   # 4: rules.py
            added_card = _add_column(conn, "transactions", "card_number", "TEXT")  # 5
            for stmt in SCHEMA:  # cria o que faltar (CREATE ... IF NOT EXISTS; 6: investments; 8: snapshots;
                               # 10: investment_transactions; 11: statements; 12: balances)
                conn.execute(stmt)
            _add_column(conn, "category_rules", "kind", "TEXT NOT NULL DEFAULT 'description'")  # 5
            if added_card:
                conn.execute("UPDATE transactions SET card_number = json_extract(raw, '$.creditCardMetadata.cardNumber')")
            if version < 11:
                # 11: compras em moeda estrangeira gravadas em reais (amountInAccountCurrency)
                conn.execute(
                    """UPDATE transactions SET amount =
                         CASE WHEN amount < 0 THEN -abs(json_extract(raw, '$.amountInAccountCurrency'))
                              ELSE abs(json_extract(raw, '$.amountInAccountCurrency')) END
                       WHERE json_extract(raw, '$.amountInAccountCurrency') IS NOT NULL""")
            if version < 12:
                backfill_investment_balances(conn)  # 12: saldos dos investimentos já nos snapshots
            if version < 9:
                fix_installment_dates(conn)  # 9: parcelas do Itaú com a data da compra
            if version < 7:
                # 7: Extraordinário deixa de ser categoria e vira marcação. A transação
                # marcada volta à categoria automática (regras ou Pluggy)
                conn.execute(
                    """INSERT OR IGNORE INTO extraordinary (profile, transaction_id, created_at)
                       SELECT profile, match, created_at FROM category_rules
                       WHERE kind = 'transaction' AND category = 'Extraordinary'""")
                conn.execute("DELETE FROM category_rules WHERE kind = 'transaction' AND category = 'Extraordinary'")
        else:
            # Versões antigas (0: usuário único; 1: multiusuário com tabela users).
            # Os dados são só um cache da Pluggy: recria e o sync baixa tudo de novo.
            for table in ("transactions", "accounts", "items", "users"):
                conn.execute(f"DROP TABLE IF EXISTS {table}")
            for stmt in SCHEMA:
                conn.execute(stmt)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


def backfill_investment_balances(conn: sqlite3.Connection) -> int:
    """Preenche `balances` com o saldo de cada investimento guardado na composição dos
    snapshots (gravados antes da tabela existir), no dia de cada snapshot. Não troca
    saldos já gravados. As contas ficam de fora: o snapshot só tem o total delas.

    A linha da composição junta os investimentos de mesmo nome na mesma conexão (chave
    "item|nome|tipo|subtipo"; o subtipo pode ter mudado na Pluggy). Ela vai para o único
    deles ainda ativo, se os já resgatados não tinham movimento desde o dia do snapshot
    (senão o saldo dela podia incluir um deles)."""
    groups = {}
    for r in conn.execute(
        """SELECT v.id, v.item_id, v.name, v.type, v.status,
                  (SELECT MAX(substr(date, 1, 10)) FROM investment_transactions WHERE investment_id = v.id) AS last_move
           FROM investments v"""):
        groups.setdefault((r["item_id"], r["name"] or "", r["type"] or ""), []).append(r)
    rows = []
    for s in conn.execute("SELECT profile, day, items, taken_at FROM snapshots"):
        for it in json.loads(s["items"]):
            if it.get("kind") != "investment" or not it.get("key"):
                continue
            item_id, rest = it["key"].split("|", 1)
            name, kind, _ = rest.rsplit("|", 2)
            group = groups.get((item_id, name, kind), [])
            active = [r for r in group if r["status"] != "TOTAL_WITHDRAWAL"]
            closed_before = all((r["last_move"] or "") < s["day"] for r in group if r not in active)
            if len(active) == 1 and closed_before:
                rows.append((s["profile"], active[0]["id"], s["day"], round(it["balance"], 2), s["taken_at"], s["taken_at"]))
    conn.executemany(
        """INSERT OR IGNORE INTO balances (profile, kind, ref_id, day, balance, observed_at, taken_at)
           VALUES (?, 'investment', ?, ?, ?, ?, ?)""", rows)
    return len(rows)


# --- gravação de dados da Pluggy -------------------------------------------------

def upsert_item(conn: sqlite3.Connection, profile: str, item: dict) -> None:
    conn.execute(
        """INSERT INTO items (id, profile, connector_name, status, updated_at, synced_at, sync_error, created_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
           ON CONFLICT(id) DO UPDATE SET
             connector_name=excluded.connector_name, status=excluded.status,
             updated_at=excluded.updated_at, synced_at=excluded.synced_at, sync_error=NULL
           WHERE items.profile = excluded.profile""",
        (item["id"], profile, (item.get("connector") or {}).get("name"), item.get("status"),
         item.get("updatedAt"), now(), now()),
    )


def upsert_account(conn: sqlite3.Connection, acc: dict) -> None:
    conn.execute(
        """INSERT INTO accounts (id, item_id, type, subtype, name, number, balance, currency_code, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             type=excluded.type, subtype=excluded.subtype, name=excluded.name,
             number=excluded.number, balance=excluded.balance,
             currency_code=excluded.currency_code, synced_at=excluded.synced_at""",
        (acc["id"], acc["itemId"], acc.get("type"), acc.get("subtype"), acc.get("name"),
         acc.get("number"), acc.get("balance"), acc.get("currencyCode"), now()),
    )


BRASILIA = timedelta(hours=3)  # UTC-3, sem horário de verão desde 2019


def _parse(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def transaction_date(tx: dict) -> str:
    """Data a gravar: a da Pluggy, menos nas parcelas lançadas com a data da compra.

    O Itaú manda as parcelas já lançadas (2ª em diante) com a data da compra, e as
    futuras com a data do mês delas: sem ajuste, as parcelas passadas caem todas no
    mês da compra. Nesse caso, vale a data da compra + (parcela − 1) meses, a mesma
    regra das futuras. Parcelas antecipadas (Nubank) têm outra data e ficam como vêm.
    O `raw` guarda a data original.
    """
    date = tx["date"]
    meta = tx.get("creditCardMetadata") or {}
    n, purchase = meta.get("installmentNumber"), meta.get("purchaseDate")
    if not (isinstance(n, int) and n > 1 and purchase):
        return date
    try:
        d, p = _parse(date), _parse(purchase)
    except ValueError:
        return date
    day = (d - BRASILIA).date()
    if day != (p - BRASILIA).date():
        return date
    months = day.month - 1 + n - 1
    year, month = day.year + months // 12, months % 12 + 1
    target = day.replace(year=year, month=month, day=min(day.day, calendar.monthrange(year, month)[1]))
    shifted = d + (target - day)  # mantém o horário da Pluggy
    return shifted.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def fix_installment_dates(conn: sqlite3.Connection) -> int:
    """Recalcula a data das parcelas a partir do `raw` (a cada sync e na migração 9).

    Além de transaction_date: entre as parcelas reposicionadas por ela, as da mesma
    compra na mesma fatura foram antecipadas (ex.: 6ª a 12ª de uma vez); todas ficam
    na data da primeira delas, quando a antecipação foi cobrada, e não espalhadas pelos
    meses seguintes. As que já vêm com a data da cobrança (Nubank) ficam como vêm.
    """
    rows = conn.execute("SELECT id, date, raw FROM transactions WHERE raw LIKE '%installmentNumber%'").fetchall()
    new, bills = {}, {}
    for r in rows:
        tx = json.loads(r["raw"])
        new[r["id"]] = transaction_date(tx)
        meta = tx.get("creditCardMetadata") or {}
        if new[r["id"]] != tx["date"] and meta.get("billId"):
            key = (tx.get("accountId"), meta["purchaseDate"], meta.get("totalInstallments"), meta["billId"])
            bills.setdefault(key, []).append(r["id"])
    for ids in bills.values():
        if len(ids) > 1:
            first = min(ids, key=lambda i: _parse(new[i]))
            for i in ids:
                new[i] = new[first]
    changed = [(new[r["id"]], r["id"]) for r in rows if new[r["id"]] != r["date"]]
    conn.executemany("UPDATE transactions SET date = ? WHERE id = ?", changed)
    return len(changed)


def transaction_amount(tx: dict) -> float:
    """Valor na moeda da conta, com o sinal da Pluggy.

    Numa compra em moeda estrangeira, `amount` vem na moeda da compra (ex.: US$ 5) e o
    valor em reais, o que vai para a fatura, em `amountInAccountCurrency`. O `raw` guarda os dois.
    """
    amount, converted = tx["amount"], tx.get("amountInAccountCurrency")
    if converted is None:
        return amount
    return -abs(converted) if amount < 0 else abs(converted)


def upsert_transactions(conn: sqlite3.Connection, txs: list[dict]) -> int:
    ts = now()
    conn.executemany(
        """INSERT INTO transactions (id, account_id, date, description, amount, currency_code,
                                     category, category_id, type, status, raw, synced_at, card_number)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             date=excluded.date, description=excluded.description, amount=excluded.amount,
             currency_code=excluded.currency_code, category=excluded.category,
             category_id=excluded.category_id, type=excluded.type, status=excluded.status,
             raw=excluded.raw, synced_at=excluded.synced_at, card_number=excluded.card_number""",
        [
            (t["id"], t["accountId"], transaction_date(t), t.get("description"), transaction_amount(t),
             t.get("currencyCode"), t.get("category"), t.get("categoryId"), t.get("type"),
             t.get("status"), json.dumps(t, ensure_ascii=False), ts,
             (t.get("creditCardMetadata") or {}).get("cardNumber"))
            for t in txs
        ],
    )
    return len(txs)


def replace_investment_transactions(conn: sqlite3.Connection, item_id: str, investment_id: str,
                                    txs: list[dict]) -> None:
    """Troca as movimentações gravadas de um investimento pelas recebidas."""
    conn.execute("DELETE FROM investment_transactions WHERE investment_id = ?", (investment_id,))
    ts = now()
    conn.executemany(
        """INSERT OR REPLACE INTO investment_transactions
           (id, investment_id, item_id, date, type, description, quantity, value, amount, net_amount, raw, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        [(t["id"], investment_id, item_id, t["date"], t.get("type"), t.get("description"), t.get("quantity"),
          t.get("value"), t.get("amount"), t.get("netAmount"), json.dumps(t, ensure_ascii=False), ts)
         for t in txs],
    )


def save_snapshot(conn: sqlite3.Connection, profile: str, day: str, net_worth: dict) -> None:
    """Grava (ou troca) a foto do patrimônio do perfil no dia."""
    conn.execute(
        """INSERT OR REPLACE INTO snapshots (profile, day, investments, accounts, total, items, taken_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (profile, day, net_worth["investments"], net_worth["accounts"], net_worth["total"],
         json.dumps(net_worth["items"], ensure_ascii=False), now()),
    )


def replace_investments(conn: sqlite3.Connection, item_id: str, investments: list[dict]) -> None:
    """Troca os investimentos do item pelos que a Pluggy mandou agora."""
    ts = now()
    conn.execute("DELETE FROM investments WHERE item_id = ?", (item_id,))
    conn.executemany(
        """INSERT INTO investments (id, item_id, type, subtype, name, balance, status, raw, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        [(i["id"], item_id, i.get("type"), i.get("subtype"), i.get("name"), i.get("balance"),
          i.get("status"), json.dumps(i, ensure_ascii=False), ts) for i in investments],
    )


def last_transaction_date(conn: sqlite3.Connection, account_id: str) -> str | None:
    """Data da última transação da Pluggy até agora, onde o próximo sync recomeça.

    Parcelas futuras do cartão (datadas meses à frente) e as provisórias do arquivo
    (statements.py) ficam de fora: com elas, o sync só pediria transações a partir do
    futuro e nunca mais baixaria as compras novas.
    """
    return conn.execute(
        "SELECT MAX(date) FROM transactions WHERE account_id = ? AND date <= ? AND id NOT LIKE 'ofx-%'",
        (account_id, now()),
    ).fetchone()[0]
