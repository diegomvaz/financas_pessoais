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
