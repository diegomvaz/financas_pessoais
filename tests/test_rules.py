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
