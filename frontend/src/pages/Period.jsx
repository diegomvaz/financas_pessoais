import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { ArrowDownRight, ArrowUpRight, PiggyBank, Scale } from 'lucide-react'
import { api } from '../api'
import CategoryBars from '../components/CategoryBars'
import PeriodChart from '../components/PeriodChart'
import Stat from '../components/Stat'
import TransactionList from '../components/TransactionList'
import { categoriesText, categoryExpenses } from '../categorySeries'
import { CLEAR, EMPTY_FILTERS } from '../filters'
import { money, monthShort, monthTitle } from '../format'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number)
  return ym(new Date(y, m - 1 + n, 1))
}
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

/**
 * Visão acumulada: receitas, despesas e categorias somadas num período escolhido (ex.:
 * janeiro a dezembro), ou pela média mensal do período. As regras são as da visão Mensal:
 * fatura, transferências entre suas contas, investimentos e extraordinários ficam fora.
 */
export default function Period({ profile }) {
  const [range, setRange] = useState(null)  // { from, to }; null = o padrão da API (este ano)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [categories, setCategories] = useState(null)
  const [mode, setMode] = useState('total')  // 'total' (acumulado) ou 'avg' (média mensal)
  // Contar as extraordinárias nos totais: entradas em receitas, saídas em despesas
  const [withExtra, setWithExtra] = useState(false)
  const [table, setTable] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [, startTransition] = useTransition()
  // Cache por período (promessas): voltar a um período já visto é instantâneo
  const cache = useRef(new Map())
  const refresh = useCallback(() => {
    cache.current.clear()
    setReload((n) => n + 1)
  }, [])
  // Clicar numa barra de categoria filtra a lista e passa o gráfico às despesas dela
  const filterCategory = useCallback((label) => {
    setFilters((f) => {
      const only = f.categories.length === 1 && f.categories[0] === label
      return { ...f, categories: only ? [] : [label] }  // clicar de novo tira o filtro
    })
  }, [])

  useEffect(() => {
    let live = true
    const params = new URLSearchParams(range ?? {})
    if (withExtra) params.set('extraordinary', '1')
    const q = params.toString() ? `?${params}` : ''
    if (!cache.current.has(q)) {
      const p = api.get(`/api/period${q}`)
      p.catch(() => cache.current.delete(q))
      cache.current.set(q, p)
    }
    cache.current.get(q).then((d) => {
      // A troca re-renderiza a página inteira: em transição, sem travar os seletores
      if (live) startTransition(() => setData(d))
    }).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [range, withExtra, reload])
  useEffect(() => {
    api.get('/api/categories').then(setCategories).catch(() => {})
  }, [reload])

  const avg = mode === 'avg'
  const n = data?.average_months ?? 1
  const per = useCallback((v) => (avg ? v / n : v), [avg, n])
  // Contando as extraordinárias, elas deixam de ser "fora do total" na lista: não
  // ficam esmaecidas nem são ocultadas pelo interruptor de transferências
  const transactions = useMemo(() => {
    if (!data?.with_extraordinary) return data?.transactions ?? []
    return data.transactions.map((t) => (t.kind === 'extraordinary' ? { ...t, kind: null } : t))
  }, [data])
  // Com categorias filtradas na lista, o gráfico mostra só a evolução das despesas delas
  const byCategory = useMemo(() => (data && filters.categories.length
    ? categoryExpenses(data.series, filters.categories) : null), [data, filters.categories])
  const categoryText = categoriesText(filters.categories)
  const categoryTotals = useMemo(
    () => (data ? data.summary.categories.map((c) => ({ ...c, total: per(c.total) })) : []), [data, per])

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <PeriodSkeleton />

  // Período pedido ainda carregando: o resto esmaece
  const loading = (range && (range.from !== data.from || range.to !== data.to)) || data.with_extraordinary !== withExtra
  const { summary } = data
  const income = per(summary.income)
  const expenses = per(summary.expenses)
  const result = income - expenses
  const savingRate = summary.income > 0 ? Math.round(((summary.income - summary.expenses) / summary.income) * 100) : null
  const periodText = data.from === data.to ? monthTitle(data.from) : `${monthShort(data.from)} a ${monthShort(data.to)}`
  const avgNote = (v) => (avg ? `${money(v)} no período` : `média de ${money(v / n)} por mês`)
  const monthsText = `${n} ${n === 1 ? 'mês' : 'meses'}`

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">Acumulado</p>
          <h1 className="text-2xl font-semibold tracking-tight">{periodText}</h1>
        </div>
        {/* o seletor mostra na hora o período pedido, antes de os dados chegarem */}
        {/* outro período: o filtro de data da lista (meses, datas) era do anterior */}
        <PeriodPicker months={data.months} value={range ?? { from: data.from, to: data.to }}
          onChange={(r) => { setRange(r); setFilters((f) => ({ ...f, ...CLEAR.date })) }} />
      </div>

      <div aria-busy={loading || undefined}
        className={cn('space-y-6 transition-opacity duration-200', loading && 'pointer-events-none opacity-50')}>
        {/* no celular, um embaixo do outro, com o interruptor em cima; nas telas largas, lado a lado */}
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5">
          <Tabs value={mode} onValueChange={setMode}>
            <TabsList aria-label="Como mostrar os valores">
              <TabsTrigger value="total" title="Somado no período">Acumulado</TabsTrigger>
              <TabsTrigger value="avg" title={`Total do período dividido por ${monthsText}`}>Média mensal</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="order-first flex items-center gap-2 sm:order-none" title="Valores grandes e pontuais (carro, imóvel, empréstimo): ligado, as entradas contam como receita e as saídas como despesa">
            <Switch id="with-extraordinary" size="sm" checked={withExtra} onCheckedChange={setWithExtra} />
            <Label htmlFor="with-extraordinary" className="cursor-pointer text-sm font-normal text-muted-foreground">
              Incluir extraordinárias
            </Label>
          </div>
        </div>

        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Stat icon={ArrowUpRight} iconClass="text-income" label={avg ? 'Receitas por mês' : 'Receitas'}
            value={money(income)} note={avgNote(summary.income)} />
          <Stat icon={ArrowDownRight} iconClass="text-expense" label={avg ? 'Despesas por mês' : 'Despesas'}
            value={money(expenses)} note={avgNote(summary.expenses)} />
          <Stat icon={Scale} label={avg ? 'Resultado por mês' : 'Resultado'} value={signed(result)}
            valueClass={result >= 0 ? 'text-positive' : 'text-negative'}
            note={avg ? `${signed(summary.income - summary.expenses)} no período`
              : `média de ${signed((summary.income - summary.expenses) / n)} por mês`} />
          <Stat icon={PiggyBank} iconClass="text-[var(--saved)]" label="Guardado das receitas"
            value={savingRate == null ? '—' : `${savingRate}%`}
            valueClass={savingRate != null && savingRate < 0 ? 'text-negative' : undefined}
            note="resultado ÷ receitas do período" />
        </section>

        <section className="grid gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle>{byCategory ? `Despesas em ${categoryText}` : 'Despesas e resultado acumulado'}</CardTitle>
              <CardDescription>
                {byCategory ? 'Por mês · clique de novo na categoria para voltar ao resultado'
                  : 'As despesas de cada mês e o resultado acumulado desde o início do período'}
              </CardDescription>
              <CardAction>
                <Button variant="ghost" size="sm" onClick={() => setTable((v) => !v)}>{table ? 'Gráfico' : 'Tabela'}</Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              {byCategory ? (table ? <CategoryMonthsTable series={byCategory} label={categoryText} months={n} />
                : <PeriodChart series={byCategory} expensesLabel={`Despesas em ${categoryText}`} />)
                : table ? <MonthsTable series={data.series} summary={summary} months={n} />
                  : <PeriodChart series={data.series} />}
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>{avg ? 'Despesas por categoria, por mês' : 'Despesas por categoria'}</CardTitle>
              <CardDescription>
                {periodText} · sem fatura, investimentos{data.with_extraordinary ? '' : ', extraordinários'} e transferências entre suas contas
              </CardDescription>
            </CardHeader>
            <CardContent><CategoryBars categories={categoryTotals} selected={filters.categories}
              onSelect={filterCategory} empty="Nenhuma despesa no período." /></CardContent>
          </Card>
        </section>

        {/* overflow-clip: o cabeçalho da tabela gruda no topo da página, como na visão Mensal */}
        <Card className="overflow-clip">
          <CardHeader>
            <CardTitle>Transações</CardTitle>
            <CardDescription>{periodText}</CardDescription>
            <CardAction><Badge variant="secondary" className="tabular">{data.transactions.length}</Badge></CardAction>
          </CardHeader>
          <CardContent><TransactionList key={`${data.from}-${data.to}`} transactions={transactions}
            categories={categories} editable={!profile.readOnly} onChanged={refresh} filters={filters}
            onFiltersChange={setFilters} withYear pageSize={200} /></CardContent>
        </Card>
      </div>
    </>
  )
}

