"""Regras de categoria (financas/rules.py)."""
import pytest

from financas import db, reports, rules


@pytest.fixture
def conn(tmp_path):
    c = db.connect(tmp_path / "rules.db")
    db.migrate(c)
    c.execute("INSERT INTO items (id, profile, created_at) VALUES ('it', 'pessoal', 'x'), ('demo-it', 'demo', 'x')")
    c.execute("""INSERT INTO accounts (id, item_id, type, name, synced_at)
                 VALUES ('acc', 'it', 'BANK', 'Conta', 'x'), ('demo-acc', 'demo-it', 'BANK', 'Demo', 'x')""")
    rows = [
        ("t1", "acc", "Salário ACME GESTAO DE RECURSOS LTDA.", 9000.0, "Insurance"),
        ("t2", "acc", "Salário ACME GEST. REC.-MATRIZ", 1000.0, "Insurance"),
        ("t3", "acc", "Mercado", -200.0, "Groceries"),
        ("t4", "demo-acc", "acme gest na demo", 50.0, "Insurance"),
    ]
    c.executemany("""INSERT INTO transactions (id, account_id, date, description, amount, category, raw, synced_at)
                     VALUES (?, ?, '2026-11-05T12:00:00Z', ?, ?, ?, '{}', 'x')""", rows)
    return c


def categories(conn, profile="pessoal"):
    return {t["id"]: t["category"] for t in reports.transactions(conn, profile, "2026-11")}


def test_rule_overrides_pluggy_category_case_insensitive(conn):
    rules.add_rule(conn, "pessoal", "acme gest", "Remuneração")
    assert categories(conn) == {"t1": "Remuneração", "t2": "Remuneração", "t3": "Groceries"}
    assert categories(conn, "demo") == {"t4": "Insurance"}  # regra é por perfil
    assert rules.list_rules(conn, "pessoal")[0]["matches"] == 2


def test_first_rule_wins_and_remove_restores(conn):
    first = rules.add_rule(conn, "pessoal", "ACME", "Remuneração")
    rules.add_rule(conn, "pessoal", "MATRIZ", "Outra")
    assert categories(conn)["t2"] == "Remuneração"
    rules.remove_rule(conn, "pessoal", first)
    assert categories(conn) == {"t1": "Insurance", "t2": "Outra", "t3": "Groceries"}


def test_rule_category_drives_totals(conn):
    rules.add_rule(conn, "pessoal", "Mercado", "Investments")  # vira investimento: sai dos totais
    s = reports.month_summary(conn, "pessoal", "2026-11")
    assert s["expenses"] == 0 and s["invested"] == 200.0


def test_rejects_too_short_match(conn):
    with pytest.raises(ValueError):
        rules.add_rule(conn, "pessoal", "ab", "X")


# --- regras por cartão (cartões virtuais por tipo de gasto) ---------------------------

@pytest.fixture
def card_conn(conn):
    conn.execute("""INSERT INTO accounts (id, item_id, type, name, synced_at)
                    VALUES ('card', 'it', 'CREDIT', 'Cartão', 'x')""")
    rows = [
        ("c1", "UBER TRIP", 30.0, "Taxi and ride-hailing", "1111"),
        ("c2", "PADARIA", 15.0, "Eating out", "1111"),
        ("c3", "FARMACIA", 40.0, "Pharmacy", "2222"),
        ("c4", "Pagamento recebido", -500.0, "Credit card payment", "1111"),
        ("c5", "LOJA ACME", 80.0, "Shopping", "1111"),
    ]
    conn.executemany("""INSERT INTO transactions (id, account_id, date, description, amount, category,
                                                  card_number, raw, synced_at)
                        VALUES (?, 'card', '2026-11-06T12:00:00Z', ?, ?, ?, ?, '{}', 'x')""", rows)
    return conn


def test_card_rule_sets_category_of_that_card_only(card_conn):
    rules.add_rule(card_conn, "pessoal", "1111", "Groceries", kind="card")
    cats = categories(card_conn)
    assert cats["c1"] == cats["c2"] == cats["c5"] == "Groceries"
    assert cats["c3"] == "Pharmacy"
    assert cats["c4"] == "Credit card payment"  # pagamento da fatura nunca muda
    assert rules.list_rules(card_conn, "pessoal")[0]["matches"] == 3


