import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ListFilter, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { categoryPt, dateShort, dayHeader, money } from '../format'
import { DEFAULT_SORT, nextSort, sortRows } from '../sort'
import { CLEAR, applyFilters, anyActive, isActive, optionsOf } from '../filters'
import {
  DateFilter, DescriptionFilter, FilterButton, FilterChips, ListFilterSection, ValueFilter,
} from './ColumnFilters'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import CategoryPicker from './CategoryPicker'
import { useMediaQuery } from '../media'
import { OUTSIDE, accountText } from '../transactions'
import TransactionDetail from './TransactionDetail'

// Descrição clicável: abre os detalhes (também pelo teclado)
function DetailButton({ t, onOpen, className }) {
  return (
    <button type="button" onClick={() => onOpen(t)} title="Ver detalhes"
      className={cn('min-w-0 rounded-sm text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
        'underline-offset-2', className)}>
      {t.description}
    </button>
  )
}

// De onde veio a categoria: escolhida por você, regra sua (financas/rules.py) ou Pluggy
const ruleHint = (t) => {
  const pluggy = `Pluggy: ${categoryPt(t.pluggy_category)}`
  if (t.category_source === 'manual') return `Categoria escolhida por você (${pluggy})`
  if (t.category_source === 'rule') return `Categoria por regra sua (${pluggy})`
  return undefined
}

function Amount({ t, className }) {
  // `flow`: positivo entrou, negativo saiu (do ponto de vista do seu bolso)
  return (
    <span className={cn('tabular font-medium whitespace-nowrap', t.flow > 0 && 'text-positive', className)}>
      {t.flow > 0 ? '+' : '−'} {money(Math.abs(t.flow))}
    </span>
  )
}

// `outside`: o selo de fora dos totais (desligado numa lista só de extraordinários)
function Tags({ t, outside }) {
  return (
    <>
      {t.status === 'PENDING' && <Badge variant="outline" className="font-normal">pendente</Badge>}
      {outside && OUTSIDE[t.kind] && (
        <Badge variant="secondary" className="font-normal" title={OUTSIDE[t.kind].hint}>{OUTSIDE[t.kind].label}</Badge>
      )}
    </>
  )
}

// Colunas ordenáveis da tabela. `first`: sentido do primeiro clique. Larguras fixas
// (table-fixed): a descrição fica com o resto, e textos longos terminam em "…", para
// a tabela caber sem rolagem lateral (que impediria o cabeçalho fixo)
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
const COLUMNS = [
  { key: 'date', label: 'Data', first: 'desc', className: 'w-24', compare: (a, b) => a.date.localeCompare(b.date) },
  { key: 'description', label: 'Descrição', first: 'asc', compare: (a, b) => collator.compare(a.description ?? '', b.description ?? '') },
  { key: 'category', label: 'Categoria', first: 'asc', className: 'w-[20%]',
    compare: (a, b) => collator.compare(categoryPt(a.category) ?? '', categoryPt(b.category) ?? '') },
  { key: 'account', label: 'Conta', first: 'asc', className: 'w-[22%]', compare: (a, b) => collator.compare(accountText(a), accountText(b)) },
  { key: 'value', label: 'Valor', first: 'desc', align: 'right', className: 'w-36', compare: (a, b) => a.flow - b.flow },
]
const BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c]))
function SortHeader({ column, sort, onSort, filter }) {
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

// Rótulos como aparecem na tela (os filtros comparam por eles)
const label = (t) => ({ category: categoryPt(t.category) ?? 'Sem categoria', account: accountText(t) })

// Celular: sem cabeçalho de colunas, os filtros ficam num botão só
function MobileFilters({ active, sections, onOpenChange }) {
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant={active ? 'secondary' : 'outline'} className="md:hidden" aria-label="Filtros">
          <ListFilter /> Filtros
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[70vh] w-80 space-y-4 overflow-auto">
        {COLUMNS.map((c) => (
          <section key={c.key} className="space-y-2">
            <p className="text-sm font-medium">{c.label}</p>
            {sections[c.key]}
          </section>
        ))}
      </PopoverContent>
    </Popover>
  )
}

