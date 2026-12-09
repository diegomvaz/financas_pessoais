import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { anchorClass, useSortWithoutJump } from '../sortScroll'
import { investmentSubtype, money } from '../format'
import { CLEAR, EMPTY_FILTERS, anyActive, applyFilters, isActive, monthOptions, optionsOf } from '../filters'
import { DEFAULT_SORT, isDefault, nextSort, sortRows } from '../sort'
import { useMediaQuery } from '../media'
import {
  DateFilter, DescriptionFilter, FilterButton, FilterChips, ListFilterSection, ValueFilter,
} from './ColumnFilters'
import { MobileFilters, MobileSort, SortHeader } from './TableControls'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 })
// dd/mm/aa: a lista cobre vários meses
const day = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const detail = (m) => [investmentSubtype(m.subtype), m.institution].filter(Boolean).join(' · ')
// quantidade × preço da cota, quando há preço (rendimento vem sem)
const quantity = (m) => (m.price ? `${number.format(m.quantity)} × ${money(m.price)}` : '')

// Colunas, com as mesmas chaves dos filtros da tabela de transações: a descrição é o
// nome do investimento, a categoria é o tipo e a conta é a instituição
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
const COLUMNS = [
  { key: 'date', label: 'Data', first: 'asc', className: 'w-24', compare: (a, b) => a.date.localeCompare(b.date) },
  { key: 'description', label: 'Investimento', first: 'asc', compare: (a, b) => collator.compare(a.name, b.name) },
  { key: 'category', label: 'Tipo', first: 'asc', className: 'w-28', compare: (a, b) => collator.compare(a.label, b.label) },
  { key: 'account', label: 'Instituição', first: 'asc', className: 'w-[16%]',
    compare: (a, b) => collator.compare(a.institution ?? '', b.institution ?? '') },
  { key: 'value', label: 'Valor', first: 'desc', align: 'right', className: 'w-36', compare: (a, b) => a.flow - b.flow },
]
const BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c]))
const NAMES = { description: 'Investimento', category: 'Tipo', account: 'Instituição' }
const MOBILE_SORTS = [
  { key: 'date', dir: 'asc', label: 'Data: mais antiga' },
  { key: 'date', dir: 'desc', label: 'Data: mais recente' },
  { key: 'value', dir: 'asc', label: 'Maiores aplicações' },
  { key: 'value', dir: 'desc', label: 'Maiores resgates' },
  { key: 'description', dir: 'asc', label: 'Investimento (A–Z)' },
  { key: 'category', dir: 'asc', label: 'Tipo (A–Z)' },
  { key: 'account', dir: 'asc', label: 'Instituição (A–Z)' },
]
// Rótulos como aparecem na tela (os filtros comparam por eles)
const label = (m) => ({ category: m.label, account: m.institution ?? '—' })

/**
 * Movimentações dos investimentos (aplicação, resgate, rendimento, imposto), com a
 * mesma busca, ordenação e filtros por coluna da tabela de transações. O valor é o
 * líquido com o sinal da conta: aplicação saiu (−), resgate e rendimento entraram (+).
 * `selected`: a chave de uma linha da composição; mostra só as dela, com o resumo do
 * período e um botão para ver todas.
 */
