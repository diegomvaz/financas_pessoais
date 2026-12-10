import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { anchorClass, useSortWithoutJump } from '../sortScroll'
import { dateShort, money } from '../format'
import { CLEAR, EMPTY_FILTERS, anyActive, applyFilters, isActive, monthOptions } from '../filters'
import { DEFAULT_SORT, isDefault, nextSort, sortRows } from '../sort'
import { useMediaQuery } from '../media'
import { DateFilter, DescriptionFilter, FilterButton, FilterChips, ValueFilter } from './ColumnFilters'
import { MobileFilters, MobileSort, SortHeader } from './TableControls'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

// Situação de cada linha da conferência (financas/statements.py), na ordem de gravidade
const STATUS = {
  only_file: { label: 'só no arquivo', variant: 'destructive',
    hint: 'Está no arquivo, mas não na Pluggy, que já trouxe compras de depois dessa data. Não conta nos totais' },
  only_api: { label: 'só na Pluggy', variant: 'destructive', hint: 'Veio pela Pluggy nesta fatura, mas não está no arquivo' },
  diff: { label: 'valor diferente', variant: 'destructive', hint: 'Está nos dois, com mais de 2 centavos de diferença' },
  provisional: { label: 'provisória', variant: 'default',
    hint: 'A Pluggy ainda não trouxe: virou uma transação provisória, que conta nos totais até ela chegar' },
  ok: { label: 'conferida', variant: 'secondary', hint: 'Está no arquivo e na Pluggy, com o mesmo valor (até 2 centavos de diferença)' },
}
const SEVERITY = Object.keys(STATUS)

// Valor do ponto de vista do bolso: negativo = gasto
const flowText = (v) => (v == null ? '—' : `${v > 0 ? '+' : '−'} ${money(Math.abs(v))}`)
// Mesma descrição dos dois lados (sem diferenciar maiúsculas e o "Parcela"): mostra uma só
const sameText = (a, b) => (a ?? '').toLowerCase().replace(/\s*-\s*parcela\s*/, ' ') === (b ?? '').toLowerCase()

// Linhas sem um dos lados vão para o fim, nos dois sentidos de um texto
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
const byText = (pick) => (a, b) => collator.compare(pick(a) ?? '', pick(b) ?? '')
const byNumber = (pick) => (a, b) => (pick(a) ?? 0) - (pick(b) ?? 0)

// Colunas. As chaves dos filtros são as da tabela de transações: a data, a descrição
// (as duas, do arquivo e da Pluggy) e o valor (o do arquivo, senão o da Pluggy)
const COLUMNS = [
  { key: 'date', label: 'Data', first: 'asc', className: 'w-24', compare: (a, b) => a.date.localeCompare(b.date) },
  { key: 'description', label: 'No arquivo', first: 'asc', compare: byText((r) => r.file?.description) },
  { key: 'api', label: 'Na Pluggy', first: 'asc', compare: byText((r) => r.api?.description) },
  { key: 'value', label: 'Arquivo', first: 'asc', align: 'right', className: 'w-32', compare: byNumber((r) => r.file?.amount) },
  { key: 'api_value', label: 'Pluggy', first: 'asc', align: 'right', className: 'w-32', compare: byNumber((r) => r.api?.flow) },
  { key: 'status', label: 'Situação', first: 'asc', className: 'w-36',
    compare: (a, b) => SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status) },
]
const BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c]))
const NAMES = { description: 'Descrição' }
// Nome de cada filtro (o da coluna do arquivo vale para os dois lados)
const FILTER_LABELS = { date: 'Data', description: 'Descrição', value: 'Valor' }
const FILTER_COLUMNS = COLUMNS.filter((c) => FILTER_LABELS[c.key]).map((c) => ({ ...c, label: FILTER_LABELS[c.key] }))
const MOBILE_SORTS = [
  { key: 'date', dir: 'asc', label: 'Data: mais antiga' },
  { key: 'date', dir: 'desc', label: 'Data: mais recente' },
  { key: 'value', dir: 'asc', label: 'Maiores gastos' },
  { key: 'description', dir: 'asc', label: 'Descrição (A–Z)' },
  { key: 'status', dir: 'asc', label: 'Situação: divergências primeiro' },
]
const label = () => ({ category: '', account: '' })  // sem filtros de lista

const rowKey = (r) => r.file?.key ?? r.api.id

/**
 * Linhas da conferência de uma fatura, com a busca, a ordenação e os filtros por coluna
 * da tabela de transações. `rows`: as linhas da API, já filtradas pela aba de situação.
 */
