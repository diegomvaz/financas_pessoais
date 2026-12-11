import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { anchorClass, useSortWithoutJump } from '../sortScroll'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { categoryPt, dateShort, dateWithWeekday, dayHeader, money } from '../format'
import { DEFAULT_SORT, isDefault, nextSort, sortRows } from '../sort'
import { CLEAR, applyFilters, anyActive, isActive, monthOptions, optionsOf } from '../filters'
import {
  DateFilter, DescriptionFilter, FilterButton, FilterChips, ListFilterSection, ValueFilter,
} from './ColumnFilters'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import CategoryPicker from './CategoryPicker'
import { MobileFilters, MobileSort, SortHeader } from './TableControls'
import { useMediaQuery } from '../media'
import { OUTSIDE, PROVISIONAL_HINT, accountText } from '../transactions'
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
      {t.provisional && <Badge variant="outline" className="border-dashed font-normal" title={PROVISIONAL_HINT}>provisória</Badge>}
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
  { key: 'date', label: 'Data', first: 'asc', className: 'w-24', compare: (a, b) => a.date.localeCompare(b.date) },
  { key: 'description', label: 'Descrição', first: 'asc', compare: (a, b) => collator.compare(a.description ?? '', b.description ?? '') },
  { key: 'category', label: 'Categoria', first: 'asc', className: 'w-[20%]',
    compare: (a, b) => collator.compare(categoryPt(a.category) ?? '', categoryPt(b.category) ?? '') },
  { key: 'account', label: 'Conta', first: 'asc', className: 'w-[22%]', compare: (a, b) => collator.compare(accountText(a), accountText(b)) },
  { key: 'value', label: 'Valor', first: 'desc', align: 'right', className: 'w-36', compare: (a, b) => a.flow - b.flow },
]
const BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c]))
// Rótulos como aparecem na tela (os filtros comparam por eles)
const label = (t) => ({ category: categoryPt(t.category) ?? 'Sem categoria', account: accountText(t) })

// Celular: ordenação por um menu, uma coluna por vez (a tabela soma colunas com Ctrl+clique)
const MOBILE_SORTS = [
  { key: 'date', dir: 'asc', label: 'Data: mais antiga' },
  { key: 'date', dir: 'desc', label: 'Data: mais recente' },
  { key: 'value', dir: 'asc', label: 'Maiores saídas' },
  { key: 'value', dir: 'desc', label: 'Maiores entradas' },
  { key: 'description', dir: 'asc', label: 'Descrição (A–Z)' },
  { key: 'category', dir: 'asc', label: 'Categoria (A–Z)' },
  { key: 'account', dir: 'asc', label: 'Conta (A–Z)' },
]
// Fora dos totais da visão mensal, ocultáveis pelo interruptor: transferências entre
// suas contas, pagamentos de fatura, investimentos e extraordinários (todo `kind`)
const isMovement = (t) => Boolean(t.kind)

// Preferência "ocultar movimentações entre suas contas", lembrada no navegador
const HIDE_KEY = 'financas.hideTransfers'
function useHideTransfers() {
  const [hide, setHide] = useState(() => {
    try { return localStorage.getItem(HIDE_KEY) !== '0' } catch { return true }  // padrão: ocultar
  })
  const change = (value) => {
    setHide(value)
    try { localStorage.setItem(HIDE_KEY, value ? '1' : '0') } catch { /* modo privado: vale só nesta sessão */ }
  }
  return [hide, change]
}

// Visão da lista no Mensal: 'list' (as transações) ou 'days' (uma linha por dia, com o
// total, que abre as transações do dia), lembrada no navegador
const VIEW_KEY = 'financas.transactionsView'
function useView() {
  const [view, setView] = useState(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'days' ? 'days' : 'list' } catch { return 'list' }
  })
  const change = (value) => {
    setView(value)
    try { localStorage.setItem(VIEW_KEY, value) } catch { /* modo privado: vale só nesta sessão */ }
  }
  return [view, change]
}

// Total do dia: o que entra nos totais do mês (sem o que fica fora deles, se esmaecido)
function DayTotals({ group }) {
  return (
    <span className="tabular shrink-0 text-sm font-medium whitespace-nowrap">
      {group.inflow > 0 && <span className="text-positive">+ {money(group.inflow)}</span>}
      {group.inflow > 0 && group.outflow > 0 && <span className="font-normal text-muted-foreground"> · </span>}
      {group.outflow > 0 && <span>− {money(group.outflow)}</span>}
      {!group.inflow && !group.outflow && <span className="font-normal text-muted-foreground">—</span>}
    </span>
  )
}

