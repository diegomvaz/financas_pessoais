// Ordenação por várias colunas (tabela de transações).
// `columns`: { chave: { first: 'asc' | 'desc', compare(a, b) } }
export const DEFAULT_SORT = [{ key: 'date', dir: 'desc' }]
const opposite = (dir) => (dir === 'asc' ? 'desc' : 'asc')

/**
 * Próxima ordenação ao clicar numa coluna.
 * - Clique: ordena só por ela; se já era a única, inverte o sentido.
 * - Ctrl+clique (⌘ no Mac): soma a coluna às outras; de novo inverte; na terceira, tira.
 */
export function nextSort(sort, key, multi, columns) {
  const current = sort.find((s) => s.key === key)
  if (!multi) {
    return [{ key, dir: current && sort.length === 1 ? opposite(current.dir) : columns[key].first }]
  }
  if (!current) return [...sort, { key, dir: columns[key].first }]
  if (current.dir === columns[key].first) return sort.map((s) => (s.key === key ? { key, dir: opposite(s.dir) } : s))
  const rest = sort.filter((s) => s.key !== key)
  return rest.length ? rest : DEFAULT_SORT
}

export function sortRows(rows, sort, columns) {
  return [...rows].sort((a, b) => {  // sort é estável: empates mantêm a ordem anterior
    for (const { key, dir } of sort) {
      const c = columns[key].compare(a, b)
      if (c) return dir === 'asc' ? c : -c
    }
    return 0
  })
}
