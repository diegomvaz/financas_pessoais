"""Faturas importadas de OFX: leitura, conferência com a Pluggy e transações provisórias.

Dados fictícios. Rodar: .venv\\Scripts\\python -m pytest
"""
import json

import pytest

from financas import db, statements

CARD = "card-1"


def ofx(lines, start="20261101", end="20261201"):
    """Monta um OFX como o do Nubank. lines: (fitid, AAAAMMDD, valor, memo)."""
    body = "".join(
        f"<STMTTRN>\n<TRNTYPE>{'CREDIT' if amount > 0 else 'DEBIT'}</TRNTYPE>\n"
        f"<DTPOSTED>{day}000000[-3:BRT]</DTPOSTED>\n<TRNAMT>{amount:.2f}</TRNAMT>\n"
        f"<FITID>{fitid}</FITID>\n<MEMO>{memo}</MEMO>\n</STMTTRN>\n"
        for fitid, day, amount, memo in lines)
    return ("OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\n<OFX>\n<SIGNONMSGSRSV1><SONRS><FI><ORG>BANCO FICTICIO</ORG>"
            "</FI></SONRS></SIGNONMSGSRSV1>\n<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS>\n<CURDEF>BRL</CURDEF>\n"
            "<CCACCTFROM>\n<ACCTID>conta-arquivo</ACCTID>\n</CCACCTFROM>\n<BANKTRANLIST>\n"
            f"<DTSTART>{start}000000[-3:BRT]</DTSTART>\n<DTEND>{end}000000[-3:BRT]</DTEND>\n{body}"
            "</BANKTRANLIST>\n</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1>\n</OFX>\n")


def api_tx(n, day, amount, description, bill="2026-12", category="Shopping", installment=None, **extra):
    """Transação da Pluggy no cartão, na convenção dos dados reais (compra positiva)."""
    meta = {"billForecastDate": bill}
    if installment:
        meta.update(installmentNumber=installment[0], totalInstallments=installment[1],
                    purchaseDate="2026-09-15T12:00:00.000Z")
    return {"id": f"api-{n}", "accountId": CARD, "date": f"{day}T15:00:00.000Z", "description": description,
            "amount": amount, "type": "DEBIT" if amount > 0 else "CREDIT", "category": category,
            "status": "POSTED", "creditCardMetadata": meta, **extra}


@pytest.fixture
def conn(tmp_path):
    c = db.connect(tmp_path / "t.db")
    db.migrate(c)
    c.execute("INSERT INTO items (id, profile, connector_name, created_at) VALUES ('item-1', 'pessoal', 'Banco', 'x')")
    db.upsert_account(c, {"id": CARD, "itemId": "item-1", "type": "CREDIT", "name": "Cartão"})
    db.upsert_transactions(c, [
        api_tx(1, "2026-11-03", 50.0, "Padaria Exemplo"),
        api_tx(2, "2026-11-05", 10.0, "Loja Online", currencyCode="USD", amountInAccountCurrency=52.5),
        api_tx(3, "2026-11-05", 1.84, "IOF de compra internacional", category="Taxes"),
        api_tx(4, "2026-11-20", 30.0, "Loja Parcelada 3/4", installment=(3, 4)),
        api_tx(5, "2026-11-06", 80.0, "Somente Na Pluggy"),
        api_tx(6, "2026-11-15", 25.0, "Restaurante Exemplo", category="Restaurants"),
        api_tx(7, "2026-10-30", -500.0, "Pagamento recebido", category="Credit card payment"),
        api_tx(8, "2026-11-08", 9.90, "Cafe Exemplo"),
    ])
    return c


FILE = ofx([
    ("f1", "20261103", -50.00, "Padaria Exemplo"),
    ("f2", "20261105", -52.50, "Loja Online"),
    ("f2", "20261105", -1.83, 'IOF de "Loja Online"'),          # mesmo FITID da compra; 1 centavo a menos
    ("f4", "20261101", -30.00, "Loja Parcelada - Parcela 3/4"),  # parcela no 1º dia da fatura
    ("f5", "20261110", -12.99, "Seguro Fictício"),               # a Pluggy não trouxe (antes do corte)
    ("f6", "20261126", -40.00, "Restaurante Exemplo"),           # depois do corte: provisória
    ("f7", "20261130", -18.00, "Padaria Exemplo"),               # idem, com a categoria aprendida
    ("f8", "20261030", 500.00, "Pagamento recebido"),
    ("f9", "20261108", -9.87, "Cafe Exemplo"),                   # 3 centavos: divergência
])


