import { ArrowDown, ArrowUp, ArrowUpDown, ListFilter } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TableHead } from '@/components/ui/table'
import { cn } from '@/lib/utils'

// Controles de tabela ordenável e filtrável, usados pela tabela de transações e pela
// de movimentações dos investimentos. `column`: { key, label, align?, className? }.

/** Cabeçalho de coluna: clique ordena (Ctrl+clique soma colunas) e o funil do filtro. */
export function SortHeader({ column, sort, onSort, filter }) {
  const i = sort.findIndex((s) => s.key === column.key)
  const active = i >= 0 ? sort[i] : null
  const Icon = active ? (active.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <TableHead
      className={cn(column.className, column.align === 'right' && 'text-right')}
      aria-sort={active && i === 0 ? (active.dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <div className={cn('flex items-center gap-0.5', column.align === 'right' && 'flex-row-reverse')}>
        <button
          type="button"
          onClick={(e) => onSort(column.key, e.ctrlKey || e.metaKey)}
          title="Clique para ordenar · Ctrl+clique para ordenar por mais de uma coluna"
          className={cn('group/sort -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground',
            'focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
            column.align === 'right' && 'flex-row-reverse', active ? 'text-foreground' : 'text-muted-foreground')}
        >
          {column.label}
          <Icon className={cn('size-3.5', !active && 'opacity-0 group-hover/sort:opacity-60')} aria-hidden="true" />
          {active && sort.length > 1 && (
            <span className="text-[10px] leading-none text-muted-foreground tabular" aria-label={`prioridade ${i + 1}`}>{i + 1}</span>
          )}
        </button>
        {filter}
      </div>
    </TableHead>
  )
}

/** Celular: sem cabeçalho de colunas, os filtros de todas ficam num botão só. */
export function MobileFilters({ columns, active, sections, onOpenChange }) {
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant={active ? 'secondary' : 'outline'} className="md:hidden" aria-label="Filtros">
          <ListFilter /> Filtros
        </Button>
      </PopoverTrigger>
      {/* sem foco automático ao abrir: o teclado do celular só aparece quando a pessoa
          toca num campo */}
      <PopoverContent align="end" className="max-h-[70vh] w-80 space-y-4 overflow-auto"
        onOpenAutoFocus={(e) => e.preventDefault()}>
        {columns.filter((c) => sections[c.key]).map((c) => (
          <section key={c.key} className="space-y-2">
            <p className="text-sm font-medium">{c.label}</p>
            {sections[c.key]}
          </section>
        ))}
      </PopoverContent>
    </Popover>
  )
}

const sortId = (s) => `${s.key}:${s.dir}`

/** Celular: ordenação por um menu, uma coluna por vez. `options`: [{ key, dir, label }]. */
export function MobileSort({ options, sort, onChange, active }) {
  // Ordem vinda da tabela com várias colunas: nenhuma opção marcada
  const value = sort.length === 1 ? sortId(sort[0]) : ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={active ? 'secondary' : 'outline'} size="icon" className="md:hidden" aria-label="Ordenar"
          title="Ordenar">
          <ArrowUpDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Ordenar por</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value}
          onValueChange={(v) => { const o = options.find((m) => sortId(m) === v); onChange([{ key: o.key, dir: o.dir }]) }}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={sortId(o)} value={sortId(o)}>{o.label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
