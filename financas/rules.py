"""Regras de categoria suas: "descrição contém X" -> categoria Y.

A categoria da regra vence a da Pluggy (ex.: o salário que a Pluggy classifica
como "Insurance" por vir de uma seguradora). As regras ficam no banco local, não
no código, porque costumam conter dados pessoais (nome do empregador etc.).

Elas valem para qualquer regra do painel: uma regra que dá a categoria
"Investments" tira a transação dos totais, como as de investimento da Pluggy.
Ao comparar, maiúsculas e minúsculas não importam. Se mais de uma regra servir,
vale a criada primeiro.

Uso (na raiz do projeto):
    python -m financas.rules list
    python -m financas.rules add "EMPRESA X" "Remuneração"      # perfil pessoal
    python -m financas.rules remove 3
    python -m financas.rules add "ALUGUEL" "Rent" --profile demo
"""
import argparse
import sqlite3

from . import db


def list_rules(conn: sqlite3.Connection, profile_id: str) -> list[dict]:
    rows = conn.execute(
        """SELECT r.id, r.match, r.category, r.created_at,
                  (SELECT COUNT(*) FROM transactions t
                     JOIN accounts a ON a.id = t.account_id JOIN items i ON i.id = a.item_id
                    WHERE i.profile = r.profile AND instr(upper(t.description), upper(r.match)) > 0) AS matches
           FROM category_rules r WHERE r.profile = ? ORDER BY r.id""",
        (profile_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def add_rule(conn: sqlite3.Connection, profile_id: str, match: str, category: str) -> int:
    match, category = match.strip(), category.strip()
    if len(match) < 3 or not category:
        raise ValueError("o trecho precisa de ao menos 3 caracteres e a categoria não pode ser vazia")
    cur = conn.execute(
        "INSERT INTO category_rules (profile, match, category, created_at) VALUES (?, ?, ?, ?)",
        (profile_id, match, category, db.now()),
    )
    apply_rules(conn, profile_id)
    return cur.lastrowid


def remove_rule(conn: sqlite3.Connection, profile_id: str, rule_id: int) -> bool:
    cur = conn.execute("DELETE FROM category_rules WHERE id = ? AND profile = ?", (rule_id, profile_id))
    apply_rules(conn, profile_id)
    return cur.rowcount > 0


def apply_rules(conn: sqlite3.Connection, profile_id: str) -> None:
    """Recalcula transactions.user_category do perfil a partir das regras."""
    in_profile = """account_id IN (SELECT a.id FROM accounts a JOIN items i ON i.id = a.item_id
                                   WHERE i.profile = ?)"""
    rules = conn.execute(
        "SELECT match, category FROM category_rules WHERE profile = ? ORDER BY id", (profile_id,)
    ).fetchall()
    with db.transaction(conn, immediate=True):
        conn.execute(f"UPDATE transactions SET user_category = NULL WHERE user_category IS NOT NULL AND {in_profile}",
                     (profile_id,))
        for r in rules:  # em ordem de criação; quem já tem categoria não é sobrescrito
            conn.execute(
                f"""UPDATE transactions SET user_category = ?
                    WHERE user_category IS NULL AND instr(upper(description), upper(?)) > 0 AND {in_profile}""",
                (r["category"], r["match"], profile_id),
            )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--profile", default="pessoal", help="perfil (padrão: pessoal)")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list", help="lista as regras")
    add = sub.add_parser("add", help="cria uma regra")
    add.add_argument("match", help="trecho da descrição")
    add.add_argument("category", help="categoria (ex.: Remuneração, ou uma da Pluggy como Investments)")
    rm = sub.add_parser("remove", help="apaga uma regra")
    rm.add_argument("id", type=int)
    args = parser.parse_args()

    conn = db.connect()
    db.migrate(conn)
    if args.cmd == "add":
        rule_id = add_rule(conn, args.profile, args.match, args.category)
        print(f"regra {rule_id} criada")
    elif args.cmd == "remove":
        print("regra apagada" if remove_rule(conn, args.profile, args.id) else "regra não encontrada")
    for r in list_rules(conn, args.profile):
        print(f"{r['id']:>3}  {r['match']!r} -> {r['category']}  ({r['matches']} transações)")


if __name__ == "__main__":
    main()
