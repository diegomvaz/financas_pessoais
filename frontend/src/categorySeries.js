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