// Período: um ano, os últimos 12 meses ou um período personalizado, com "De" e "Até"
// sempre em ordem crescente. No ano, os meses vão de janeiro a dezembro, e trocar o ano
// escolhe o ano inteiro; no personalizado, do mais antigo com dados até o atual. Meses
// depois do atual ficam desabilitados.
const LAST12 = 'last12'
const CUSTOM = 'custom'
const monthsFrom = (from, n) => Array.from({ length: n }, (_, i) => addMonths(from, i))
const monthName = (m) => MONTH_NAMES[Number(m.slice(5)) - 1]

function PeriodPicker({ months: withData, value, onChange }) {
  const current = ym(new Date())
  const thisYear = current.slice(0, 4)
  const past = withData.filter((m) => m <= current)
  const years = [...new Set([thisYear, ...past.map((m) => m.slice(0, 4))])].sort().reverse()
  const oldest = past.at(-1) ?? current  // withData vem do mais novo ao mais antigo
  const last12 = { from: addMonths(current, -11), to: current }
  // Últimos 12 meses e personalizado ficam escolhidos até trocar de opção (em dezembro,
  // os últimos 12 meses e o ano atual são o mesmo período: vale o que foi escolhido)
  const [kind, setKind] = useState(null)  // null = pelo ano do período
  const crossesYears = value.from.slice(0, 4) !== value.to.slice(0, 4)
  const selected = kind ?? (crossesYears ? CUSTOM : value.to.slice(0, 4))
  const options = selected === LAST12 ? monthsFrom(last12.from, 12)
    : selected === CUSTOM ? monthsFrom(oldest, months(oldest, current))
      : monthsFrom(`${selected}-01`, 12)
  const label = selected === LAST12 || selected === CUSTOM ? monthShort : monthName
  // no celular, o botão mostra o mês curto ("Jan") para os três seletores caberem numa linha
  const shortLabel = selected === LAST12 || selected === CUSTOM ? monthShort : (m) => monthName(m).slice(0, 3)
  const periodText = selected === LAST12 ? { short: '12 meses', long: 'Últimos 12 meses' }
    : selected === CUSTOM ? { short: 'Personalizado', long: 'Personalizado' } : { short: selected, long: selected }

  const choose = (option) => {
    if (option === CUSTOM) return setKind(CUSTOM)  // mantém o período, libera os meses
    setKind(option === LAST12 ? LAST12 : null)
    if (option === LAST12) onChange(last12)
    else onChange({ from: `${option}-01`, to: option === thisYear ? current : `${option}-12` })
  }
  const set = (from, to) => onChange(from <= to ? { from, to } : { from: to, to: from })

  return (
    // uma linha só; no celular, as três colunas dividem a largura
    <div className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-2 sm:flex sm:items-end">
      <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">
        Período
        <Select value={selected} onValueChange={choose}>
          <SelectTrigger size="sm" className="w-full sm:w-40">
            <SelectValue>
              <span className="sm:hidden">{periodText.short}</span>
              <span className="hidden sm:inline">{periodText.long}</span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {years.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
            <SelectItem value={LAST12}>Últimos 12 meses</SelectItem>
            <SelectItem value={CUSTOM}>Personalizado</SelectItem>
          </SelectContent>
        </Select>
      </label>
      <MonthSelect label="De" months={options} value={value.from} format={label} short={shortLabel} current={current}
        onChange={(m) => set(m, value.to)} />
      <MonthSelect label="Até" months={options} value={value.to} format={label} short={shortLabel} current={current}
        onChange={(m) => set(value.from, m)} />
    </div>
  )
}

// Quantos meses de `from` a `to`, inclusive
const months = (from, to) => {
  const [y1, m1] = from.split('-').map(Number)
  const [y2, m2] = to.split('-').map(Number)
  return Math.max(1, (y2 * 12 + m2) - (y1 * 12 + m1) + 1)
}

const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro',
  'Outubro', 'Novembro', 'Dezembro']

