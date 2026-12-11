import { memo, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { categoryPt, money } from '../format'
import { ExtraLegend } from './MonthlyChart'

// Junta as categorias de mesmo rótulo (ex.: Houseware e Shopping = Compras)
const byLabel = (list) => {
  const groups = new Map()
  for (const c of list) {
    const label = categoryPt(c.category)
    const g = groups.get(label) ?? { label, net: 0, count: 0, extra: 0 }
    g.net += c.total
    g.count += c.count
    g.extra += c.extra ?? 0
    groups.set(label, g)
  }
  return [...groups.values()].map((g) => ({ ...g, total: Math.abs(g.net) })).sort((a, b) => b.total - a.total)
}

// Despesas por categoria: barra proporcional à maior, valor e % do total.
// Clicar numa categoria chama `onSelect(rótulo)` (o painel filtra a lista de transações);
// `selected` são as categorias filtradas, que ficam em destaque.
// A lista mostra cerca de 6 categorias e rola para ver o resto; a metade da
// última linha visível indica que há mais.
// `signed`: valores com sinal (positivo = entrou, negativo = saiu), como nos
// extraordinários; a barra e a % usam o valor absoluto, a cor diz a direção.
// `averages` ({ rótulo: média mensal }, opcional): compara cada categoria com a média dela —
// um traço na barra marca a média e, ao lado do nome, quanto o valor ficou acima (vermelho)
// ou abaixo (verde) dela; perto da média (até 5%), "na média".
// `extra` em cada categoria (com "Incluir extraordinárias"): a parte extraordinária do
// total, empilhada na barra em --extra-segment, com uma legenda acima da lista.
const NONE = []
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 })

function VsAverage({ value, average }) {
  if (!average) return null
  const diff = (value - average) / average
  if (Math.abs(diff) < 0.05) return <span className="shrink-0 text-xs text-muted-foreground">na média</span>
  return (
    <span className={cn('shrink-0 text-xs tabular', diff > 0 ? 'text-negative' : 'text-positive')}>
      {diff > 0 ? '↑' : '↓'} {pct.format(Math.abs(diff))}
    </span>
  )
}

export default memo(function CategoryBars({ categories: raw, selected = NONE, onSelect, signed = false,
  averages, empty = 'Nenhuma despesa neste mês.' }) {
  const categories = useMemo(() => byLabel(raw), [raw])
  if (!categories.length) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
  }
  const total = categories.reduce((s, c) => s + c.total, 0)
  const avgOf = (c) => averages?.[c.label] ?? null
  // a escala também cabe as médias, para o traço não sair da barra
  const max = Math.max(categories[0].total, ...categories.map((c) => avgOf(c) ?? 0))
  const stacked = !signed && categories.some((c) => c.extra > 0)

  return (
    <div className="space-y-2">
    {stacked && <ExtraLegend normal="var(--expense)" />}
    {/* -mx-2/px-2: espaço para o fundo das linhas, que passa 0,5rem de cada lado */}
    <div className="-mx-2 max-h-[19.5rem] space-y-0.5 overflow-y-auto overscroll-contain px-2">
      {categories.map((c) => {
        const active = selected.includes(c.label)
        const average = avgOf(c)
        return (
          <button key={c.label} type="button" onClick={() => onSelect?.(c.label)} aria-pressed={active}
            title={`${c.count} transações${stacked && c.extra > 0 ? ` · normais: ${money(c.total - c.extra)} · extraordinárias: ${money(c.extra)}` : ''}${average ? ` · média 12 meses: ${money(average)}` : ''} · ${active ? 'clique para tirar o filtro' : 'clique para ver na lista'}`}
            className={cn('-mx-2 block w-[calc(100%+1rem)] cursor-pointer rounded-md px-2 py-1.5 text-left transition-[opacity,background-color]',
              'hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 focus-visible:outline-none',
              active && 'bg-muted/60', selected.length > 0 && !active && 'opacity-50 hover:opacity-100')}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className={cn('truncate', active && 'font-medium')}>{c.label}</span>
                <VsAverage value={c.total} average={average} />
              </span>
              <span className="shrink-0 tabular">
                <span className={cn('font-medium', signed && c.net > 0 && 'text-positive')}>
                  {signed && (c.net > 0 ? '+ ' : '− ')}{money(c.total)}
                </span>
                <span className="ml-1.5 inline-block w-9 text-right text-xs text-muted-foreground">
                  {Math.round((c.total / total) * 100)}%
                </span>
              </span>
            </div>
            <div className="relative flex h-2.5 bg-muted">
              {/* empilhada: a parte normal e, separada por 1px, a extraordinária */}
              <div className={cn('h-full', signed && c.net > 0 ? 'bg-income' : 'bg-expense')}
                style={{ width: `${((stacked ? c.total - c.extra : c.total) / max) * 100}%` }} />
              {stacked && c.extra > 0 && (
                <div className="h-full border-l border-card bg-(--extra-segment)" style={{ width: `${(c.extra / max) * 100}%` }} />
              )}
              {average > 0 && (
                <div className="absolute -top-1 h-4.5 w-0.5 -translate-x-1/2 bg-foreground/80"
                  style={{ left: `${(average / max) * 100}%` }} />
              )}
            </div>
          </button>
        )
      })}
    </div>
    </div>
  )
})