def test_parse_ofx_keys_bill_and_installments():
    parsed = statements.parse_ofx(FILE)
    assert parsed["bill"] == "2026-12" and parsed["period_start"] == "2026-11-01"
    assert parsed["file_account"] == "conta-arquivo" and parsed["org"] == "BANCO FICTICIO"
    keys = [line["key"] for line in parsed["lines"]]
    assert len(set(keys)) == len(keys) and "f2:iof" in keys and "f4:3/4" in keys
    inst = next(line for line in parsed["lines"] if line["fitid"] == "f4")
    assert inst["installment"] == "3/4" and inst["amount"] == -30.0 and inst["date"] == "2026-11-01"


@pytest.mark.parametrize("text, expected", [
    ("Loja - Parcela 3/4", ("Loja", "3/4")),
    ("Pix no Crédito - Fulano de Tal - 11/12", ("Pix no Crédito - Fulano de Tal", "11/12")),
    ("LOJA 3/4", ("LOJA", "3/4")),
    ("Assinatura 801d1d65-0088", ("Assinatura 801d1d65-0088", None)),
    ("Promo 1/1", ("Promo 1/1", None)),
])
def test_split_installment(text, expected):
    assert statements.split_installment(text) == expected


@pytest.mark.parametrize("bad", ["texto qualquer", "<OFX><BANKMSGSRSV1></BANKMSGSRSV1></OFX>"])
def test_parse_ofx_rejects_other_files(bad):
    with pytest.raises(ValueError):
        statements.parse_ofx(bad)


def test_foreign_purchase_is_saved_in_reais(conn):
    assert conn.execute("SELECT amount FROM transactions WHERE id = 'api-2'").fetchone()[0] == 52.5


def test_compare_and_provisional_transactions(conn):
    result = statements.import_ofx(conn, "pessoal", "fatura.ofx", FILE)
    assert result["account_id"] == CARD and result["bill"] == "2026-12"
    assert result["counts"] == {"ok": 5, "diff": 1, "provisional": 2, "only_file": 1, "only_api": 2}
    assert result["cutoff"] == "2026-11-15"
    detail = statements.statement_detail(conn, "pessoal", CARD, "2026-12")
    by_desc = {(r["file"] or r["api"])["description"]: r for r in detail["rows"]}
    # 1 centavo é arredondamento: conferida, com a diferença à mostra
    assert by_desc['IOF de "Loja Online"']["status"] == "ok" and by_desc['IOF de "Loja Online"']["diff"] == 0.01
    assert by_desc["Cafe Exemplo"]["status"] == "diff" and by_desc["Cafe Exemplo"]["diff"] == 0.03
    assert by_desc["Loja Parcelada - Parcela 3/4"]["api"]["id"] == "api-4"
    assert by_desc["Seguro Fictício"]["status"] == "only_file"
    assert by_desc["Somente Na Pluggy"]["status"] == "only_api"
    assert by_desc["Pagamento recebido"]["status"] == "ok"
    # totais da fatura sem o pagamento da anterior
    assert detail["file_total"] == round(50 + 52.5 + 1.83 + 30 + 12.99 + 40 + 18 + 9.87, 2)
    assert detail["api_total"] == round(50 + 52.5 + 1.84 + 30 + 80 + 25 + 9.90, 2)
    assert detail["provisional_total"] == 40 + 18

    prov = {r["description"]: dict(r) for r in conn.execute(
        "SELECT description, date, amount, category, status FROM transactions WHERE id LIKE 'ofx-%'")}
    assert set(prov) == {"Restaurante Exemplo", "Padaria Exemplo"}
    assert prov["Restaurante Exemplo"] == {"description": "Restaurante Exemplo", "date": "2026-11-26T03:00:00.000Z",
                                           "amount": 40.0, "category": "Restaurants", "status": "PROVISIONAL"}
    assert prov["Padaria Exemplo"]["category"] == "Shopping"