export default function InvestmentMovements({ movements, selected, onClear }) {
  const wide = useMediaQuery('(min-width: 768px)')
  // `description` nos filtros e na busca: o nome do investimento
  const rows = useMemo(() => movements.map((m) => ({ ...m, description: m.name })), [movements])
  const base = useMemo(() => (selected ? rows.filter((m) => m.key === selected) : rows), [rows, selected])
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const set = (partial) => setFilters((f) => ({ ...f, ...partial }))
  // Enquanto um filtro ou a busca está em uso, os resultados mantêm a altura (a página
  // não pula para cima a cada letra), como na tabela de transações
  const [holding, setHolding] = useState(false)
  const resultsRef = useRef(null)
  const heldHeight = useRef(0)
  useLayoutEffect(() => {
    if (!holding && resultsRef.current) heldHeight.current = resultsRef.current.offsetHeight
  })

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return base
    return base.filter((m) => [m.name, m.label, m.institution].some((s) => s?.toLowerCase().includes(q)))
  }, [base, query])
  const filtered = useMemo(() => applyFilters(searched, filters, label), [searched, filters])

  // Trocar a ordem não faz a página pular (ver sortScroll.js)
  const { sort, setSort, minHeight: sortHeight } = useSortWithoutJump(DEFAULT_SORT, filtered, resultsRef)
  const sorted = useMemo(() => sortRows(filtered, sort, BY_KEY), [filtered, sort])
  const isDefaultSort = isDefault(sort)

  // Opções das listas: de todas as movimentações, para não sumirem ao filtrar
  const typeOptions = useMemo(() => optionsOf(rows, (m) => label(m).category), [rows])
  const institutionOptions = useMemo(() => optionsOf(rows, (m) => label(m).account), [rows])
  // 12 meses: a data se filtra por mês e por intervalo de datas, e não por dia do mês
  const months = useMemo(() => monthOptions(rows), [rows])
  const sections = {
    date: <DateFilter filters={filters} set={set} months={months} />,
    description: <DescriptionFilter filters={filters} set={set} />,
    category: <ListFilterSection options={typeOptions} selected={filters.categories}
      onChange={(categories) => set({ categories })} />,
    account: <ListFilterSection options={institutionOptions} selected={filters.accounts}
      onChange={(accounts) => set({ accounts })} />,
    value: <ValueFilter filters={filters} set={set} />,
  }

  if (!movements.length) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma movimentação no período.</p>
  }
  const total = (type) => base.filter((m) => m.type === type).reduce((s, m) => s + m.amount, 0)
  const summary = [['aplicado', total('BUY')], ['resgatado', total('SELL')], ['rendimentos', total('INTEREST')]]
    .filter(([, v]) => v)

  return (
    <div className="space-y-4">
      {selected && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <Button variant="secondary" size="sm" onClick={onClear} className="h-7 gap-1.5"
            title="Ver as movimentações de todos os investimentos">
            {base[0]?.name ?? 'Investimento'} <X className="size-3.5" aria-label="tirar o filtro" />
          </Button>
          {summary.length > 0 && (
            <span className="text-muted-foreground">
              {summary.map(([name, v]) => `${name} ${money(v)}`).join(' · ')} no período
            </span>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Buscar por investimento, tipo ou instituição" value={query}
            onChange={(e) => setQuery(e.target.value)} onFocus={() => setHolding(true)} onBlur={() => setHolding(false)}
            className="pl-8" aria-label="Buscar movimentações" />
        </div>
        <MobileFilters columns={COLUMNS} active={anyActive(filters)} sections={sections} onOpenChange={setHolding} />
        <MobileSort options={MOBILE_SORTS} sort={sort} onChange={setSort} active={!isDefaultSort} />
      </div>
      {wide && !isDefaultSort && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setSort(DEFAULT_SORT)}
            className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            Voltar à ordem por data
          </button>
        </div>
      )}
      <FilterChips filters={filters} set={set} shown={filtered.length} total={searched.length} names={NAMES} />

      <div ref={resultsRef} className={anchorClass}
        style={{ minHeight: Math.max(holding ? heldHeight.current : 0, sortHeight) || undefined }}>
        {!wide && (
          <ul className="divide-y">
            {sorted.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium" title={m.name}>{m.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    <span className="tabular">{day(m.date)}</span> · {m.label}{quantity(m) && ` · ${quantity(m)}`}
                  </p>
                </div>
                <Amount m={m} className="text-sm" />
              </li>
            ))}
          </ul>
        )}
        {wide && (
          // Cabeçalho fixo ao rolar a página, logo abaixo da barra do app (h-14). Sem
          // overflow no contêiner: com ele, o sticky valeria só dentro da tabela
          <Table containerClassName="overflow-x-visible" className="table-fixed">
            <TableHeader className="sticky top-14 z-10 bg-card [&_tr]:border-b-0 [&_th]:shadow-[inset_0_-1px_0_var(--border)]">
              <TableRow>
                {COLUMNS.slice(0, 4).map((c) => header(c))}
                <TableHead className="w-44 text-right">Quantidade</TableHead>
                {header(BY_KEY.value)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="tabular text-muted-foreground">{day(m.date)}</TableCell>
                  <TableCell className="min-w-0">
                    <span className="block truncate" title={m.name}>{m.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{investmentSubtype(m.subtype)}</span>
                  </TableCell>
                  <TableCell>{m.label}</TableCell>
                  <TableCell className="truncate text-muted-foreground" title={detail(m)}>{m.institution ?? '—'}</TableCell>
                  <TableCell className="tabular truncate text-right text-muted-foreground">{quantity(m)}</TableCell>
                  <TableCell className="text-right"><Amount m={m} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!sorted.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {selected && !base.length ? 'Nenhuma movimentação deste investimento no período.' : 'Nada encontrado.'}
          </p>
        )}
      </div>
    </div>
  )

  function header(c) {
    return (
      <SortHeader key={c.key} column={c} sort={sort} onSort={(key, multi) => setSort((s) => nextSort(s, key, multi, BY_KEY))}
        filter={(
          <FilterButton label={c.label} active={isActive[c.key](filters)} onClear={() => set(CLEAR[c.key])}
            onOpenChange={setHolding} align={c.align === 'right' ? 'end' : 'start'}>
            {sections[c.key]}
          </FilterButton>
        )} />
    )
  }
}

// Valor com o sinal da conta, como nas transações: entrou em verde
function Amount({ m, className }) {
  return (
    <span className={cn('tabular whitespace-nowrap', m.flow > 0 && 'text-positive', className)}>
      {m.flow > 0 ? '+' : '−'} {money(Math.abs(m.flow))}
    </span>
  )
}
