// Ordenação por várias colunas (tabela de transações).
// `columns`: { chave: { first: 'asc' | 'desc', compare(a, b) } }
// Padrão: por data, da mais antiga para a mais recente
export const DEFAULT_SORT = [{ key: 'date', dir: 'asc' }]
export const isDefault = (sort) => sort.length === 1 && sort[0].key === DEFAULT_SORT[0].key && sort[0].dir === DEFAULT_SORT[0].dir
const opposite = (dir) => (dir === 'asc' ? 'desc' : 'asc')

/**
 * Próxima ordenação ao clicar numa coluna.
 * - Clique: ordena só por ela; o segundo inverte o sentido; o terceiro volta à
 *   ordem padrão. Na coluna da ordem padrão (data), o segundo clique já volta a ela.
 * - Ctrl+clique (⌘ no Mac): soma a coluna às outras; de novo inverte; na terceira, tira.
 */
export function nextSort(sort, key, multi, columns) {
  const current = sort.find((s) => s.key === key)
  if (!multi) {
    if (!current || sort.length > 1) return [{ key, dir: columns[key].first }]
    return current.dir === columns[key].first ? [{ key, dir: opposite(current.dir) }] : DEFAULT_SORT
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
