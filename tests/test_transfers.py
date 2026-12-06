"""Pareamento de transferências entre as suas contas (financas/transfers.py)."""
from financas.transfers import find_pairs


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
