// Peças da transação usadas na lista e no modal de detalhes

// Transações fora dos totais de receita e despesa (campo `kind` da API)
export const OUTSIDE = {
  transfer: { label: 'entre suas contas', hint: 'Transferência entre suas contas conectadas: o dinheiro só muda de conta, então não entra no total' },
  internal: { label: 'fora do total', hint: 'Pagamento de fatura: os gastos já contam no cartão, então não entra no total' },
  investment: { label: 'investimento', hint: 'Aplicação ou resgate: o dinheiro muda de lugar, então não é receita nem despesa' },
  extraordinary: { label: 'extraordinário', hint: 'Marcada como extraordinária (valor grande e pontual: carro, imóvel, empréstimo): fica fora da visão mensal e aparece em Patrimônio' },
}

// Lançamento da fatura importada em arquivo que a Pluggy ainda não trouxe (aba Validação)
export const PROVISIONAL_HINT = 'Veio do arquivo da fatura (aba Validação) e conta nos totais até a Pluggy trazer a transação, que entra no lugar dela'

// Conta com o final do cartão (cartões virtuais aparecem separados)
export const accountText = (t) => (t.card_number ? `${t.account_name ?? '—'} •• ${t.card_number}` : t.account_name ?? '—')