export default function StatementRows({ rows }) {
  const wide = useMediaQuery('(min-width: 768px)')
  // Campos que a busca, os filtros e a ordenação usam
  const all = useMemo(() => rows.map((r) => ({
    ...r,
    id: rowKey(r),
    date: (r.file ?? r.api).date,
    description: [r.file?.description, r.api?.description].filter(Boolean).join(' · '),
    flow: r.file?.amount ?? r.api.flow,
  })), [rows])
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
    return q ? all.filter((r) => r.description.toLowerCase().includes(q)) : all
  }, [all, query])
  const filtered = useMemo(() => applyFilters(searched, filters, label), [searched, filters])
  const { sort, setSort, minHeight: sortHeight } = useSortWithoutJump(DEFAULT_SORT, filtered, resultsRef)
  const sorted = useMemo(() => sortRows(filtered, sort, BY_KEY), [filtered, sort])
  const isDefaultSort = isDefault(sort)

  // A fatura cobre um mês e pouco (e as parcelas): a data se filtra por mês e intervalo
  const months = useMemo(() => monthOptions(all), [all])
  const sections = {
    date: <DateFilter filters={filters} set={set} months={months} />,
    description: <DescriptionFilter filters={filters} set={set} />,
    value: <ValueFilter filters={filters} set={set} />,
  }

  return (
    <div className="space-y-4">
      {/* No celular, a busca, os filtros e a ordenação ficam presos no topo ao rolar,
          como na lista de transações (a lista do celular não tem cabeçalho) */}
      <div className="sticky top-14 z-20 -mx-(--card-spacing) flex gap-2 bg-card px-(--card-spacing) py-2 md:static md:mx-0 md:px-0 md:py-0">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Buscar pela descrição do arquivo ou da Pluggy" value={query}
            onChange={(e) => setQuery(e.target.value)} onFocus={() => setHolding(true)} onBlur={() => setHolding(false)}
            className="pl-8" aria-label="Buscar lançamentos" />
        </div>
        <MobileFilters columns={FILTER_COLUMNS} active={anyActive(filters)} sections={sections} onOpenChange={setHolding} />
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
        {wide && (
          // Cabeçalho fixo ao rolar a página, logo abaixo da barra do app (h-14), como na
          // lista de transações. Sem overflow no contêiner (nem no card, que usa
          // overflow-clip): com ele, o sticky valeria só dentro da tabela
          <Table containerClassName="overflow-x-visible" className="table-fixed">
            <TableHeader className="sticky top-14 z-10 bg-card [&_tr]:border-b-0 [&_th]:shadow-[inset_0_-1px_0_var(--border)]">
              <TableRow>{COLUMNS.map(header)}</TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="tabular text-muted-foreground">{dateShort(r.date)}</TableCell>
                  <TableCell className="truncate" title={r.file?.description}>{r.file?.description ?? '—'}</TableCell>
                  <TableCell className="truncate text-muted-foreground" title={r.api?.description}>
                    {r.api ? <>
                      {sameText(r.file?.description, r.api.description) ? 'mesma descrição' : r.api.description}
                      {r.file && r.api.date !== r.file.date && <span className="tabular"> · {dateShort(r.api.date)}</span>}
                    </> : '—'}
                  </TableCell>
                  <TableCell className="tabular text-right">{flowText(r.file?.amount)}</TableCell>
                  <TableCell className={cn('tabular text-right', r.status === 'diff' && 'font-medium text-negative')}>
                    {flowText(r.api?.flow)}
                  </TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!wide && (
          <ul className="divide-y">
            {sorted.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{(r.file ?? r.api).description}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    <span className="tabular">{dateShort(r.date)}</span>
                    {r.status === 'diff' && <> · Pluggy <span className="tabular text-negative">{flowText(r.api.flow)}</span></>}
                    {r.file && r.api && !sameText(r.file.description, r.api.description) && <> · Pluggy: {r.api.description}</>}
                  </p>
                  <div className="mt-1"><StatusBadge status={r.status} /></div>
                </div>
                <span className="tabular text-sm font-medium whitespace-nowrap">{flowText(r.flow)}</span>
              </li>
            ))}
          </ul>
        )}
        {!sorted.length && <p className="py-6 text-center text-sm text-muted-foreground">Nada encontrado.</p>}
      </div>
    </div>
  )

  function header(c) {
    return (
      <SortHeader key={c.key} column={c} sort={sort} onSort={(key, multi) => setSort((s) => nextSort(s, key, multi, BY_KEY))}
        filter={sections[c.key] && (
          <FilterButton label={FILTER_LABELS[c.key]} active={isActive[c.key](filters)} onClear={() => set(CLEAR[c.key])}
            onOpenChange={setHolding} align={c.align === 'right' ? 'end' : 'start'}>
            {sections[c.key]}
          </FilterButton>
        )} />
    )
  }
}

function StatusBadge({ status }) {
  const s = STATUS[status]
  return <Badge variant={s.variant} className="font-normal" title={s.hint}>{s.label}</Badge>
}
