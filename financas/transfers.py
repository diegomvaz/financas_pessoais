"""Transferências entre as suas próprias contas conectadas.

Dinheiro que sai de uma conta sua e entra em outra conta sua não é receita nem
despesa. O app forma pares: uma saída numa conta bancária e uma entrada do MESMO
valor (ao centavo) em OUTRA conta bancária do mesmo perfil, com até MAX_DAYS
dias de diferença.

Quem é dono de cada ponta vem do paymentData da Pluggy (CPF/CNPJ de quem paga e
de quem recebe, presente em PIX e TED):
- mesmo documento dos dois lados -> é entre contas da mesma pessoa (confirmada);
- documentos diferentes -> é com terceiros e NUNCA forma par;
- sem documentos -> vale a categoria de transferência da Pluggy.

Os pares são escolhidos do melhor para o pior: primeiro os confirmados pelos
dois lados, depois pela menor diferença de datas. Cada transação entra em no
máximo um par. Transferências sem par (para terceiros ou vindas de contas não
conectadas) continuam contando como receita ou despesa.

O pagamento da fatura também forma par: a saída da conta bancária com o
"pagamento recebido" do cartão (categoria "Credit card payment" do lado do
cartão), mesmo valor e até MAX_DAYS dias. Alguns bancos (ex.: Nubank) mandam a
ponta da conta como "Transfers"; sem o par ela contaria como despesa, e o gasto
já está nas compras do cartão. O painel trata essa ponta como pagamento de fatura.
O contrário também acontece (ex.: Itaú, "PAGAMENTO COM SALDO"): a conta manda
"Credit card payment" e o cartão, "Transfers". Sem o par, a ponta do cartão contaria
como estorno e abateria as despesas. Por isso, quando a saída da conta é pagamento
de fatura, uma transferência no cartão também serve de pagamento recebido.

Os pares ficam em transactions.transfer_pair (o id da outra ponta) e são
recalculados do zero a cada sincronização.
"""
import json
import sqlite3
from collections import defaultdict
from datetime import date, datetime, timedelta

from . import db

MAX_DAYS = 3
BILL_PAYMENT = "Credit card payment"


def _day(iso: str) -> date:
    """Data do lançamento em Brasília (UTC-3, sem horário de verão desde 2019).

    Sem horário, os bancos mandam o fim do dia de Brasília (02:59:59 UTC do dia
    seguinte): pela data em UTC, um lançamento de segunda pareceria de terça.
    """
    try:
        return (datetime.fromisoformat(iso) - timedelta(hours=3)).date()
    except ValueError:
        return date.fromisoformat(iso[:10])


def _is_transfer(category: str | None) -> bool:
    # "Transfers", "Same person transfer", "Transfer - PIX", "Transfer - Internal"...
    return "transfer" in (category or "").lower()


def _doc(party: dict | None) -> str | None:
    value = ((party or {}).get("documentNumber") or {}).get("value")
    digits = "".join(ch for ch in str(value or "") if ch.isdigit())
    return digits or None


def same_person(payment_data: dict | None) -> bool | None:
    """True/False se o paymentData diz se pagador e recebedor são a mesma pessoa; None se não diz."""
    payer, receiver = _doc((payment_data or {}).get("payer")), _doc((payment_data or {}).get("receiver"))
    if payer and receiver:
        return payer == receiver
    return None


