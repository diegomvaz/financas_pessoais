"""Regras de categoria suas, de três tipos:

- transação: a categoria que você escolheu para uma transação específica, na
  lista do painel (match = id da transação). Vence todas as outras;
- descrição: "descrição contém X" -> categoria Y (sem diferenciar maiúsculas);
- cartão:    "compras no cartão final 1234" -> categoria Y. Serve para cartões
  virtuais criados por tipo de gasto (um cartão para mercado, outro para
  transporte...). Vale para as compras, estornos e parcelas do cartão, mas nunca
  para o pagamento da fatura.

A categoria da regra vence a da Pluggy. Regras de descrição vencem as de cartão
(servem de exceção: uma compra fora do padrão naquele cartão). Entre regras do
mesmo tipo, vale a criada primeiro. As regras ficam no banco local, não no
código, porque costumam conter dados pessoais (nome do empregador etc.).

Elas valem para qualquer regra do painel: uma regra que dá a categoria
"Investments" tira a transação dos totais, como as de investimento da Pluggy.

Uso (na raiz do projeto):
    python -m financas.rules list
    python -m financas.rules add "EMPRESA X" "Remuneração"      # perfil pessoal
    python -m financas.rules add-card 1234 "Groceries"
    python -m financas.rules remove 3
    python -m financas.rules add "ALUGUEL" "Rent" --profile demo
"""
import argparse
import re
import sqlite3

from . import db
from .reports import EXCLUDED_CATEGORIES

KINDS = ("transaction", "description", "card")
_PRIORITY = "CASE kind WHEN 'transaction' THEN 0 WHEN 'description' THEN 1 ELSE 2 END"

_IN_PROFILE = """account_id IN (SELECT a.id FROM accounts a JOIN items i ON i.id = a.item_id
                                WHERE i.profile = ?)"""
_CARD_ACCOUNTS = """account_id IN (SELECT a.id FROM accounts a JOIN items i ON i.id = a.item_id
                                  WHERE i.profile = ? AND a.type = 'CREDIT')"""
# Pagamento de fatura nunca recebe a categoria do cartão (seria contado como estorno)
_NOT_BILL_PAYMENT = "COALESCE(category, '') NOT IN ({})".format(", ".join("?" * len(EXCLUDED_CATEGORIES)))

# Condição de cada tipo de regra (parâmetros: match, profile, ...)
_MATCH = {
    "transaction": (f"id = ? AND {_IN_PROFILE}", ()),
    "description": (f"instr(upper(description), upper(?)) > 0 AND {_IN_PROFILE}", ()),
    "card": (f"card_number = ? AND {_CARD_ACCOUNTS} AND {_NOT_BILL_PAYMENT}", EXCLUDED_CATEGORIES),
}


def list_rules(conn: sqlite3.Connection, profile_id: str) -> list[dict]:
    rules = [dict(r) for r in conn.execute(
        "SELECT id, kind, match, category, created_at FROM category_rules WHERE profile = ? ORDER BY id",
        (profile_id,),
    )]
    for r in rules:  # quantas transações a regra cobre (antes de desempates)
        cond, extra = _MATCH[r["kind"]]
        r["matches"] = conn.execute(f"SELECT COUNT(*) FROM transactions WHERE {cond}",
                                    (r["match"], profile_id, *extra)).fetchone()[0]
    return rules


def add_rule(conn: sqlite3.Connection, profile_id: str, match: str, category: str,
             kind: str = "description") -> int:
    match, category = match.strip(), category.strip()
    if kind not in KINDS:
        raise ValueError(f"tipo de regra inválido: {kind}")
    if not category:
        raise ValueError("a categoria não pode ser vazia")
    if kind == "description" and len(match) < 3:
        raise ValueError("o trecho precisa de ao menos 3 caracteres")
    if kind == "card" and not re.fullmatch(r"\d{4}", match):
        raise ValueError("o cartão é indicado pelos 4 últimos dígitos")
    if kind == "transaction":
        raise ValueError("use set_transaction_category para uma transação")
    cur = conn.execute(
        "INSERT INTO category_rules (profile, kind, match, category, created_at) VALUES (?, ?, ?, ?, ?)",
        (profile_id, kind, match, category, db.now()),
    )
    apply_rules(conn, profile_id)
    return cur.lastrowid


