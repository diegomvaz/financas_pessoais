// Filtros por coluna da tabela de transações. Valor vazio = sem filtro.
// Funções puras: recebem os rótulos já resolvidos (categoria traduzida etc.).

export const EMPTY_FILTERS = {
  dayFrom: '',        // dia do mês (1–31)
  dayTo: '',
  description: '',    // contém (sem diferenciar maiúsculas e acentos)
  categories: [],     // categorias marcadas (rótulo exibido); vazio = todas
  accounts: [],       // contas marcadas; vazio = todas
  direction: 'all',   // 'all' | 'in' (entradas) | 'out' (saídas)
  min: '',            // valor absoluto mínimo, em reais
  max: '',
}

const fold = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))

export const isActive = {
  date: (f) => num(f.dayFrom) != null || num(f.dayTo) != null,
  description: (f) => f.description.trim() !== '',
  category: (f) => f.categories.length > 0,
  account: (f) => f.accounts.length > 0,
  value: (f) => f.direction !== 'all' || num(f.min) != null || num(f.max) != null,
}

// O que zera o filtro de cada coluna
export const CLEAR = {
  date: { dayFrom: '', dayTo: '' },
  description: { description: '' },
  category: { categories: [] },
  account: { accounts: [] },
  value: { direction: 'all', min: '', max: '' },
}

export const anyActive = (f) => Object.values(isActive).some((test) => test(f))

/**
 * Aplica os filtros. `label(t)` devolve { category, account } como aparecem na tela.
 * Valor: compara o valor absoluto; a direção vem de `flow` (positivo entrou).
 */
export function applyFilters(rows, f, label) {
  const from = num(f.dayFrom)
  const to = num(f.dayTo)
  const text = fold(f.description.trim())
  const cats = new Set(f.categories)
  const accs = new Set(f.accounts)
  const min = num(f.min)
  const max = num(f.max)
  return rows.filter((t) => {
    const day = Number(t.date.slice(8, 10))
    if (from != null && day < from) return false
    if (to != null && day > to) return false
    if (text && !fold(t.description).includes(text)) return false
    const l = label(t)
    if (cats.size && !cats.has(l.category)) return false
    if (accs.size && !accs.has(l.account)) return false
    if (f.direction === 'in' && !(t.flow > 0)) return false
    if (f.direction === 'out' && !(t.flow < 0)) return false
    const abs = Math.abs(t.flow)
    if (min != null && abs < min) return false
    if (max != null && abs > max) return false
    return true
  })
}

/** Opções de um filtro de lista: rótulos distintos com contagem, do mais frequente ao menos. */
export function optionsOf(rows, pick) {
  const counts = new Map()
  for (const t of rows) {
    const v = pick(t)
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    .map(([value, count]) => ({ value, count }))
}
