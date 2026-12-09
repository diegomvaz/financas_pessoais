import { useState } from 'react'

// Receitas na visão Mensal e no Patrimônio: média mensal de 12 meses (padrão) ou a do próprio
// mês. A escolha fica salva no navegador e vale para as duas telas.
const KEY = 'financas.incomeMode'

export function useIncomeMode() {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(KEY) === 'month' ? 'month' : 'avg' } catch { return 'avg' }
  })
  const change = (value) => {
    setMode(value)
    try { localStorage.setItem(KEY, value) } catch { /* modo privado: vale só nesta sessão */ }
  }
  return [mode, change]
}

const round2 = (v) => Math.round(v * 100) / 100

// Série do Patrimônio (GET /api/wealth) com as receitas pela média do período (o total
// dividido pelos meses, a mesma em todos): o economizado de cada mês passa a ser média de
// receitas − despesas, e somado nos 12 meses dá o mesmo que pelas receitas do mês. A
// sobra acompanha. O patrimônio não muda: é o dinheiro real.
export function wealthByIncomeMode(series, mode) {
  if (mode !== 'avg') return series
  return series.map((s) => {
    const result = round2(s.income_avg - s.expenses)
    return { ...s, income: s.income_avg, result, free: round2(result - s.invested - s.extraordinary) }
  })
}