def set_transaction_category(conn: sqlite3.Connection, profile_id: str, transaction_id: str,
                             category: str | None) -> None:
    """Fixa a categoria de uma transação; None volta à automática (regras ou Pluggy)."""
    exists = conn.execute(f"SELECT 1 FROM transactions WHERE id = ? AND {_IN_PROFILE}",
                          (transaction_id, profile_id)).fetchone()
    if not exists:
        raise LookupError("transação não encontrada")
    category = (category or "").strip() or None
    if category and len(category) > 60:
        raise ValueError("categoria longa demais")
    conn.execute("DELETE FROM category_rules WHERE profile = ? AND kind = 'transaction' AND match = ?",
                 (profile_id, transaction_id))
    if category:
        conn.execute(
            "INSERT INTO category_rules (profile, kind, match, category, created_at) VALUES (?, 'transaction', ?, ?, ?)",
            (profile_id, transaction_id, category, db.now()),
        )
    apply_rules(conn, profile_id)


def set_extraordinary(conn: sqlite3.Connection, profile_id: str, transaction_id: str, value: bool) -> None:
    """Marca (ou desmarca) a transação como extraordinária; a categoria não muda."""
    exists = conn.execute(f"SELECT 1 FROM transactions WHERE id = ? AND {_IN_PROFILE}",
                          (transaction_id, profile_id)).fetchone()
    if not exists:
        raise LookupError("transação não encontrada")
    if value:
        conn.execute("INSERT OR IGNORE INTO extraordinary (profile, transaction_id, created_at) VALUES (?, ?, ?)",
                     (profile_id, transaction_id, db.now()))
    else:
        conn.execute("DELETE FROM extraordinary WHERE profile = ? AND transaction_id = ?", (profile_id, transaction_id))


def remove_rule(conn: sqlite3.Connection, profile_id: str, rule_id: int) -> bool:
    cur = conn.execute("DELETE FROM category_rules WHERE id = ? AND profile = ?", (rule_id, profile_id))
    apply_rules(conn, profile_id)
    return cur.rowcount > 0


def applied_rule(conn: sqlite3.Connection, profile_id: str, transaction_id: str) -> dict | None:
    """A regra que dá a categoria da transação (a mesma escolha de apply_rules), ou None."""
    for r in conn.execute(
        f"SELECT id, kind, match, category FROM category_rules WHERE profile = ? ORDER BY {_PRIORITY}, id",
        (profile_id,),
    ):
        cond, extra = _MATCH[r["kind"]]
        if conn.execute(f"SELECT 1 FROM transactions WHERE id = ? AND {cond}",
                        (transaction_id, r["match"], profile_id, *extra)).fetchone():
            return dict(r)
    return None


def apply_rules(conn: sqlite3.Connection, profile_id: str) -> None:
    """Recalcula transactions.user_category do perfil a partir das regras."""
    rules = conn.execute(
        f"""SELECT kind, match, category FROM category_rules WHERE profile = ?
           ORDER BY {_PRIORITY}, id""",
        (profile_id,),
    ).fetchall()
    with db.transaction(conn, immediate=True):
        conn.execute(f"UPDATE transactions SET user_category = NULL WHERE user_category IS NOT NULL AND {_IN_PROFILE}",
                     (profile_id,))
        for r in rules:  # na ordem de prioridade; quem já tem categoria não é sobrescrito
            cond, extra = _MATCH[r["kind"]]
            conn.execute(f"UPDATE transactions SET user_category = ? WHERE user_category IS NULL AND {cond}",
                         (r["category"], r["match"], profile_id, *extra))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--profile", default="pessoal", help="perfil (padrão: pessoal)")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list", help="lista as regras")
    add = sub.add_parser("add", help="cria uma regra por descrição")
    add.add_argument("match", help="trecho da descrição")
    add.add_argument("category", help="categoria (ex.: Remuneração, ou uma da Pluggy como Investments)")
    card = sub.add_parser("add-card", help="cria uma regra por cartão")
    card.add_argument("match", help="4 últimos dígitos do cartão")
    card.add_argument("category", help="categoria")
    rm = sub.add_parser("remove", help="apaga uma regra")
    rm.add_argument("id", type=int)
    args = parser.parse_args()

    conn = db.connect()
    db.migrate(conn)
    if args.cmd in ("add", "add-card"):
        kind = "card" if args.cmd == "add-card" else "description"
        print(f"regra {add_rule(conn, args.profile, args.match, args.category, kind)} criada")
    elif args.cmd == "remove":
        print("regra apagada" if remove_rule(conn, args.profile, args.id) else "regra não encontrada")
    for r in list_rules(conn, args.profile):
        what = {"card": f"cartão final {r['match']}", "transaction": f"transação {r['match']}"}.get(
            r["kind"], repr(r["match"]))
        print(f"{r['id']:>3}  {what} -> {r['category']}  ({r['matches']} transações)")


if __name__ == "__main__":
    main()
