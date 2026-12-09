import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Landmark, PiggyBank, Sparkles, TrendingUp } from 'lucide-react'
import { api } from '../api'
import CategoryBars from '../components/CategoryBars'
import IncomeModeTabs from '../components/IncomeModeTabs'
import InvestmentMovements from '../components/InvestmentMovements'
import Stat from '../components/Stat'
import TransactionList from '../components/TransactionList'
import WealthChart from '../components/WealthChart'
import { CLEAR, EMPTY_FILTERS } from '../filters'
import { useIncomeMode, wealthByIncomeMode } from '../incomeMode'
import { investmentSubtype, money, monthShort, monthTitle } from '../format'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

const sum = (series, key) => series.reduce((s, m) => s + m[key], 0)
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

/**
 * Visão de patrimônio: para onde foi o dinheiro no ano escolhido. O resultado de
 * cada mês (receitas − despesas da visão mensal) foi economizado, investido, gasto em
 * algo extraordinário (carro, imóvel, empréstimo) ou ficou em conta (a sobra).
 */
export default function Wealth({ profile }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [table, setTable] = useState(false)
  const [incomeMode, setIncomeMode] = useIncomeMode()  // o mesmo alternante da visão Mensal
  const avgIncome = incomeMode === 'avg'
  const [categories, setCategories] = useState(null)
  const [reload, setReload] = useState(0)
  const refresh = useCallback(() => setReload((n) => n + 1), [])
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const txCard = useRef(null)
  // tabela de baixo: transações extraordinárias ou movimentações dos investimentos
  const [tab, setTab] = useState('extraordinary')
  const [investment, setInvestment] = useState(null)  // chave da linha da composição
  const showTable = (which) => {
    setTab(which)
    txCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const filterCategory = (label) => {
    setFilters((f) => {
      const only = f.categories.length === 1 && f.categories[0] === label
      return { ...f, categories: only ? [] : [label] }  // clicar de novo tira o filtro
    })
    showTable('extraordinary')
  }
  const selectInvestment = (key) => {
    setInvestment((k) => (k === key ? null : key))  // clicar de novo tira o filtro
    showTable('investments')
  }

  // Ano (AAAA), de janeiro a dezembro; no ano atual, o padrão, até o mês atual
  const [year, setYear] = useState(thisYear)
  const chooseYear = (value) => {
    setYear(value)
    setFilters((f) => ({ ...f, ...CLEAR.date }))  // o filtro de data (meses) era do período anterior
    setInvestment(null)
  }

  useEffect(() => {
    let live = true
    api.get(`/api/wealth?year=${year}`)
      .then((d) => live && setData(d)).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [reload, year])
  useEffect(() => {
    api.get('/api/categories').then(setCategories).catch(() => {})
  }, [reload])

  // Extraordinários por categoria, com sinal (o fluxo: + entrou, − saiu)
  const byCategory = useMemo(() => {
    const groups = new Map()
    for (const t of data?.extraordinary ?? []) {
      const g = groups.get(t.category) ?? { category: t.category, total: 0, count: 0 }
      g.total += t.flow
      g.count += 1
      groups.set(t.category, g)
    }
    return [...groups.values()]
  }, [data])

  // Pela média de receitas, o economizado é o mesmo resultado da visão Mensal
  const series = useMemo(() => data && wealthByIncomeMode(data.series, incomeMode), [data, incomeMode])

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <WealthSkeleton />

  const { extraordinary, movements } = data
  const tabs = (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList aria-label="O que mostrar na tabela">
        <TabsTrigger value="extraordinary">
          Extraordinárias <Badge variant="secondary" className="tabular h-4 px-1 text-[10px]">{extraordinary.length}</Badge>
        </TabsTrigger>
        <TabsTrigger value="investments">
          Investimentos <Badge variant="secondary" className="tabular h-4 px-1 text-[10px]">{movements.length}</Badge>
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
  const first = series[0].month
  // Cards do topo pelas receitas reais (data.series), qualquer que seja o alternante do
  // gráfico: o economizado bate com o resultado do Acumulado no mesmo ano (sem as
  // extraordinárias) e o resultado do ano, com elas
  const saved = sum(data.series, 'result')
  const extra = sum(data.series, 'extraordinary')
  const net = data.netWorth
  // Ano pedido ainda carregando: o resto esmaece
  const loading = data.year !== year
  const periodText = first === data.month ? monthTitle(first) : `${monthShort(first)} a ${monthShort(data.month)}`

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">Patrimônio</p>
          <h1 className="display text-3xl">{periodText}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Para onde foi o resultado de cada mês: economizado, investido, gasto em algo
            extraordinário (carro, imóvel, empréstimo) ou o que ficou em conta.
          </p>
        </div>
        {/* o seletor mostra na hora o período pedido, antes de os dados chegarem */}
        <YearPicker months={data.months} value={year} onChange={chooseYear} />
      </div>

      <div aria-busy={loading || undefined}
        className={cn('space-y-6 transition-opacity duration-200', loading && 'pointer-events-none opacity-50')}>
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat icon={Landmark} label="Patrimônio hoje" value={money(net.total)}
          valueClass={net.total < 0 ? 'text-negative' : undefined}
          note={<>
            <span className="block">investimentos {money(net.investments)}</span>
            <span className="block">+ contas {money(net.accounts)}</span>
          </>} />
        <Stat icon={PiggyBank} accent="var(--saved)" label="Economizado" value={signed(saved)}
          valueClass={saved >= 0 ? 'text-positive' : 'text-negative'}
          note="receitas − despesas, sem as extraordinárias" />
        <Stat icon={Sparkles} accent="var(--extraordinary)" label="Extraordinário" value={signed(-extra)}
          valueClass={extra > 0 ? 'text-negative' : 'text-positive'}  // extra = saídas − entradas
          note={extra >= 0 ? 'saídas − entradas extraordinárias' : 'entrou mais do que saiu'} />
        {/* extra = saídas − entradas; no resultado, o extraordinário entra com o sinal do
            gráfico (+ entrou, − saiu): o quanto o patrimônio mudou no período */}
        <Stat icon={TrendingUp} accent={saved - extra >= 0 ? 'var(--positive)' : 'var(--negative)'} label="Resultado do ano" value={signed(saved - extra)}
          valueClass={saved - extra >= 0 ? 'text-positive' : 'text-negative'}
          note={<>
            <span className="block">economizado {signed(saved)}</span>
            <span className="block">+ extraordinário {signed(-extra)}</span>
          </>} />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Composição do patrimônio</CardTitle>
            <CardDescription>Hoje, por aplicação e conta · sem bens, dívidas e faturas a pagar</CardDescription>
          </CardHeader>
          <CardContent><Composition items={net.items} total={net.total} selected={investment}
            onSelect={selectInvestment} /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Extraordinários por categoria</CardTitle>
            <CardDescription>{monthShort(first)} a {monthShort(data.month)} · + entrou, − saiu</CardDescription>
          </CardHeader>
          <CardContent><CategoryBars categories={byCategory} selected={filters.categories} onSelect={filterCategory}
            signed empty="Nenhuma transação extraordinária no período." /></CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Para onde foi o dinheiro</CardTitle>
          <CardDescription>Por mês, em {data.year} · economizado e extraordinário em barras, patrimônio em linha</CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" onClick={() => setTable((v) => !v)}>{table ? 'Gráfico' : 'Tabela'}</Button>
          </CardAction>
          <IncomeModeTabs value={incomeMode} onChange={setIncomeMode} />
        </CardHeader>
        <CardContent>
          {table ? <MonthsTable series={series} avgIncome={avgIncome} /> : <WealthChart series={series} />}
          <p className="mt-3 text-xs text-muted-foreground">
            Patrimônio: ponto cheio é o saldo real (o app guarda uma foto a cada sincronização); ponto vazado
            é estimado a partir do mês seguinte, descontando o que entrou e saiu, sem a valorização dos
            investimentos nem o que não está conectado. A sobra também é aproximada:
            compras no cartão contam no mês da compra, e a conta só paga a fatura depois.
          </p>
        </CardContent>
      </Card>

      {/* overflow-clip: o cabeçalho da tabela gruda no topo da página, como na visão Mensal */}
      <Card ref={txCard} className="scroll-mt-4 overflow-clip">
        {/* no celular as abas vão para o conteúdo: o cabeçalho fica com uma coluna só */}
        <CardHeader className="max-sm:!grid-cols-1">
          <CardTitle>{tab === 'extraordinary' ? 'Transações extraordinárias' : 'Movimentações dos investimentos'}</CardTitle>
          <CardDescription>
            De {monthTitle(first).toLowerCase()} a {monthTitle(data.month).toLowerCase()}
            {tab === 'investments' && ' · clique numa aplicação da composição para filtrar'}
          </CardDescription>
          {/* ao lado do título; no celular, numa linha própria abaixo (não cabe) */}
          <CardAction className="hidden sm:block">{tabs}</CardAction>
        </CardHeader>
        <CardContent>
          <div className="mb-3 sm:hidden">{tabs}</div>
          {tab === 'investments' ? (
            <InvestmentMovements key={data.year} movements={movements} selected={investment} onClear={() => setInvestment(null)} />
          ) : extraordinary.length ? (
            <TransactionList transactions={extraordinary} categories={categories} editable={!profile.readOnly}
              onChanged={refresh} filters={filters} onFiltersChange={setFilters} outsideToggle={false} withYear />
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhuma ainda. Na visão Mensal, abra os detalhes de um valor grande e pontual e ligue “Extraordinário”.
            </p>
          )}
        </CardContent>
      </Card>
      </div>
    </>
  )
}

const thisYear = () => String(new Date().getFullYear())

// Ano: os anos com dados até o atual, do mais novo ao mais antigo
function YearPicker({ months, value, onChange }) {
  const now = thisYear()
  // months: os meses com dados, do API; anos depois do atual só teriam parcelas futuras
  const years = [...new Set([now, ...months.map((m) => m.slice(0, 4))])]
    .filter((y) => y <= now).sort().reverse()
  return (
    <label className="grid gap-1 text-xs text-muted-foreground">
      Ano
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger size="sm" className="w-full sm:w-28"><SelectValue /></SelectTrigger>
        <SelectContent>
          {years.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
        </SelectContent>
      </Select>
    </label>
  )
}

function MonthsTable({ series, avgIncome }) {
  const cols = [
    ['income', avgIncome ? 'Receitas (média do período)' : 'Receitas'], ['expenses', 'Despesas'], ['result', 'Economizado'],
    ['invested', 'Investido'], ['extraordinary', 'Extraordinário'], ['free', 'Sobra'],
    ['net_worth', 'Patrimônio'],
  ]
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Mês</TableHead>
          {cols.map(([k, label]) => <TableHead key={k} className="text-right">{label}</TableHead>)}
        </TableRow>
      </TableHeader>
      <TableBody>
        {series.map((s) => (
          <TableRow key={s.month}>
            <TableCell>{monthShort(s.month)}</TableCell>
            {cols.map(([k]) => {
              const v = k === 'extraordinary' ? -s[k] : s[k]  // como no gráfico: + entrou, − saiu
              return (
                <TableCell key={k} className={cn('tabular text-right', (k === 'result' || k === 'free') && v < 0 && 'text-negative')}>
                  {k === 'net_worth' && s.net_worth_estimated && <span title="estimado">≈ </span>}{v == null ? '—' : money(v)}
                </TableCell>
              )
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

const monthYear = (iso) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`

// Composição do patrimônio: cada aplicação e conta, com a barra proporcional à maior,
// o valor e a % do total. Aplicação em roxo (a cor de Investido), conta em cinza; o
// tipo vem escrito na linha de detalhe, então a cor não é a única pista.
// Cada aplicação é clicável (`onSelect`): mostra as movimentações dela na tabela de baixo.
function Composition({ items, total, selected, onSelect }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-muted-foreground">Nenhum saldo ainda.</p>
  const max = Math.max(...items.map((x) => x.balance))
  return (
    <div className="space-y-0.5">
      {items.map((x, i) => {
        const detail = [investmentSubtype(x.subtype) ?? x.type, x.institution,
          x.due_date && `vence ${monthYear(x.due_date)}`].filter(Boolean)
        const gain = x.applied ? x.balance - x.applied : null
        const clickable = x.kind === 'investment' && x.key
        const active = clickable && selected === x.key
        const Row = clickable ? 'button' : 'div'
        return (
          <Row key={`${x.kind}-${x.name}-${i}`}
            {...(clickable && {
              type: 'button', onClick: () => onSelect?.(x.key), 'aria-pressed': active,
              title: active ? 'Clique para ver as movimentações de todos' : 'Clique para ver as movimentações',
            })}
            className={cn('-mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1.5 text-left',
              clickable && 'cursor-pointer transition-[opacity,background-color] hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 focus-visible:outline-none',
              active && 'bg-muted/60', selected && !active && 'opacity-50 hover:opacity-100')}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium" title={x.name}>{x.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {detail.join(' · ')}
                  {gain != null && <> · aplicado {money(x.applied)} ({gain >= 0 ? '+' : '−'} {money(Math.abs(gain))})</>}
                </span>
              </span>
              <span className="shrink-0 tabular">
                <span className="font-medium">{money(x.balance)}</span>
                <span className="ml-1.5 inline-block w-9 text-right text-xs text-muted-foreground">
                  {total > 0 ? Math.round((x.balance / total) * 100) : 0}%
                </span>
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className={cn('h-full rounded-full', x.kind === 'investment' ? 'bg-[var(--invested)]' : 'bg-muted-foreground/50')}
                style={{ width: `${Math.max(0, (x.balance / max) * 100)}%` }} />
            </div>
          </Row>
        )
      })}
    </div>
  )
}

function WealthSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-16 w-72" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  )
}
