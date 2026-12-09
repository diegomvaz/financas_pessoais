import { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, CreditCard, Landmark, Scale, Wallet } from 'lucide-react'
import { api } from '../api'
import CategoryBars from '../components/CategoryBars'
import IncomeModeTabs from '../components/IncomeModeTabs'
import MonthlyChart from '../components/MonthlyChart'
import RefreshButton from '../components/RefreshButton'
import Stat from '../components/Stat'
import TransactionList from '../components/TransactionList'
import { dateShort, money, monthShort, monthTitle, timeAgo, dateTime } from '../format'
import { categoriesText, categoryExpenses } from '../categorySeries'
import { EMPTY_FILTERS } from '../filters'
import { useIncomeMode } from '../incomeMode'
import { useMediaQuery } from '../media'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

const ACCOUNT_TYPE = { BANK: 'Conta', CREDIT: 'Cartão de crédito', INVESTMENT: 'Investimento', LOAN: 'Empréstimo' }
const ACCOUNT_ICON = { BANK: Landmark, CREDIT: CreditCard }

export default function Dashboard({ profile, goToSettings }) {
  const [month, setMonth] = useState(null)
  const [data, setData] = useState(null)
  const [txs, setTxs] = useState([])
  const [categories, setCategories] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState(null)
  const [, startTransition] = useTransition()
  // Receitas pela média de 12 meses ou do mês: vale para o card Receitas e o gráfico
  const [incomeMode, setIncomeMode] = useIncomeMode()
  // Filtros da lista de transações; o clique numa barra de categoria filtra por ela (e o
  // gráfico passa a mostrar a evolução das despesas da categoria filtrada)
  const [txFilters, setTxFilters] = useState(EMPTY_FILTERS)
  const filterCategory = useCallback((label) => {
    setTxFilters((f) => {
      const only = f.categories.length === 1 && f.categories[0] === label
      return { ...f, categories: only ? [] : [label] }  // clicar de novo tira o filtro
    })
  }, [])

  // Contar as extraordinárias nos totais: entradas em receitas, saídas em despesas
  const [withExtra, setWithExtra] = useState(false)
  // Cache por mês (promessas): voltar a um mês já visto e ir para os vizinhos,
  // que são pré-carregados, é instantâneo. Esvazia quando os dados mudam.
  const cache = useRef(new Map())
  // chave do cache: o mês e o interruptor (as transações são as mesmas, os totais não)
  const keyOf = useCallback((m) => `${m ?? ''}|${withExtra ? 1 : 0}`, [withExtra])
  const fetchMonth = useCallback((m) => {
    const key = keyOf(m)
    if (!cache.current.has(key)) {
      const q = new URLSearchParams()
      if (m) q.set('month', m)
      const tq = q.toString() ? `?${q}` : ''
      if (withExtra) q.set('extraordinary', '1')
      const p = Promise.all([api.get(`/api/dashboard?${q}`), api.get(`/api/transactions${tq}`)])
        .then(([d, t]) => ({ d, txs: t.transactions }))
      p.catch(() => cache.current.delete(key))
      cache.current.set(key, p)
    }
    return cache.current.get(key)
  }, [keyOf, withExtra])
  const refresh = useCallback(() => {
    cache.current.clear()
    setReload((n) => n + 1)
  }, [])

  useEffect(() => {
    let live = true
    fetchMonth(month).then(({ d, txs: list }) => {
      if (!live) return
      cache.current.set(keyOf(d.month), Promise.resolve({ d, txs: list }))
      // A troca de mês re-renderiza a lista inteira: em transição, sem travar cliques
      startTransition(() => {
        setData(d)
        setTxs(list)
        if (!month) setMonth(d.month)
      })
      const prefetch = () => {
        const oldest = d.months.at(-1)
        const older = addMonths(d.month, -1)
        const newer = addMonths(d.month, 1)
        if (oldest && older >= oldest) fetchMonth(older)
        if (newer <= ym(new Date())) fetchMonth(newer)
      }
      if (window.requestIdleCallback) window.requestIdleCallback(prefetch)
      else setTimeout(prefetch, 300)
    }).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [month, reload, fetchMonth, keyOf])

  useEffect(() => {
    api.get('/api/categories').then(setCategories).catch(() => {})
  }, [reload])

  // Mês escolhido (ou o interruptor) ainda carregando: o título já mostra o novo mês, o resto esmaece
  const loading = data && ((month && data.month !== month) || data.with_extraordinary !== withExtra)
  // Contando as extraordinárias, elas deixam de ser "fora do total" na lista: não ficam
  // esmaecidas nem são ocultadas pelo interruptor de transferências (como no Acumulado)
  const shownTxs = useMemo(() => (data?.with_extraordinary
    ? txs.map((t) => (t.kind === 'extraordinary' ? { ...t, kind: null } : t)) : txs), [data, txs])

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <DashboardSkeleton />

  if (!data.accounts.length) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <CardHeader>
          <CardTitle>Nenhuma conta conectada ainda</CardTitle>
          <CardDescription>
            {profile.readOnly
              ? 'A demonstração ainda não foi sincronizada. Tente de novo em alguns minutos.'
              : 'Adicione uma conexão bancária para ver seus dados aqui.'}
          </CardDescription>
        </CardHeader>
        {!profile.readOnly && (
          <CardContent><Button onClick={goToSettings}>Ir para Conexões</Button></CardContent>
        )}
      </Card>
    )
  }

  const { summary, series, accounts } = data
  // Saldo das contas no fim do mês escolhido (no mês atual, o de agora): a foto do último
  // dia do mês ou, sem ela, estimado a partir de hoje (reports.bank_balance)
  const { balance } = data
  const avgIncome = incomeMode === 'avg'
  const incomeOf = (s) => (avgIncome ? s.income_avg : s.income)
  const income = avgIncome ? series.at(-1).income_avg : summary.income  // series termina no mês escolhido
  const result = income - summary.expenses
  const prev = series.length > 1 ? series[series.length - 2] : null

  return (
    <>
      {/* Cabeçalho: mês e atualização */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">Resumo do mês</p>
          <MonthPicker months={data.months} value={month ?? data.month} onChange={setMonth} />
        </div>
        <div className="flex flex-col gap-1 sm:items-end">
          {!profile.readOnly && (
            <RefreshButton onDone={refresh} onMessage={setNotice} />
          )}
          <span className="text-xs text-muted-foreground" title={dateTime(data.syncedAt)}>
            Dados atualizados {timeAgo(data.syncedAt)}
          </span>
        </div>
      </div>
      {notice && (
        <p role="status" className={cn('rounded-lg border px-3 py-2 text-sm',
          notice.ok ? 'border-positive/30 bg-positive/5' : 'border-negative/30 bg-negative/5 text-negative')}>
          {notice.text}
        </p>
      )}

      {/* Dados do mês: esmaecem enquanto o próximo mês carrega */}
      <div className="flex items-center gap-2" title="Valores grandes e pontuais (carro, imóvel, empréstimo): ligado, as entradas contam como receita e as saídas como despesa">
        <Switch id="month-with-extraordinary" size="sm" checked={withExtra} onCheckedChange={setWithExtra} />
        <Label htmlFor="month-with-extraordinary" className="cursor-pointer text-sm font-normal text-muted-foreground">
          Incluir extraordinárias
        </Label>
      </div>

      <div aria-busy={loading || undefined}
        className={cn('space-y-6 transition-opacity duration-200', loading && 'pointer-events-none opacity-50')}>
      {/* Indicadores */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat icon={ArrowUpRight} iconClass="text-income" label={avgIncome ? 'Receitas (média 12 meses)' : 'Receitas'}
          value={money(income)} note={prev && <Delta now={income} before={incomeOf(prev)} month={prev.month} />} />
        <Stat icon={ArrowDownRight} iconClass="text-expense" label="Despesas" value={money(summary.expenses)}
          note={prev && <Delta now={summary.expenses} before={prev.expenses} month={prev.month} />} />
        <Stat icon={Scale} label="Resultado" value={`${result >= 0 ? '+' : '−'} ${money(Math.abs(result))}`}
          valueClass={result >= 0 ? 'text-positive' : 'text-negative'}
          note={<>{avgIncome ? 'média de receitas − despesas' : 'receitas − despesas'}<InvestedNote value={summary.invested} />
            <ExtraordinaryNote value={summary.extraordinary} included={data.with_extraordinary} /></>} />
        <Stat icon={Wallet} label="Saldo em contas" value={money(balance.value)}
          valueClass={balance.value < 0 ? 'text-negative' : undefined}
          note={!balance.date ? 'contas bancárias, hoje'
            : <span title={balance.estimated ? 'Saldo de hoje menos o que entrou e saiu das contas depois desse dia' : undefined}>
              em {dateShort(balance.date)}{balance.estimated && ', estimado'}
            </span>} />
      </section>

      {/* Gráfico e categorias */}
      <section className="grid gap-4 lg:grid-cols-5">
        <ChartCard series={series} selected={data.month} onSelect={setMonth} incomeMode={incomeMode}
          onIncomeModeChange={setIncomeMode} categories={txFilters.categories} />
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Despesas por categoria</CardTitle>
            <CardDescription>{monthTitle(data.month)} · sem fatura, investimentos{data.with_extraordinary ? '' : ', extraordinários'} e transferências entre suas contas</CardDescription>
          </CardHeader>
          <CardContent><CategoryBars categories={summary.categories} selected={txFilters.categories}
            onSelect={filterCategory} /></CardContent>
        </Card>
      </section>

      {/* Transações */}
      {/* overflow-clip (e não hidden): não cria área de rolagem, então o cabeçalho da
          tabela de transações gruda no topo da página */}
      <Card className="overflow-clip">
        <CardHeader>
          <CardTitle>Transações</CardTitle>
          <CardDescription>{monthTitle(data.month)}</CardDescription>
          <CardAction><Badge variant="secondary" className="tabular">{txs.length}</Badge></CardAction>
        </CardHeader>
        <CardContent><TransactionList transactions={shownTxs} categories={categories} editable={!profile.readOnly}
          onChanged={refresh} filters={txFilters} onFiltersChange={setTxFilters} /></CardContent>
      </Card>

      </div>

      {/* Contas */}
      <section>
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Contas conectadas</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((a) => {
            const Icon = ACCOUNT_ICON[a.type] ?? Wallet
            return (
              <Card key={a.id} className="py-4">
                <CardContent className="flex items-center gap-3 px-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted">
                    <Icon className="size-5 text-muted-foreground" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={a.name}>{a.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {a.connector_name} · {ACCOUNT_TYPE[a.type] ?? a.type}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular text-sm font-semibold">{money(a.balance)}</p>
                    <p className="text-xs text-muted-foreground">{a.type === 'CREDIT' ? 'fatura' : 'saldo'}</p>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </section>
    </>
  )
}

// Lista do seletor: janela fixa com o mês atual e os anteriores. A cada mês novo, o
// mais antigo sai. As setas vão além da lista, mês a mês, até o mais antigo com dados.
// Meses futuros (parcelas do cartão) ficam de fora.
const MONTH_WINDOW = 12
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number)
  return ym(new Date(y, m - 1 + n, 1))
}
const lastMonths = (n, today = new Date()) => Array.from({ length: n }, (_, i) => addMonths(ym(today), -i))

function MonthPicker({ months: withData, value, onChange }) {
  const current = ym(new Date())
  const window_ = lastMonths(MONTH_WINDOW)  // do mais novo ao mais antigo
  // Exibida do mais antigo (em cima) ao mais recente (embaixo)
  const list = (window_.includes(value) ? window_ : [...window_, value]).toSorted()
  const oldest = withData.at(-1) ?? window_.at(-1)  // withData vem do mais novo ao mais antigo
  const older = value > oldest ? addMonths(value, -1) : null
  const newer = value < current ? addMonths(value, 1) : null
  return (
    <div className="-ml-1 flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" disabled={!older} onClick={() => onChange(older)} aria-label="Mês anterior">
        <ChevronLeft />
      </Button>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Escolher mês"
          className="h-auto border-0 bg-transparent px-1 text-2xl font-semibold tracking-tight shadow-none dark:bg-transparent dark:hover:bg-transparent">
          <SelectValue>{monthTitle(value)}</SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="max-h-96">
          {list.map((m) => <SelectItem key={m} value={m}>{monthTitle(m)}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button variant="ghost" size="icon-sm" disabled={!newer} onClick={() => onChange(newer)} aria-label="Próximo mês">
        <ChevronRight />
      </Button>
    </div>
  )
}

// Investimentos ficam fora de receitas e despesas; aqui aparece o saldo do mês
function InvestedNote({ value }) {
  if (!value) return null
  return (
    <span className="mt-0.5 block" title="Aplicações menos resgates no mês; não entram em receitas nem despesas">
      {money(Math.abs(value))} {value > 0 ? 'investidos' : 'resgatados'}
    </span>
  )
}

// Extraordinários (carro, imóvel, empréstimo...): fora do resultado, salvo com o
// interruptor "Incluir extraordinárias" (`included`); detalhe na visão de patrimônio
function ExtraordinaryNote({ value, included }) {
  if (!value) return null
  const text = `${money(Math.abs(value))} ${value > 0 ? 'em extraordinários' : 'de entradas extraordinárias'}`
  return (
    <span className="mt-0.5 block" title={included
      ? 'Valores grandes e pontuais, contados no resultado: entradas em receitas, saídas em despesas. Veja em Patrimônio'
      : 'Valores grandes e pontuais; não entram em receitas nem despesas. Veja em Patrimônio'}>
      {included ? `inclui ${text}` : text}
    </span>
  )
}

function Delta({ now, before, month }) {
  if (!before) return <>sem dados de {monthShort(month)}</>
  const pct = Math.round(((now - before) / before) * 100)
  return <>{pct > 0 ? '▲' : pct < 0 ? '▼' : '='} {Math.abs(pct)}% vs {monthShort(month)}</>
}

// `categories`: as categorias filtradas na lista (rótulos); com alguma, o gráfico e a
// tabela mostram só a evolução das despesas delas, sem receitas nem resultado
const ChartCard = memo(function ChartCard({ series: all, selected, onSelect, incomeMode, onIncomeModeChange,
  categories }) {
  const [table, setTable] = useState(false)
  // A API manda 12 meses: todos nas telas largas, os 6 últimos no celular
  const wide = useMediaQuery('(min-width: 768px)')
  const raw = useMemo(() => (wide ? all : all.slice(-6)), [all, wide])
  const avg = incomeMode === 'avg'
  const series = useMemo(() => (avg ? raw.map((s) => ({ ...s, income: s.income_avg })) : raw), [raw, avg])
  const incomeLabel = avg ? 'Receitas (média 12 meses)' : 'Receitas'
  const filtered = categories.length > 0
  const byCategory = useMemo(() => (filtered ? categoryExpenses(raw, categories) : null), [raw, categories, filtered])
  const categoryText = categoriesText(categories)
  return (
    // flex-1 no conteúdo: o gráfico estica até a altura do cartão de categorias
    <Card className="lg:col-span-3">
      <CardHeader>
        <CardTitle>{filtered ? `Despesas em ${categoryText}` : 'Resultado e despesas'}</CardTitle>
        {filtered && <CardDescription>Por mês · clique de novo na categoria para voltar ao resultado</CardDescription>}
        <CardAction>
          <Button variant="ghost" size="sm" onClick={() => setTable((v) => !v)}>{table ? 'Gráfico' : 'Tabela'}</Button>
        </CardAction>
        {!filtered && <IncomeModeTabs value={incomeMode} onChange={onIncomeModeChange} />}
      </CardHeader>
      <CardContent className="flex-1">
        {filtered ? (table ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mês</TableHead>
                <TableHead className="text-right">Despesas em {categoryText}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byCategory.map((s) => (
                <TableRow key={s.month} className="cursor-pointer" onClick={() => onSelect(s.month)}
                  data-state={s.month === selected ? 'selected' : undefined}>
                  <TableCell>{monthShort(s.month)}</TableCell>
                  <TableCell className="tabular text-right">{money(s.expenses)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <MonthlyChart series={byCategory} selected={selected} expensesLabel={`Despesas em ${categoryText}`} />
        )) : table ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mês</TableHead>
                <TableHead className="text-right">{incomeLabel}</TableHead>
                <TableHead className="text-right">Despesas</TableHead>
                <TableHead className="text-right">Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {series.map((s) => (
                <TableRow key={s.month} className="cursor-pointer" onClick={() => onSelect(s.month)}
                  data-state={s.month === selected ? 'selected' : undefined}>
                  <TableCell>{monthShort(s.month)}</TableCell>
                  <TableCell className="tabular text-right">{money(s.income)}</TableCell>
                  <TableCell className="tabular text-right">{money(s.expenses)}</TableCell>
                  <TableCell className={cn('tabular text-right', s.income - s.expenses < 0 && 'text-negative')}>
                    {money(s.income - s.expenses)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <MonthlyChart series={series} selected={selected} incomeLabel={incomeLabel} />
        )}
      </CardContent>
    </Card>
  )
})

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-12 w-64" />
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