def find_pairs(rows: list[dict]) -> list[tuple[str, str]]:
    """Pares (id da saída, id da entrada) entre contas diferentes.

    Cada linha: id, account_id, date, amount, category e same_person (True/False/None).
    """
    rows = [r for r in rows
            if r.get("same_person") is not False and (r.get("same_person") or _is_transfer(r["category"]))]
    ins_by_cents: dict[int, list[dict]] = defaultdict(list)
    for r in rows:
        if r["amount"] > 0:
            ins_by_cents[round(r["amount"] * 100)].append(r)

    candidates = []
    for out in (r for r in rows if r["amount"] < 0):
        out_day = _day(out["date"])
        for cand in ins_by_cents.get(round(-out["amount"] * 100), []):
            if cand["account_id"] == out["account_id"]:
                continue
            gap = abs((_day(cand["date"]) - out_day).days)
            if gap <= MAX_DAYS:
                confirmed = bool(out.get("same_person")) + bool(cand.get("same_person"))
                candidates.append((-confirmed, gap, out["date"], cand["date"], out["id"], cand["id"]))

    used: set[str] = set()
    pairs = []
    for *_, out_id, in_id in sorted(candidates):  # melhores primeiro
        if out_id not in used and in_id not in used:
            used.update((out_id, in_id))
            pairs.append((out_id, in_id))
    return sorted(pairs)


def _seconds_apart(a: str, b: str) -> float:
    """Distância entre dois horários ISO; desempata pares no mesmo dia."""
    try:
        return abs((datetime.fromisoformat(a) - datetime.fromisoformat(b)).total_seconds())
    except ValueError:
        return 0.0


def find_bill_payments(bank_rows: list[dict], card_rows: list[dict]) -> list[tuple[str, str]]:
    """Pares (id da saída na conta, id do pagamento recebido no cartão).

    bank_rows: transações de contas bancárias ainda sem par; card_rows: transações
    de cartões. Mesmas chaves de find_pairs. No cartão, o pagamento recebido é o
    "Credit card payment" ou, se a saída da conta for pagamento de fatura, também
    uma transferência; o primeiro tem preferência.
    """
    # Na fatura paga por boleto, quem recebe é o banco do cartão (outro CNPJ): o
    # paymentData só descarta transferências, não pagamentos de fatura
    outs = [r for r in bank_rows if r["amount"] < 0
            and (r["category"] == BILL_PAYMENT or (_is_transfer(r["category"]) and r.get("same_person") is not False))]
    payments: dict[int, list[dict]] = defaultdict(list)
    for r in card_rows:
        if r["category"] == BILL_PAYMENT or _is_transfer(r["category"]):
            payments[round(abs(r["amount"]) * 100)].append(r)

    candidates = []
    for out in outs:
        out_day = _day(out["date"])
        for cand in payments.get(round(-out["amount"] * 100), []):
            by_category = cand["category"] == BILL_PAYMENT
            if not by_category and out["category"] != BILL_PAYMENT:
                continue  # transferência dos dois lados: não dá para saber se é a fatura
            gap = abs((_day(cand["date"]) - out_day).days)
            if gap <= MAX_DAYS:
                candidates.append((not by_category, gap, _seconds_apart(out["date"], cand["date"]),
                                   out["date"], out["id"], cand["id"]))

    used: set[str] = set()
    pairs = []
    for *_, out_id, card_id in sorted(candidates):
        if out_id not in used and card_id not in used:
            used.update((out_id, card_id))
            pairs.append((out_id, card_id))
    return sorted(pairs)


def match_transfers(conn: sqlite3.Connection, profile_id: str) -> int:
    """Recalcula os pares de um perfil. Devolve quantos pares encontrou."""
    rows = [dict(r) for r in conn.execute(
        """SELECT t.id, t.account_id, t.date, t.amount, t.category, a.type AS account_type,
                  json_extract(t.raw, '$.paymentData') AS payment_data
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           JOIN items i    ON i.id = a.item_id
           WHERE i.profile = ? AND a.type IN ('BANK', 'CREDIT')""",
        (profile_id,),
    )]
    for r in rows:
        r["same_person"] = same_person(json.loads(r.pop("payment_data") or "null"))
    bank = [r for r in rows if r["account_type"] == "BANK"]
    pairs = find_pairs(bank)
    paired = {i for p in pairs for i in p}
    pairs += find_bill_payments([r for r in bank if r["id"] not in paired],
                                [r for r in rows if r["account_type"] == "CREDIT"])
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
