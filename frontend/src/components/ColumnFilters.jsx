import { useState } from 'react'
import { ListFilter, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { dateShort, money, monthShort } from '../format'
import { CLEAR, EMPTY_FILTERS, isActive } from '../filters'

// Peças dos filtros por coluna. Cada seção recebe `filters` e `set(parcial)`.

/** Botão de funil no cabeçalho da coluna, que abre o filtro dela. */
export function FilterButton({ label, active, onClear, onOpenChange, children, align = 'start' }) {
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost" size="icon-xs"
          className={cn('relative', active ? 'text-foreground' : 'text-muted-foreground/60 hover:text-foreground')}
          aria-label={`Filtrar ${label.toLowerCase()}${active ? ' (filtro ativo)' : ''}`}
          title={`Filtrar ${label.toLowerCase()}`}
        >
          <ListFilter />
          {active && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-income" aria-hidden="true" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-72 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">Filtrar {label.toLowerCase()}</p>
          {active && (
            <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={onClear}>Limpar</Button>
          )}
        </div>
        {children}
      </PopoverContent>
    </Popover>
  )
}

/**
 * Data. Numa lista de um mês só, por dia do mês; com `months` (as opções de
 * `monthOptions`, numa lista de vários meses), pelos meses marcados e por um
 * intervalo de datas, limitado aos meses da lista.
 */
export function DateFilter({ filters, set, months }) {
  const day = (v) => v.replace(/\D/g, '').slice(0, 2)
  if (months) {
    const first = months[0]?.value
    const last = months.at(-1)?.value
    const [y, m] = (last ?? '').split('-').map(Number)
    const lastDay = last && `${last}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
    return (
      <div className="space-y-3">
        <ListFilterSection options={months} selected={filters.months} format={monthShort}
          onChange={(months) => set({ months })} none="Nada marcado = todos os meses." />
        <div className="grid grid-cols-[auto_1fr] items-center gap-2 text-sm">
          <span className="text-muted-foreground">De</span>
          <Input type="date" value={filters.dateFrom} min={first && `${first}-01`} max={filters.dateTo || lastDay}
            onChange={(e) => set({ dateFrom: e.target.value })} aria-label="Data inicial" />
          <span className="text-muted-foreground">Até</span>
          <Input type="date" value={filters.dateTo} min={filters.dateFrom || (first && `${first}-01`)} max={lastDay}
            onChange={(e) => set({ dateTo: e.target.value })} aria-label="Data final" />
        </div>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">Do dia</span>
      <Input inputMode="numeric" className="w-16" placeholder="1" value={filters.dayFrom}
        onChange={(e) => set({ dayFrom: day(e.target.value) })} aria-label="Do dia" />
      <span className="text-muted-foreground">ao</span>
      <Input inputMode="numeric" className="w-16" placeholder="31" value={filters.dayTo}
        onChange={(e) => set({ dayTo: day(e.target.value) })} aria-label="Até o dia" />
    </div>
  )
}

// Sem autoFocus: no popover da coluna (computador) o Radix já foca o primeiro campo;
// no botão Filtros do celular, o foco automático abriria o teclado sem a pessoa pedir
export function DescriptionFilter({ filters, set }) {
  return (
    <Input placeholder="Contém…" value={filters.description}
      onChange={(e) => set({ description: e.target.value })} aria-label="Descrição contém" />
  )
}

/** Lista de opções com caixas de marcar (categorias, contas, meses). `format`: o texto de cada valor. */
export function ListFilterSection({ options, selected, onChange, format = (v) => v, none = 'Nada marcado = todas.' }) {
  const [q, setQ] = useState('')
  const chosen = new Set(selected)
  const shown = q ? options.filter((o) => format(o.value).toLowerCase().includes(q.toLowerCase())) : options
  const toggle = (value) => onChange(chosen.has(value) ? selected.filter((v) => v !== value) : [...selected, value])
  return (
    <div className="space-y-2">
      {options.length > 8 && (
        <Input placeholder="Procurar…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Procurar opção" />
      )}
      <ul className="max-h-60 space-y-0.5 overflow-auto pr-1">
        {shown.map((o) => (
          <li key={o.value}>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted">
              <Checkbox checked={chosen.has(o.value)} onCheckedChange={() => toggle(o.value)} />
              <span className="flex-1 truncate">{format(o.value)}</span>
              <span className="text-xs text-muted-foreground tabular">{o.count}</span>
            </label>
          </li>
        ))}
        {!shown.length && <li className="px-1.5 py-1 text-sm text-muted-foreground">Nada encontrado.</li>}
      </ul>
      <p className="text-xs text-muted-foreground">{none}</p>
    </div>
  )
}

export function ValueFilter({ filters, set }) {
  const money = (v) => v.replace(/[^\d,.]/g, '').replace(',', '.')
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Tipo">
        {[['all', 'Todas'], ['in', 'Entradas'], ['out', 'Saídas']].map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={filters.direction === v}
            onClick={() => set({ direction: v })}
            className={cn('rounded-md px-2 py-1 text-sm',
              filters.direction === v ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
            {l}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">De R$</span>
        <Input inputMode="decimal" className="w-24" placeholder="0" value={filters.min}
          onChange={(e) => set({ min: money(e.target.value) })} aria-label="Valor mínimo" />
        <span className="text-muted-foreground">a</span>
        <Input inputMode="decimal" className="w-24" placeholder="sem limite" value={filters.max}
          onChange={(e) => set({ max: money(e.target.value) })} aria-label="Valor máximo" />
      </div>
      <p className="text-xs text-muted-foreground">Compara o valor sem sinal.</p>
    </div>
  )
}

// Nomes das colunas nas etiquetas; outra tabela pode trocá-los (`names` em FilterChips)
const NAMES = { description: 'Descrição', category: 'Categoria', account: 'Conta' }

function chipText(key, f, names = NAMES) {
  const list = (items) => (items.length <= 2 ? items.join(', ') : `${items.slice(0, 2).join(', ')} +${items.length - 2}`)
  switch (key) {
    case 'date': {
      const parts = []
      if (f.dayFrom || f.dayTo) parts.push(`dias ${f.dayFrom || '1'}–${f.dayTo || '31'}`)
      if (f.months.length) parts.push(list([...f.months].sort().map(monthShort)))
      if (f.dateFrom && f.dateTo) parts.push(`${dateShort(f.dateFrom)} a ${dateShort(f.dateTo)}`)
      else if (f.dateFrom) parts.push(`desde ${dateShort(f.dateFrom)}`)
      else if (f.dateTo) parts.push(`até ${dateShort(f.dateTo)}`)
      return `Data: ${parts.join(', ')}`
    }
    case 'description': return `${names.description} contém “${f.description.trim()}”`
    case 'category': return `${names.category}: ${list(f.categories)}`
    case 'account': return `${names.account}: ${list(f.accounts)}`
    case 'value': {
      const parts = []
      if (f.direction !== 'all') parts.push(f.direction === 'in' ? 'entradas' : 'saídas')
      if (f.min !== '') parts.push(`≥ ${money(Number(f.min))}`)
      if (f.max !== '') parts.push(`≤ ${money(Number(f.max))}`)
      return `Valor: ${parts.join(', ')}`
    }
    default: return key
  }
}

/** Filtros ativos como etiquetas removíveis, com "Limpar filtros". */
export function FilterChips({ filters, set, shown, total, names = NAMES }) {
  const active = Object.keys(isActive).filter((k) => isActive[k](filters))
  if (!active.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">Mostrando {shown} de {total}:</span>
      {active.map((k) => (
        <Badge key={k} variant="secondary" className="gap-1 pr-1 font-normal">
          {chipText(k, filters, names)}
          <button type="button" className="rounded-sm p-0.5 hover:bg-background" onClick={() => set(CLEAR[k])}
            aria-label={`Remover filtro: ${chipText(k, filters, names)}`}>
            <X className="size-3" />
          </button>
        </Badge>
      ))}
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => set(EMPTY_FILTERS)}>
        Limpar filtros
      </Button>
    </div>
  )
}