def test_description_rule_beats_card_rule(card_conn):
    rules.add_rule(card_conn, "pessoal", "1111", "Groceries", kind="card")
    rules.add_rule(card_conn, "pessoal", "LOJA ACME", "Shopping")  # criada depois, mas vence
    assert categories(card_conn)["c5"] == "Shopping"
    assert categories(card_conn)["c1"] == "Groceries"


def test_card_rule_needs_four_digits(conn):
    with pytest.raises(ValueError):
        rules.add_rule(conn, "pessoal", "12", "X", kind="card")


def test_migration_from_v4_backfills_card_number(tmp_path):
    c = db.connect(tmp_path / "old.db")
    db.migrate(c)
    c.execute("INSERT INTO items (id, profile, created_at) VALUES ('it', 'pessoal', 'x')")
    c.execute("INSERT INTO accounts (id, item_id, type, name, synced_at) VALUES ('a', 'it', 'CREDIT', 'C', 'x')")
    c.execute("""INSERT INTO transactions (id, account_id, date, description, amount, raw, synced_at)
                 VALUES ('t', 'a', '2026-11-05', 'X', 1, '{"creditCardMetadata": {"cardNumber": "4321"}}', 'x')""")
    # simula um banco v4: sem as colunas novas
    c.execute("ALTER TABLE transactions DROP COLUMN card_number")
    c.execute("ALTER TABLE category_rules DROP COLUMN kind")
    c.execute("PRAGMA user_version = 4")
    c.commit()
    db.migrate(c)
    assert c.execute("SELECT card_number FROM transactions").fetchone()[0] == "4321"
    assert "kind" in {r[1] for r in c.execute("PRAGMA table_info(category_rules)")}


def test_transaction_choice_beats_every_rule(card_conn):
    rules.add_rule(card_conn, "pessoal", "1111", "Groceries", kind="card")
    rules.add_rule(card_conn, "pessoal", "UBER", "Travel")
    rules.set_transaction_category(card_conn, "pessoal", "c1", "Eating out")
    assert categories(card_conn)["c1"] == "Eating out"
    rules.set_transaction_category(card_conn, "pessoal", "c1", "Leisure")  # troca, não acumula
    assert categories(card_conn)["c1"] == "Leisure"
    assert sum(r["kind"] == "transaction" for r in rules.list_rules(card_conn, "pessoal")) == 1
    rules.set_transaction_category(card_conn, "pessoal", "c1", None)
    assert categories(card_conn)["c1"] == "Travel"
    with pytest.raises(LookupError):
        rules.set_transaction_category(card_conn, "demo", "c1", "X")  # de outro perfil


def test_migration_7_turns_extraordinary_category_into_flag(tmp_path):
    c = db.connect(tmp_path / "v6.db")
    db.migrate(c)
    c.execute("DROP TABLE extraordinary")
    c.execute("PRAGMA user_version = 6")
    c.execute("""INSERT INTO category_rules (profile, kind, match, category, created_at) VALUES
                 ('pessoal', 'transaction', 't1', 'Extraordinary', 'x'),
                 ('pessoal', 'transaction', 't2', 'Presentes', 'x')""")
    db.migrate(c)
    assert [tuple(r) for r in c.execute("SELECT profile, transaction_id FROM extraordinary")] == [("pessoal", "t1")]
    assert [r[0] for r in c.execute("SELECT match FROM category_rules")] == ["t2"]  # as outras ficam


# --- parcelas do cartão ---------------------------------------------------------------

def installment(n, date, purchase="2026-01-03T13:55:24.000Z", tx_id=None):
    return {"id": tx_id or f"p{n}", "accountId": "acc", "date": date, "description": f"LOJA {n:02d}/21",
            "amount": 388.99, "creditCardMetadata": {"installmentNumber": n, "totalInstallments": 21,
                                                     "purchaseDate": purchase}}


