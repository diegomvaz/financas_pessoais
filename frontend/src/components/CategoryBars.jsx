import { memo, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { categoryPt, money } from '../format'

const TOP = 7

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
export default memo(function CategoryBars({ categories: raw }) {
  const [all, setAll] = useState(false)
  const categories = useMemo(() => byLabel(raw), [raw])
  if (!categories.length) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma despesa neste mês.</p>
  }
  const total = categories.reduce((s, c) => s + c.total, 0)
  const max = categories[0].total
  const shown = all ? categories : categories.slice(0, TOP)

  return (
    <div className="space-y-3.5">
      {shown.map((c) => (
        <div key={c.label} title={`${c.count} transações`}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{c.label}</span>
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
        </div>
      ))}
      {categories.length > TOP && (
        <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setAll((v) => !v)}>
          {all ? 'Mostrar menos' : `Ver todas as ${categories.length} categorias`}
        </Button>
      )}
    </div>
  )
})
