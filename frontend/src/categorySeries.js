import { categoryPt } from './format'

// Evolução das despesas de categorias escolhidas (o filtro de categoria da lista, que o
// clique numa barra de "Despesas por categoria" também marca). Cada mês da série da API
// traz `categories`, as despesas por categoria original; aqui elas são somadas pelo rótulo
// em português, como nas barras (ex.: Houseware e Shopping = Compras).

/** A série só com as despesas das categorias `labels` (rótulos da tela) em `expenses`. */
export function categoryExpenses(series, labels) {
  const chosen = new Set(labels)
  return series.map((s) => ({
    month: s.month,
    expenses: Math.round(Object.entries(s.categories ?? {})
      .filter(([category]) => chosen.has(categoryPt(category)))
      .reduce((sum, [, v]) => sum + v, 0) * 100) / 100,
  }))
}

/** As categorias escolhidas no título: até duas pelo nome, as outras contadas. */
export const categoriesText = (labels) =>
  (labels.length <= 2 ? labels.join(' e ') : `${labels.slice(0, 2).join(', ')} e mais ${labels.length - 2}`)

/**
 * Média de `values` (um valor por mês, na ordem de `series`) a partir do primeiro mês de
 * `series` com receita ou despesa: meses sem histórico não puxam a média para baixo.
 * null quando nenhum mês tem dados.
 */
export function averageFromFirstData(series, values) {
  const first = series.findIndex((s) => s.income || s.expenses)
  if (first < 0) return null
  const used = values.slice(first)
  return Math.round((used.reduce((sum, v) => sum + v, 0) / used.length) * 100) / 100
}

/**
 * Média mensal das despesas de cada categoria (rótulo da tela) nos meses de `series`, a
 * partir do primeiro mês com dados, como a linha de média do gráfico: { rótulo: média }.
 */
export function categoryAverages(series) {
  const labels = new Set(series.flatMap((s) => Object.keys(s.categories ?? {}).map(categoryPt)))
  return Object.fromEntries([...labels].map((label) => [label,
    averageFromFirstData(series, categoryExpenses(series, [label]).map((s) => s.expenses))]))
}