def test_installment_with_purchase_date_goes_to_its_month():
    # Itaú: parcelas já lançadas vêm com a data da compra
    assert db.transaction_date(installment(11, "2026-01-03T03:00:00.000Z")) == "2026-11-03T03:00:00.000Z"
    # dia que não existe no mês: o último dia
    assert db.transaction_date(installment(2, "2026-01-31T03:00:00.000Z", "2026-01-31T15:00:00.000Z")) \
        == "2026-02-28T03:00:00.000Z"
    # compra às 22h de Brasília (01h UTC do dia seguinte) ainda é o mesmo dia
    assert db.transaction_date(installment(3, "2026-01-03T03:00:00.000Z", "2026-01-04T01:00:00.000Z")) \
        == "2026-03-03T03:00:00.000Z"


def test_installment_dates_that_stay():
    assert db.transaction_date(installment(1, "2026-01-03T03:00:00.000Z")) == "2026-01-03T03:00:00.000Z"
    # futura (já no mês dela) e antecipada (Nubank, outra data): como vieram
    assert db.transaction_date(installment(12, "2026-12-28T03:00:00.000Z")) == "2026-12-28T03:00:00.000Z"
    assert db.transaction_date(installment(9, "2026-03-23T03:00:00.000Z")) == "2026-03-23T03:00:00.000Z"
    assert db.transaction_date({"id": "x", "date": "2026-05-01T03:00:00.000Z"}) == "2026-05-01T03:00:00.000Z"


def test_upsert_and_migration_9_fix_installment_dates(conn):
    db.upsert_transactions(conn, [installment(5, "2026-01-03T03:00:00.000Z")])
    assert conn.execute("SELECT date FROM transactions WHERE id = 'p5'").fetchone()[0] == "2026-05-03T03:00:00.000Z"
    # gravada antes da correção: a migração 9 recalcula a partir do raw
    conn.execute("UPDATE transactions SET date = '2026-01-03T03:00:00.000Z' WHERE id = 'p5'")
    conn.execute("PRAGMA user_version = 8")
    db.migrate(conn)
    assert conn.execute("SELECT date FROM transactions WHERE id = 'p5'").fetchone()[0] == "2026-05-03T03:00:00.000Z"
    assert conn.execute("SELECT date FROM transactions WHERE id = 't1'").fetchone()[0] == "2026-11-05T12:00:00Z"


def test_anticipated_installments_stay_in_the_bill_that_charged_them(conn):
    def tx(n, bill):
        t = installment(n, "2026-03-21T03:00:00.000Z", "2026-03-21T10:00:00.000Z", tx_id=f"s{n}")
        t["creditCardMetadata"].update(totalInstallments=12, billId=bill)
        return t
    # 5ª na fatura de julho; 6ª a 12ª antecipadas juntas na de agosto
    db.upsert_transactions(conn, [tx(5, "jul")] + [tx(n, "ago") for n in range(6, 13)])
    db.fix_installment_dates(conn)
    dates = dict(conn.execute("SELECT id, substr(date, 1, 10) FROM transactions WHERE id LIKE 's%'").fetchall())
    assert dates["s5"] == "2026-07-21"
    assert {dates[f"s{n}"] for n in range(6, 13)} == {"2026-08-21"}


def test_anticipated_installments_with_their_own_date_stay(conn):
    # Nubank: antecipadas já vêm com a data da cobrança, que vale mesmo na fatura de outra
    rows = [installment(3, "2026-03-01T03:00:00.000Z", "2026-01-11T10:00:00.000Z", tx_id="b3"),
            installment(4, "2026-03-23T03:00:00.000Z", "2026-01-11T10:00:00.000Z", tx_id="b4")]
    for t in rows:
        t["creditCardMetadata"]["billId"] = "mar"
    db.upsert_transactions(conn, rows)
    db.fix_installment_dates(conn)
    dates = dict(conn.execute("SELECT id, substr(date, 1, 10) FROM transactions WHERE id LIKE 'b%'").fetchall())
    assert dates == {"b3": "2026-03-01", "b4": "2026-03-23"}