// Celular: ordenação por um menu, uma coluna por vez (a tabela soma colunas com Ctrl+clique)
const MOBILE_SORTS = [
  { key: 'date', dir: 'desc', label: 'Data: mais recente' },
  { key: 'date', dir: 'asc', label: 'Data: mais antiga' },
  { key: 'value', dir: 'asc', label: 'Maiores saídas' },
  { key: 'value', dir: 'desc', label: 'Maiores entradas' },
  { key: 'description', dir: 'asc', label: 'Descrição (A–Z)' },
  { key: 'category', dir: 'asc', label: 'Categoria (A–Z)' },
  { key: 'account', dir: 'asc', label: 'Conta (A–Z)' },
]
const sortId = (s) => `${s.key}:${s.dir}`
function MobileSort({ sort, onChange, active }) {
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
          onValueChange={(v) => { const o = MOBILE_SORTS.find((m) => sortId(m) === v); onChange([{ key: o.key, dir: o.dir }]) }}>
          {MOBILE_SORTS.map((o) => (
            <DropdownMenuRadioItem key={sortId(o)} value={sortId(o)}>{o.label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Fora dos totais da visão mensal, ocultáveis pelo interruptor: transferências entre
// suas contas, pagamentos de fatura, investimentos e extraordinários (todo `kind`)
const isMovement = (t) => Boolean(t.kind)

// Preferência "ocultar movimentações entre suas contas", lembrada no navegador
const HIDE_KEY = 'financas.hideTransfers'
function useHideTransfers() {
  const [hide, setHide] = useState(() => {
    try { return localStorage.getItem(HIDE_KEY) === '1' } catch { return false }
  })
  const change = (value) => {
    setHide(value)
    try { localStorage.setItem(HIDE_KEY, value ? '1' : '0') } catch { /* modo privado: vale só nesta sessão */ }
  }
  return [hide, change]
}

// Transações do mês: tabela em telas largas, lista agrupada por dia no celular.
// memo: só re-renderiza quando as transações (ou categorias) mudam, não a cada clique no painel
const NO_CATEGORIES = []
// Os filtros ficam no painel (`filters`/`onFiltersChange`), que os muda também ao
// clicar numa barra de "Despesas por categoria"
// `outsideToggle`: interruptor de ocultar o que fica fora dos totais, e essas linhas
// esmaecidas (a visão mensal). Desligado numa lista só de extraordinários (Patrimônio).
// `withYear`: a data com o ano (lista de vários meses).
const dayText = (date, withYear) => (withYear ? `${dateShort(date).slice(0, 6)}${date.slice(2, 4)}` : dateShort(date).slice(0, 5))
export default memo(function TransactionList({ transactions, categories = NO_CATEGORIES, onChanged, editable = false,
  filters, onFiltersChange, outsideToggle = true, withYear = false }) {
  // Só o layout da tela atual é montado (tabela ou lista do celular): centenas de
  // linhas em dobro deixavam a troca de mês lenta
  const wide = useMediaQuery('(min-width: 768px)')
  const [hideTransfers, setHideTransfers] = useHideTransfers()
  const dim = (t) => outsideToggle && isMovement(t)
  const movementCount = useMemo(
    () => (outsideToggle ? transactions.filter(isMovement).length : 0), [transactions, outsideToggle])
  const visible = useMemo(
    () => (outsideToggle && hideTransfers ? transactions.filter((t) => !isMovement(t)) : transactions),
    [transactions, hideTransfers, outsideToggle])
  const [query, setQuery] = useState('')
  // Enquanto um filtro ou a busca está em uso, a área dos resultados mantém a altura
  // que tinha: a lista é o fim da página, e encolher a cada letra fazia o navegador
  // rolar a página para cima. Ao fechar o filtro, volta ao tamanho normal.
  const [holding, setHolding] = useState(false)
  const resultsRef = useRef(null)
  const heldHeight = useRef(0)
  useLayoutEffect(() => {
    if (!holding && resultsRef.current) heldHeight.current = resultsRef.current.offsetHeight
  })
  // Transação aberta no modal de detalhes
  const [opened, setOpened] = useState(null)
  // Clique na linha abre os detalhes; cliques em botões da linha (categoria) e nos menus
  // que eles abrem (renderizados fora da linha, mas que propagam por ela no React) não
  const openRow = (t) => (e) => {
    if (!e.currentTarget.contains(e.target) || e.target.closest('button, a, input')) return
    setOpened(t)
  }
  const [sort, setSort] = useState(DEFAULT_SORT)
  const set = (partial) => onFiltersChange((f) => ({ ...f, ...partial }))

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return visible
    return visible.filter((t) =>
      [t.description, categoryPt(t.category), accountText(t)].some((s) => s?.toLowerCase().includes(q)))
  }, [visible, query])
  const filtered = useMemo(() => applyFilters(searched, filters, label), [searched, filters])

  // Opções das listas: do mês inteiro, para não sumirem ao filtrar
  const categoryOptions = useMemo(() => optionsOf(transactions, (t) => label(t).category), [transactions])
  const accountOptions = useMemo(() => optionsOf(transactions, (t) => label(t).account), [transactions])

  // Conteúdo do filtro de cada coluna (no cabeçalho e no botão "Filtros" do celular)
  const sections = {
    date: <DateFilter filters={filters} set={set} />,
    description: <DescriptionFilter filters={filters} set={set} />,
    category: <ListFilterSection options={categoryOptions} selected={filters.categories}
      onChange={(categories) => set({ categories })} />,
    account: <ListFilterSection options={accountOptions} selected={filters.accounts}
      onChange={(accounts) => set({ accounts })} />,
    value: <ValueFilter filters={filters} set={set} />,
  }

  const sorted = useMemo(() => sortRows(filtered, sort, BY_KEY), [filtered, sort])
  const isDefaultSort = sort.length === 1 && sort[0].key === 'date' && sort[0].dir === 'desc'
  // Só a tabela (telas largas) ordena pelo cabeçalho
  const showResetSort = wide && searched.length > 0 && !isDefaultSort

  // Celular: agrupada por dia quando a ordem é por data; nas outras, lista corrida
  const byDate = sort.length === 1 && sort[0].key === 'date'
  const byDay = useMemo(() => {
    if (!byDate) return null
    const groups = new Map()
    for (const t of sorted) {
      const day = t.date.slice(0, 10)
      if (!groups.has(day)) groups.set(day, [])
      groups.get(day).push(t)
    }
    return [...groups]
  }, [sorted, byDate])
  const mobileRow = (t, showDate) => (
    <li key={t.id} onClick={openRow(t)}
      className={cn('flex cursor-pointer items-start justify-between gap-3 py-2.5', dim(t) && 'opacity-60')}>
      <div className="min-w-0">
        <DetailButton t={t} onOpen={setOpened} className="block w-full truncate text-sm font-medium" />
        <p className="truncate text-xs text-muted-foreground">
          {showDate && <span className="tabular">{dayText(t.date, withYear)} · </span>}
          <CategoryPicker t={t} categories={categories} onChanged={onChanged} editable={editable} hint={ruleHint(t)} /> · {accountText(t)}
          {t.status === 'PENDING' && <> · <span className="text-foreground/70">pendente</span></>}
          {outsideToggle && OUTSIDE[t.kind] && <> · {OUTSIDE[t.kind].label}</>}
        </p>
      </div>
      <Amount t={t} className="text-sm" />
    </li>
  )

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Buscar por descrição, categoria ou conta"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setHolding(true)}
            onBlur={() => setHolding(false)}
            className="pl-8"
            aria-label="Buscar transações"
          />
        </div>
        <MobileFilters active={anyActive(filters)} sections={sections} onOpenChange={setHolding} />
        <MobileSort sort={sort} onChange={setSort} active={!isDefaultSort} />
      </div>
      {(movementCount > 0 || showResetSort) && (
        <div className="flex items-center gap-2">
          {movementCount > 0 && (
            <>
              <Switch id="hide-transfers" size="sm" checked={hideTransfers} onCheckedChange={setHideTransfers} />
              <Label htmlFor="hide-transfers" className="cursor-pointer text-sm font-normal text-muted-foreground">
                Ocultar transferências entre suas contas, faturas, investimentos e extraordinários
                <span className="tabular">({movementCount})</span>
              </Label>
            </>
          )}
          {showResetSort && (
            <button type="button" onClick={() => setSort(DEFAULT_SORT)}
              className="ml-auto shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
              Voltar à ordem por data
            </button>
          )}
        </div>
      )}
      <FilterChips filters={filters} set={set} shown={filtered.length} total={searched.length} />


      {/* Resultados: mantêm a altura enquanto se digita um filtro (ver `holding`) */}
      <div ref={resultsRef} className="space-y-4" style={holding ? { minHeight: heldHeight.current } : undefined}>
      {/* Celular: lista por dia (ou corrida, se ordenada por outra coluna) */}
      {!wide && (byDay ? (
      <div className="space-y-5">
        {byDay.map(([day, items]) => (
          <section key={day}>
            <h3 className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{dayHeader(day, withYear)}</h3>
            <ul className="divide-y">{items.map((t) => mobileRow(t, false))}</ul>
          </section>
        ))}
      </div>
      ) : (
        <ul className="divide-y">{sorted.map((t) => mobileRow(t, true))}</ul>
      ))}

      {/* Telas largas: tabela */}
      {wide && searched.length > 0 && (
        // o cabeçalho (com os filtros das colunas) fica mesmo sem resultados
        <div>
          {/* Cabeçalho fixo ao rolar a página, logo abaixo da barra do app (h-14). Sem
              overflow no contêiner: com ele, o sticky valeria só dentro da tabela */}
          <Table containerClassName="overflow-x-visible" className="table-fixed">
            <TableHeader className="sticky top-14 z-10 bg-card [&_tr]:border-b-0 [&_th]:shadow-[inset_0_-1px_0_var(--border)]">
              <TableRow>
                {COLUMNS.map((c) => (
                  <SortHeader key={c.key} column={c} sort={sort} onSort={(key, multi) => setSort((s) => nextSort(s, key, multi, BY_KEY))}
                    filter={(
                      <FilterButton label={c.label} active={isActive[c.key](filters)} onClear={() => set(CLEAR[c.key])}
                        onOpenChange={setHolding}
                        align={c.align === 'right' ? 'end' : 'start'}>
                        {sections[c.key]}
                      </FilterButton>
                    )} />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((t) => (
                <TableRow key={t.id} onClick={openRow(t)} className={cn('cursor-pointer', dim(t) && 'text-muted-foreground')}>
                  <TableCell className="tabular text-muted-foreground">
                    {dayText(t.date, withYear)}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <DetailButton t={t} onOpen={setOpened} className="truncate" />
                      <Tags t={t} outside={outsideToggle} />
                    </div>
                  </TableCell>
                  <TableCell className="truncate text-muted-foreground">
                    <CategoryPicker t={t} categories={categories} onChanged={onChanged} editable={editable} hint={ruleHint(t)} />
                  </TableCell>
                  <TableCell className="truncate text-muted-foreground" title={accountText(t)}>{accountText(t)}</TableCell>
                  <TableCell className="text-right"><Amount t={t} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {!filtered.length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {visible.length ? 'Nenhuma transação encontrada.'
            : transactions.length ? 'Só há transferências entre suas contas, faturas, investimentos e extraordinários neste mês (ocultos).' : 'Nenhuma transação neste mês.'}
        </p>
      )}
      </div>
      {opened && (
        <TransactionDetail key={opened.id} t={opened} onClose={() => setOpened(null)} categories={categories}
          onChanged={onChanged} editable={editable} />
      )}
    </div>
  )
})
