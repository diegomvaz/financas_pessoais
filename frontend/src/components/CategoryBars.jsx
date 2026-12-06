import { memo, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { categoryPt, money } from '../format'

// Junta as categorias de mesmo rótulo (ex.: Houseware e Shopping = Compras)
const byLabel = (list) => {
  const groups = new Map()
  for (const c of list) {
    const label = categoryPt(c.category)
    const g = groups.get(label) ?? { label, total: 0, count: 0 }
    g.total += c.total
    g.count += c.count
    groups.set(label, g)
  }
  return [...groups.values()].sort((a, b) => b.total - a.total)
}

// Despesas por categoria: barra proporcional à maior, valor e % do total.
// Clicar numa categoria chama `onSelect(rótulo)` (o painel filtra a lista de transações);
// `selected` são as categorias filtradas, que ficam em destaque.
// A lista mostra cerca de 6 categorias e rola para ver o resto; a metade da
// última linha visível indica que há mais.
const NONE = []
export default memo(function CategoryBars({ categories: raw, selected = NONE, onSelect }) {
  const categories = useMemo(() => byLabel(raw), [raw])
  if (!categories.length) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma despesa neste mês.</p>
  }
  const total = categories.reduce((s, c) => s + c.total, 0)
  const max = categories[0].total

  return (
    // -mx-2/px-2: espaço para o fundo das linhas, que passa 0,5rem de cada lado
    <div className="-mx-2 max-h-[19.5rem] space-y-0.5 overflow-y-auto overscroll-contain px-2">
      {categories.map((c) => {
        const active = selected.includes(c.label)
        return (
          <button key={c.label} type="button" onClick={() => onSelect?.(c.label)} aria-pressed={active}
            title={`${c.count} transações · ${active ? 'clique para tirar o filtro' : 'clique para ver na lista'}`}
            className={cn('-mx-2 block w-[calc(100%+1rem)] cursor-pointer rounded-md px-2 py-1.5 text-left transition-[opacity,background-color]',
              'hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 focus-visible:outline-none',
              active && 'bg-muted/60', selected.length > 0 && !active && 'opacity-50 hover:opacity-100')}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className={cn('truncate', active && 'font-medium')}>{c.label}</span>
              <span className="shrink-0 tabular">
                <span className="font-medium">{money(c.total)}</span>
                <span className="ml-1.5 inline-block w-9 text-right text-xs text-muted-foreground">
                  {Math.round((c.total / total) * 100)}%
                </span>
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-expense" style={{ width: `${(c.total / max) * 100}%` }} />
            </div>
          </button>
        )
      })}
    </div>
  )
})
