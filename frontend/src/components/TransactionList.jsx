import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { categoryPt, dateShort, dayHeader, money } from '../format'
import { DEFAULT_SORT, nextSort, sortRows } from '../sort'

// Transações fora dos totais de receita e despesa (campo `kind` da API)
const OUTSIDE = {
  transfer: { label: 'entre suas contas', hint: 'Transferência entre suas contas conectadas: o dinheiro só muda de conta, então não entra no total' },
  internal: { label: 'fora do total', hint: 'Pagamento de fatura: os gastos já contam no cartão, então não entra no total' },
  investment: { label: 'investimento', hint: 'Aplicação ou resgate: o dinheiro muda de lugar, então não é receita nem despesa' },
}

// Categoria dada por uma regra sua (financas/rules.py) em vez da Pluggy
const ruleHint = (t) => (t.category !== t.pluggy_category
  ? `Categoria por regra sua (Pluggy: ${categoryPt(t.pluggy_category) ?? 'sem categoria'})`
  : undefined)

function Amount({ t, className }) {
  // `flow`: positivo entrou, negativo saiu (do ponto de vista do seu bolso)
  return (
    <span className={cn('tabular font-medium whitespace-nowrap', t.flow > 0 && 'text-positive', className)}>
      {t.flow > 0 ? '+' : '−'} {money(Math.abs(t.flow))}
    </span>
  )
}

function Tags({ t }) {
  return (
    <>
      {t.status === 'PENDING' && <Badge variant="outline" className="font-normal">pendente</Badge>}
      {OUTSIDE[t.kind] && (
        <Badge variant="secondary" className="font-normal" title={OUTSIDE[t.kind].hint}>{OUTSIDE[t.kind].label}</Badge>
      )}
    </>
  )
}

// Colunas ordenáveis da tabela. `first`: sentido do primeiro clique.
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
const COLUMNS = [
  { key: 'date', label: 'Data', first: 'desc', className: 'w-24', compare: (a, b) => a.date.localeCompare(b.date) },
  { key: 'description', label: 'Descrição', first: 'asc', compare: (a, b) => collator.compare(a.description ?? '', b.description ?? '') },
  { key: 'category', label: 'Categoria', first: 'asc',
    compare: (a, b) => collator.compare(categoryPt(a.category) ?? '', categoryPt(b.category) ?? '') },
  { key: 'account', label: 'Conta', first: 'asc', compare: (a, b) => collator.compare(a.account_name ?? '', b.account_name ?? '') },
  { key: 'value', label: 'Valor', first: 'desc', align: 'right', compare: (a, b) => a.flow - b.flow },
]
const BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c]))
function SortHeader({ column, sort, onSort }) {
  const i = sort.findIndex((s) => s.key === column.key)
  const active = i >= 0 ? sort[i] : null
  const Icon = active ? (active.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <TableHead
      className={cn(column.className, column.align === 'right' && 'text-right')}
      aria-sort={active && i === 0 ? (active.dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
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
    </TableHead>
  )
}

// Transações do mês: tabela em telas largas, lista agrupada por dia no celular.
export default function TransactionList({ transactions }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState(DEFAULT_SORT)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return transactions
    return transactions.filter((t) =>
      [t.description, categoryPt(t.category), t.account_name].some((s) => s?.toLowerCase().includes(q)))
  }, [transactions, query])

  const sorted = useMemo(() => sortRows(filtered, sort, BY_KEY), [filtered, sort])
  const isDefaultSort = sort.length === 1 && sort[0].key === 'date' && sort[0].dir === 'desc'

  const byDay = useMemo(() => {
    const groups = new Map()
    for (const t of filtered) {
      const day = t.date.slice(0, 10)
      if (!groups.has(day)) groups.set(day, [])
      groups.get(day).push(t)
    }
    return [...groups]
  }, [filtered])

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Buscar por descrição, categoria ou conta"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-8"
          aria-label="Buscar transações"
        />
      </div>

      {!filtered.length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {transactions.length ? 'Nenhuma transação encontrada.' : 'Nenhuma transação neste mês.'}
        </p>
      )}

      {/* Celular: lista por dia */}
      <div className="space-y-5 md:hidden">
        {byDay.map(([day, items]) => (
          <section key={day}>
            <h3 className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{dayHeader(day)}</h3>
            <ul className="divide-y">
              {items.map((t) => (
                <li key={t.id} className={cn('flex items-start justify-between gap-3 py-2.5', (t.kind === 'internal' || t.kind === 'transfer') && 'opacity-60')}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{t.description}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {categoryPt(t.category)} · {t.account_name}
                      {t.status === 'PENDING' && <> · <span className="text-foreground/70">pendente</span></>}
                      {OUTSIDE[t.kind] && <> · {OUTSIDE[t.kind].label}</>}
                    </p>
                  </div>
                  <Amount t={t} className="text-sm" />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Telas largas: tabela */}
      {filtered.length > 0 && (
        <div className="hidden md:block">
          {!isDefaultSort && (
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Ordenado por {sort.map((x) => `${BY_KEY[x.key].label.toLowerCase()} (${x.dir === 'asc' ? 'crescente' : 'decrescente'})`).join(', depois ')}
              </span>
              <button type="button" className="underline-offset-2 hover:text-foreground hover:underline" onClick={() => setSort(DEFAULT_SORT)}>
                Voltar à ordem por data
              </button>
            </div>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                {COLUMNS.map((c) => (
                  <SortHeader key={c.key} column={c} sort={sort} onSort={(key, multi) => setSort((s) => nextSort(s, key, multi, BY_KEY))} />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((t) => (
                <TableRow key={t.id} className={cn((t.kind === 'internal' || t.kind === 'transfer') && 'text-muted-foreground')}>
                  <TableCell className="tabular text-muted-foreground">{dateShort(t.date).slice(0, 5)}</TableCell>
                  <TableCell className="max-w-72">
                    <div className="flex items-center gap-2">
                      <span className="truncate">{t.description}</span>
                      <Tags t={t} />
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground" title={ruleHint(t)}>{categoryPt(t.category)}</TableCell>
                  <TableCell className="max-w-40 truncate text-muted-foreground">{t.account_name}</TableCell>
                  <TableCell className="text-right"><Amount t={t} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