// Meses numa grade de 3 colunas, agrupados por ano: o ano inteiro aparece de uma vez,
// sem rolar, de janeiro (em cima, à esquerda) a dezembro (embaixo, à direita)
const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
// sem a marca de selecionado (não cabe na grade): o mês escolhido fica destacado
const GRID_ITEM = 'justify-center px-2 py-1.5 data-[state=checked]:bg-muted data-[state=checked]:font-semibold [&>span:first-child]:hidden'

function MonthSelect({ label, months, value, format, short, current, onChange }) {
  const byYear = new Map()  // (Map.groupBy ainda falta em Safari mais antigos)
  for (const m of months) byYear.set(m.slice(0, 4), [...(byYear.get(m.slice(0, 4)) ?? []), m])
  return (
    <label className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger size="sm" className="w-full sm:w-32">
          <SelectValue>
            <span className="sm:hidden">{short(value)}</span>
            <span className="hidden sm:inline">{format(value)}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" className="w-60 p-1">
          {[...byYear].map(([year, list]) => (
            <SelectGroup key={year}>
              {byYear.size > 1 && <SelectLabel className="px-2 pt-2 pb-1 text-xs">{year}</SelectLabel>}
              <div className="grid grid-cols-3 gap-1">
                {list.map((m) => (
                  <SelectItem key={m} value={m} disabled={m > current} className={GRID_ITEM}>
                    {MONTH_SHORT[Number(m.slice(5)) - 1]}
                  </SelectItem>
                ))}
              </div>
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </label>
  )
}

// Tabela mês a mês, com o resultado acumulado, o total e a média do período
// Despesas das categorias filtradas, mês a mês, com o total e a média do período
function CategoryMonthsTable({ series, label, months }) {
  const total = series.reduce((s, m) => s + m.expenses, 0)
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Mês</TableHead>
          <TableHead className="text-right">Despesas em {label}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {series.map((s) => (
          <TableRow key={s.month}>
            <TableCell>{monthShort(s.month)}</TableCell>
            <TableCell className="tabular text-right">{money(s.expenses)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="tabular text-right">{money(total)}</TableCell>
        </TableRow>
        <TableRow>
          <TableCell>Média ({months} {months === 1 ? 'mês' : 'meses'})</TableCell>
          <TableCell className="tabular text-right">{money(total / months)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}

function MonthsTable({ series, summary, months }) {
  let running = 0
  const total = summary.income - summary.expenses
  const cell = (v, extra) => <TableCell className={cn('tabular text-right', v < 0 && 'text-negative', extra)}>{money(v)}</TableCell>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Mês</TableHead>
          <TableHead className="text-right">Receitas</TableHead>
          <TableHead className="text-right">Despesas</TableHead>
          <TableHead className="text-right">Resultado</TableHead>
          <TableHead className="text-right">Acumulado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {series.map((s) => {
          running += s.income - s.expenses
          return (
            <TableRow key={s.month}>
              <TableCell>{monthShort(s.month)}</TableCell>
              {cell(s.income)}
              {cell(s.expenses)}
              {cell(s.income - s.expenses)}
              {cell(running)}
            </TableRow>
          )
        })}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          {cell(summary.income)}
          {cell(summary.expenses)}
          {cell(total)}
          <TableCell />
        </TableRow>
        <TableRow>
          <TableCell>Média ({months} {months === 1 ? 'mês' : 'meses'})</TableCell>
          {cell(summary.income / months)}
          {cell(summary.expenses / months)}
          {cell(total / months)}
          <TableCell />
        </TableRow>
      </TableFooter>
    </Table>
  )
}

function PeriodSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-16 w-72" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
      </div>
      <div className="grid gap-4 lg:grid-cols-5">
        <Skeleton className="h-80 rounded-xl lg:col-span-3" />
        <Skeleton className="h-80 rounded-xl lg:col-span-2" />
      </div>
    </div>
  )
}
