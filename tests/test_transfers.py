"""Pareamento de transferências entre as suas contas (financas/transfers.py)."""
from financas.transfers import find_bill_payments, find_pairs, same_person


def tx(id_, account, day, amount, category="Same person transfer"):
    return {"id": id_, "account_id": account, "date": f"2026-11-{day:02d}T12:00:00.000Z",
            "amount": amount, "category": category}


def test_pairs_out_and_in_between_different_accounts():
    rows = [tx("o", "itau", 10, -500.0), tx("i", "nubank", 11, 500.0)]
    assert find_pairs(rows) == [("o", "i")]


def test_same_account_is_not_a_transfer():
    assert find_pairs([tx("o", "itau", 10, -500.0), tx("i", "itau", 10, 500.0)]) == []


def test_amount_must_match_to_the_cent():
    assert find_pairs([tx("o", "itau", 10, -500.0), tx("i", "nubank", 10, 500.01)]) == []


def test_at_most_three_days_apart():
    assert find_pairs([tx("o", "itau", 10, -500.0), tx("i", "nubank", 14, 500.0)]) == []
    assert find_pairs([tx("o", "itau", 10, -500.0), tx("i", "nubank", 13, 500.0)]) == [("o", "i")]


def test_both_sides_need_a_transfer_category():
    rows = [tx("o", "itau", 10, -500.0, "Investments"), tx("i", "nubank", 10, 500.0, "Proceeds interests and dividends")]
    assert find_pairs(rows) == []
    rows = [tx("o", "itau", 10, -500.0, "Transfer - PIX"), tx("i", "nubank", 10, 500.0, "Same person transfer")]
    assert find_pairs(rows) == [("o", "i")]


def test_each_transaction_pairs_once_closest_date_wins():
    rows = [
        tx("o1", "itau", 10, -1000.0),
        tx("far", "nubank", 12, 1000.0),
        tx("near", "caixa", 10, 1000.0),
        tx("o2", "itau", 11, -1000.0),
    ]
    assert find_pairs(rows) == [("o1", "near"), ("o2", "far")]


# --- documentos do pagador e do recebedor (paymentData da Pluggy) -------------------

def pd(payer, receiver):
    return {"payer": {"documentNumber": {"type": "CPF", "value": payer}},
            "receiver": {"documentNumber": {"type": "CPF", "value": receiver}}}


def test_same_person_from_payment_data():
    assert same_person(pd("111.111.111-11", "11111111111")) is True  # compara só os dígitos
    assert same_person(pd("111.111.111-11", "222.222.222-22")) is False
    assert same_person({"payer": {"documentNumber": None}, "receiver": {}}) is None
    assert same_person(None) is None


def test_third_party_never_pairs_even_if_closer():
    # Caso real: dois PIX de 5.000 saindo; o de 13/03 é para outra pessoa, o de 14/03
    # é para você. A entrada em outra conta (13/03) tem de parear com o de 14/03.
    rows = [
        {**tx("terceiro", "itau", 13, -5000.0, "Transfer - PIX"), "same_person": False},
        {**tx("meu", "itau", 14, -5000.0), "same_person": True},
        {**tx("entrada", "nubank", 13, 5000.0), "same_person": True},
    ]
    assert find_pairs(rows) == [("meu", "entrada")]


def test_confirmed_pair_beats_closer_unconfirmed():
    rows = [
        {**tx("sem-doc", "itau", 13, -5000.0, "Transfers"), "same_person": None},
        {**tx("meu", "itau", 15, -5000.0, "Transfers"), "same_person": True},
        {**tx("entrada", "nubank", 13, 5000.0), "same_person": True},
    ]
    assert find_pairs(rows) == [("meu", "entrada")]


def test_confirmed_same_person_pairs_without_transfer_category():
    rows = [
        {**tx("o", "itau", 10, -300.0, "Investments"), "same_person": True},
        {**tx("i", "nubank", 10, 300.0, "Same person transfer"), "same_person": True},
    ]
    assert find_pairs(rows) == [("o", "i")]


# --- pagamento de fatura que sai da conta como transferência ------------------------

def test_bill_payment_pairs_bank_out_with_card_payment():
    bank = [tx("pag", "banco", 30, -870.65, "Transfers"), tx("pix", "banco", 30, -870.65, "Groceries")]
    card = [tx("rec", "cartao", 30, -870.65, "Credit card payment"),  # convenção de sinal do cartão varia
            tx("compra", "cartao", 29, 870.65, "Shopping")]
    assert find_bill_payments(bank, card) == [("pag", "rec")]


def test_bill_payment_needs_same_amount_and_close_date():
    card = [tx("rec", "cartao", 20, 500.0, "Credit card payment")]
    assert find_bill_payments([tx("a", "banco", 20, -500.01, "Transfers")], card) == []
    assert find_bill_payments([tx("a", "banco", 10, -500.0, "Transfers")], card) == []
    assert find_bill_payments([{**tx("a", "banco", 20, -500.0, "Transfers"), "same_person": False}], card) == []


def test_bill_payment_card_side_as_transfer():
    # Itaú: a conta manda "Credit card payment" e o cartão, "Transfers" (PAGAMENTO COM SALDO)
    bank = [tx("fatura", "banco", 30, -918.02, "Credit card payment")]
    card = [tx("saldo", "cartao", 30, -918.02, "Transfers")]
    assert find_bill_payments(bank, card) == [("fatura", "saldo")]


def test_bill_payment_card_transfer_needs_bill_on_bank_side():
    # Transferência dos dois lados não indica fatura
    assert find_bill_payments([tx("pix", "banco", 30, -918.02, "Transfers")],
                              [tx("saldo", "cartao", 30, -918.02, "Transfers")]) == []


def test_bill_payment_prefers_card_payment_category():
    bank = [tx("fatura", "banco", 30, -500.0, "Credit card payment")]
    card = [tx("transf", "cartao", 30, -500.0, "Transfers"), tx("rec", "cartao", 29, -500.0, "Credit card payment")]
    assert find_bill_payments(bank, card) == [("fatura", "rec")]


def test_days_counted_in_brasilia_time():
    # Feriado: pago na sexta 01/05; o banco lança na segunda 04/05 às 23:59:59 de
    # Brasília (05/05 em UTC). São 3 dias, não 4.
    bank = [{**tx("fatura", "banco", 1, -1098.49, "Credit card payment"), "date": "2026-05-05T02:59:59.999Z"}]
    card = [{**tx("saldo", "cartao", 1, -1098.49, "Transfers"), "date": "2026-05-01T08:30:40.000Z"}]
    assert find_bill_payments(bank, card) == [("fatura", "saldo")]


def test_bill_paid_by_boleto_to_card_bank():
    # Boleto da fatura: pagador é você, recebedor é o banco do cartão (documentos diferentes)
    bank = [{**tx("boleto", "banco", 27, -3644.21, "Credit card payment"), "same_person": False}]
    card = [tx("rec", "cartao", 27, -3644.21, "Credit card payment")]
    assert find_bill_payments(bank, card) == [("boleto", "rec")]
