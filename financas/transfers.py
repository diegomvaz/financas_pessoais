"""Transferências entre as suas próprias contas conectadas.

Dinheiro que sai de uma conta sua e entra em outra conta sua não é receita nem
despesa. O app forma pares: uma saída numa conta bancária e uma entrada do MESMO
valor (ao centavo) em OUTRA conta bancária do mesmo perfil, com até MAX_DAYS
dias de diferença, ambas com categoria de transferência na Pluggy. Cada transação
entra em no máximo um par; havendo várias candidatas, fica a de data mais próxima.

Transferências para terceiros, ou vindas de contas que não estão conectadas, não
têm par e continuam contando como receita ou despesa.

Os pares ficam em transactions.transfer_pair (o id da outra ponta) e são
recalculados do zero a cada sincronização.
"""
import sqlite3
from collections import defaultdict
from datetime import date

from . import db

MAX_DAYS = 3


def _is_transfer(category: str | None) -> bool:
    # "Transfers", "Same person transfer", "Transfer - PIX", "Transfer - Internal"...
    return "transfer" in (category or "").lower()


def find_pairs(rows: list[dict]) -> list[tuple[str, str]]:
    """Pares (id da saída, id da entrada) entre contas diferentes."""
    rows = [r for r in rows if _is_transfer(r["category"])]
    ins_by_cents: dict[int, list[dict]] = defaultdict(list)
    for r in rows:
        if r["amount"] > 0:
            ins_by_cents[round(r["amount"] * 100)].append(r)

    used: set[str] = set()
    pairs = []
    for out in sorted((r for r in rows if r["amount"] < 0), key=lambda r: r["date"]):
        out_day = date.fromisoformat(out["date"][:10])
        best, best_gap = None, None
        for cand in ins_by_cents.get(round(-out["amount"] * 100), []):
            if cand["id"] in used or cand["account_id"] == out["account_id"]:
                continue
            gap = abs((date.fromisoformat(cand["date"][:10]) - out_day).days)
            if gap <= MAX_DAYS and (best_gap is None or gap < best_gap):
                best, best_gap = cand, gap
        if best:
            used.add(best["id"])
            pairs.append((out["id"], best["id"]))
    return pairs


def match_transfers(conn: sqlite3.Connection, profile_id: str) -> int:
    """Recalcula os pares de um perfil. Devolve quantos pares encontrou."""
    rows = [dict(r) for r in conn.execute(
        """SELECT t.id, t.account_id, t.date, t.amount, t.category
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           JOIN items i    ON i.id = a.item_id
           WHERE i.profile = ? AND a.type = 'BANK'""",
        (profile_id,),
    )]
    pairs = find_pairs(rows)
    with db.transaction(conn, immediate=True):
        conn.execute(
            """UPDATE transactions SET transfer_pair = NULL
               WHERE transfer_pair IS NOT NULL AND account_id IN (
                 SELECT a.id FROM accounts a JOIN items i ON i.id = a.item_id WHERE i.profile = ?)""",
            (profile_id,),
        )
        conn.executemany(
            "UPDATE transactions SET transfer_pair = ? WHERE id = ?",
            [p for out_id, in_id in pairs for p in ((in_id, out_id), (out_id, in_id))],
        )
    return len(pairs)