// Transações do mês: tabela em telas largas, lista agrupada por dia no celular.
// memo: só re-renderiza quando as transações (ou categorias) mudam, não a cada clique no painel
// Os filtros ficam no painel (`filters`/`onFiltersChange`), que os muda também ao
// clicar numa barra de "Despesas por categoria"
// `outsideToggle`: interruptor de ocultar o que fica fora dos totais, e essas linhas
// esmaecidas (a visão mensal). Desligado numa lista só de extraordinários (Patrimônio).
// `withYear`: a data com o ano (lista de vários meses).
// `dayView`: o alternador "Transações / Por dia" (a visão Mensal).
// `pageSize`: mostra só as primeiras N linhas (já filtradas e ordenadas), com um botão
// para mostrar mais. Para listas longas (um ano tem milhares): montar todas de uma vez
// travava a página. Busca, filtros e ordenação continuam valendo para a lista inteira.
const dayText = (date, withYear) => (withYear ? `${dateShort(date).slice(0, 6)}${date.slice(2, 4)}` : dateShort(date).slice(0, 5))
export default memo(function TransactionList({ transactions, categories, onChanged, editable = false,
  filters, onFiltersChange, outsideToggle = true, withYear = false, pageSize = null, dayView = false }) {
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
  const set = (partial) => onFiltersChange((f) => ({ ...f, ...partial }))

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return visible
    return visible.filter((t) =>
      [t.description, categoryPt(t.category), accountText(t)].some((s) => s?.toLowerCase().includes(q)))
  }, [visible, query])
  const filtered = useMemo(() => applyFilters(searched, filters, label), [searched, filters])

  // Trocar a ordem não faz a página pular (ver sortScroll.js)
  const { sort, setSort, minHeight: sortHeight } = useSortWithoutJump(DEFAULT_SORT, filtered, resultsRef)

  // Opções das listas: do mês inteiro, para não sumirem ao filtrar
  const categoryOptions = useMemo(() => optionsOf(transactions, (t) => label(t).category), [transactions])
  const accountOptions = useMemo(() => optionsOf(transactions, (t) => label(t).account), [transactions])
  // Vários meses: a data se filtra por mês e por intervalo de datas, e não por dia do mês
  const months = useMemo(() => (withYear ? monthOptions(transactions) : undefined), [transactions, withYear])

  // Conteúdo do filtro de cada coluna (no cabeçalho e no botão "Filtros" do celular)
  const sections = {
    date: <DateFilter filters={filters} set={set} months={months} />,
    description: <DescriptionFilter filters={filters} set={set} />,
    category: <ListFilterSection options={categoryOptions} selected={filters.categories}
      onChange={(categories) => set({ categories })} />,
    account: <ListFilterSection options={accountOptions} selected={filters.accounts}
      onChange={(accounts) => set({ accounts })} />,
    value: <ValueFilter filters={filters} set={set} />,
  }

  const allSorted = useMemo(() => sortRows(filtered, sort, BY_KEY), [filtered, sort])
  const [limit, setLimit] = useState(pageSize)
  const sorted = useMemo(() => (limit ? allSorted.slice(0, limit) : allSorted), [allSorted, limit])
  const hidden = allSorted.length - sorted.length
  const isDefaultSort = isDefault(sort)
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
  // Visão por dia: uma linha por dia, fechada; os dias seguem a ordem da data (na ordem
  // por outra coluna, do mais antigo), e as transações de cada um, a ordem escolhida
  const [view, setView] = useView()
  const days = dayView && view === 'days'
  const [openDays, setOpenDays] = useState(() => new Set())
  const dayGroups = useMemo(() => {
    if (!days) return null
    const groups = new Map()
    for (const t of sorted) {
      const day = t.date.slice(0, 10)
      if (!groups.has(day)) groups.set(day, { day, items: [], inflow: 0, outflow: 0 })
      const g = groups.get(day)
      g.items.push(t)
      if (!dim(t)) {
        if (t.flow > 0) g.inflow += t.flow
        else g.outflow -= t.flow
      }
    }
    const desc = sort[0]?.key === 'date' && sort[0].dir === 'desc'
    return [...groups.values()].sort((a, b) => (desc ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)))
    // dim depende só de outsideToggle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, days, sort, outsideToggle])
  const toggleDay = (day) => setOpenDays((s) => {
    const next = new Set(s)
    if (next.has(day)) next.delete(day)
    else next.add(day)
    return next
  })
  const allOpen = dayGroups?.length > 0 && dayGroups.every((g) => openDays.has(g.day))
  const dayLabel = (g) => (
    <>
      <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', openDays.has(g.day) && 'rotate-90')} />
      <span className="min-w-0 truncate font-medium capitalize">{withYear ? dateWithWeekday(g.day) : dayHeader(g.day)}</span>
      <span className="shrink-0 text-xs text-muted-foreground">
        {g.items.length} {g.items.length === 1 ? 'transação' : 'transações'}
      </span>
    </>
  )

  const tableRow = (t) => (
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
  )

  const mobileRow = (t, showDate) => (
    <li key={t.id} onClick={openRow(t)}
      className={cn('flex cursor-pointer items-start justify-between gap-3 py-2.5', dim(t) && 'opacity-60')}>
      <div className="min-w-0">
        <DetailButton t={t} onOpen={setOpened} className="block w-full truncate text-sm font-medium" />
        <p className="truncate text-xs text-muted-foreground">
          {showDate && <span className="tabular">{dayText(t.date, withYear)} · </span>}
          <CategoryPicker t={t} categories={categories} onChanged={onChanged} editable={editable} hint={ruleHint(t)} /> · {accountText(t)}
          {t.status === 'PENDING' && <> · <span className="text-foreground/70">pendente</span></>}
          {t.provisional && <> · <span className="text-foreground/70">provisória</span></>}
          {outsideToggle && OUTSIDE[t.kind] && <> · {OUTSIDE[t.kind].label}</>}
        </p>
      </div>
      <Amount t={t} className="text-sm" />
    </li>
  )

  return (
    <div className="space-y-4">
      {/* Celular: busca, filtros e ordenação ficam fixos no topo (abaixo da barra do app,
          h-14) ao rolar a lista. Ocupam a largura do card, com o fundo dele, para as linhas
          passarem por baixo. Nas telas largas, o fixo é o cabeçalho da tabela */}
      <div className="sticky top-14 z-20 -mx-(--card-spacing) flex gap-2 bg-card px-(--card-spacing) py-2 md:static md:mx-0 md:px-0 md:py-0">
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
        <MobileFilters columns={COLUMNS} active={anyActive(filters)} sections={sections} onOpenChange={setHolding} />
        <MobileSort options={MOBILE_SORTS} sort={sort} onChange={setSort} active={!isDefaultSort} />
      </div>
      {(movementCount > 0 || showResetSort || dayView) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
          {movementCount > 0 && (
            <>
              <Switch id="hide-transfers" size="sm" checked={hideTransfers} onCheckedChange={setHideTransfers} />
              <Label htmlFor="hide-transfers" className="cursor-pointer text-sm font-normal text-muted-foreground">
                Ocultar transferências entre suas contas, faturas, investimentos e extraordinários
                <span className="tabular">({movementCount})</span>
              </Label>
            </>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {showResetSort && (
              <button type="button" onClick={() => setSort(DEFAULT_SORT)}
                className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                Voltar à ordem por data
              </button>
            )}
            {days && dayGroups.length > 0 && (
              <button type="button" onClick={() => setOpenDays(allOpen ? new Set() : new Set(dayGroups.map((g) => g.day)))}
                className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                {allOpen ? 'Recolher todos' : 'Expandir todos'}
              </button>
            )}
            {dayView && (
              <Tabs value={view} onValueChange={setView}>
                <TabsList aria-label="Como mostrar as transações">
                  <TabsTrigger value="list">Transações</TabsTrigger>
                  <TabsTrigger value="days">Por dia</TabsTrigger>
                </TabsList>
              </Tabs>
            )}
          </div>
        </div>
      )}
      <FilterChips filters={filters} set={set} shown={filtered.length} total={searched.length} />


      {/* Resultados: mantêm a altura enquanto se digita um filtro (ver `holding`) */}
      <div ref={resultsRef} className={cn('space-y-4', anchorClass)}
        style={{ minHeight: Math.max(holding ? heldHeight.current : 0, sortHeight) || undefined }}>
      {/* Celular: lista por dia (ou corrida, se ordenada por outra coluna) */}
      {!wide && days && (
        <ul className="divide-y">
          {dayGroups.map((g) => (
            <li key={g.day}>
              <button type="button" onClick={() => toggleDay(g.day)} aria-expanded={openDays.has(g.day)}
                className="flex w-full items-center gap-2 py-3 text-left">
                {dayLabel(g)}
                <span className="ml-auto" />
                <DayTotals group={g} />
              </button>
              {openDays.has(g.day) && <ul className="mb-2 divide-y border-t pl-6">{g.items.map((t) => mobileRow(t, false))}</ul>}
            </li>
          ))}
        </ul>
      )}
      {!wide && !days && (byDay ? (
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
              {days ? dayGroups.flatMap((g) => [
                <TableRow key={g.day} onClick={() => toggleDay(g.day)} aria-expanded={openDays.has(g.day)}
                  className="cursor-pointer">
                  <TableCell colSpan={COLUMNS.length}>
                    <div className="flex items-center gap-2">
                      {dayLabel(g)}
                      <span className="ml-auto" />
                      <DayTotals group={g} />
                    </div>
                  </TableCell>
                </TableRow>,
                ...(openDays.has(g.day) ? g.items.map(tableRow) : []),
              ]) : sorted.map(tableRow)}
            </TableBody>
          </Table>
        </div>
      )}
      {hidden > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
          <span>Mostrando {sorted.length} de {allSorted.length}</span>
          <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + pageSize)}>
            Mostrar mais {Math.min(pageSize, hidden)}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setLimit(null)}>Mostrar todas</Button>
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