def test_provisional_gives_way_to_pluggy_and_keeps_your_choices(conn):
    statements.import_ofx(conn, "pessoal", "fatura.ofx", FILE)
    old = statements.provisional_id(CARD, "2026-12", "f6")
    conn.execute("INSERT INTO category_rules (profile, kind, match, category, created_at) "
                 "VALUES ('pessoal', 'transaction', ?, 'Leisure', 'x')", (old,))
    conn.execute("INSERT INTO extraordinary (profile, transaction_id, created_at) VALUES ('pessoal', ?, 'x')", (old,))
    # A Pluggy traz a compra, com outro valor (a gorjeta mudou) e a data em UTC
    db.upsert_transactions(conn, [api_tx(9, "2026-11-27", 44.0, "RESTAURANTE EXEMPLO")])
    statements.refresh(conn, "pessoal")
    assert conn.execute("SELECT COUNT(*) FROM transactions WHERE id = ?", (old,)).fetchone()[0] == 0
    assert conn.execute("SELECT match FROM category_rules WHERE kind = 'transaction'").fetchone()[0] == "api-9"
    assert conn.execute("SELECT transaction_id FROM extraordinary").fetchone()[0] == "api-9"
    assert conn.execute("SELECT user_category FROM transactions WHERE id = 'api-9'").fetchone()[0] == "Leisure"
    row = next(r for r in statements.statement_detail(conn, "pessoal", CARD, "2026-12")["rows"]
               if r["file"] and r["file"]["key"] == "f6")
    assert row["status"] == "diff" and row["api"]["id"] == "api-9" and row["diff"] == 4.0


def test_reimport_replaces_and_delete_removes_provisionals(conn):
    statements.import_ofx(conn, "pessoal", "fatura.ofx", FILE)
    smaller = ofx([("f6", "20261126", -40.00, "Restaurante Exemplo")])
    result = statements.import_ofx(conn, "pessoal", "fatura-de-novo.ofx", smaller)
    assert result["lines"] == 1 and result["filename"] == "fatura-de-novo.ofx"
    assert conn.execute("SELECT COUNT(*) FROM transactions WHERE id LIKE 'ofx-%'").fetchone()[0] == 1
    assert statements.delete_statement(conn, "pessoal", CARD, "2026-12")
    assert conn.execute("SELECT COUNT(*) FROM transactions WHERE id LIKE 'ofx-%'").fetchone()[0] == 0
    assert not statements.delete_statement(conn, "pessoal", CARD, "2026-12")
    assert not statements.delete_statement(conn, "demo", CARD, "2026-12")


def test_choose_account(conn):
    parsed = statements.parse_ofx(FILE)
    assert statements.choose_account(conn, "pessoal", parsed) == CARD  # o único cartão
    with pytest.raises(LookupError):
        statements.choose_account(conn, "pessoal", parsed, "outra-conta")
    with pytest.raises(ValueError):
        statements.choose_account(conn, "demo", parsed)  # perfil sem cartões
    db.upsert_account(conn, {"id": "card-2", "itemId": "item-1", "type": "CREDIT", "name": "Outro"})
    assert statements.choose_account(conn, "pessoal", parsed) == CARD  # o que tem os mesmos valores


def test_sync_restarts_from_last_real_transaction(conn):
    db.upsert_transactions(conn, [api_tx(20, "2099-01-10", 30.0, "Parcela futura 4/4", installment=(4, 4))])
    statements.import_ofx(conn, "pessoal", "fatura.ofx", FILE)
    assert db.last_transaction_date(conn, CARD)[:10] == "2026-11-20"  # parcela passada conta; futura e provisórias não


def test_provisional_raw_and_list_flag(conn):
    from financas import reports
    statements.import_ofx(conn, "pessoal", "fatura.ofx", FILE)
    txs = reports.transactions(conn, "pessoal", "2026-11")
    prov = [t for t in txs if t["provisional"]]
    assert {t["description"] for t in prov} == {"Restaurante Exemplo", "Padaria Exemplo"}
    assert all(t["flow"] < 0 for t in prov) and not any(t["provisional"] for t in txs if t["id"].startswith("api-"))
    raw = json.loads(conn.execute("SELECT raw FROM transactions WHERE id = ?", (prov[0]["id"],)).fetchone()[0])
    assert raw["source"] == "ofx" and raw["statement"]["file"] == "fatura.ofx"
