import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Landmark, PiggyBank, Sparkles, TrendingUp } from 'lucide-react'
import { api } from '../api'
import CategoryBars from '../components/CategoryBars'
import Stat from '../components/Stat'
import TransactionList from '../components/TransactionList'
import WealthChart from '../components/WealthChart'
import { EMPTY_FILTERS } from '../filters'
import { money, monthShort, monthTitle } from '../format'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

const sum = (series, key) => series.reduce((s, m) => s + m[key], 0)
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

/**
 * Visão de patrimônio: para onde foi o dinheiro nos últimos 12 meses. O resultado de
 * cada mês (receitas − despesas da visão mensal) foi economizado, investido, gasto em
 * algo extraordinário (carro, imóvel, empréstimo) ou ficou em conta (a sobra).
 */
export default function Wealth({ profile }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [table, setTable] = useState(false)
  const [categories, setCategories] = useState([])
  const [reload, setReload] = useState(0)
  const refresh = useCallback(() => setReload((n) => n + 1), [])
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const txCard = useRef(null)
  const filterCategory = useCallback((label) => {
    setFilters((f) => {
      const only = f.categories.length === 1 && f.categories[0] === label
      return { ...f, categories: only ? [] : [label] }  // clicar de novo tira o filtro
    })
    txCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  useEffect(() => {
    api.get('/api/wealth').then(setData).catch((e) => setError(e.message))
    api.get('/api/categories').then((c) => setCategories(c.categories)).catch(() => {})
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

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <WealthSkeleton />

  const { series, extraordinary } = data
  const first = series[0].month
  const saved = sum(series, 'result')
  const extra = sum(series, 'extraordinary')
  const net = data.netWorth

  return (
    <>
      <div>
        <p className="text-sm text-muted-foreground">Patrimônio</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {monthShort(first)} a {monthShort(data.month)}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Para onde foi o resultado de cada mês: economizado, investido, gasto em algo
          extraordinário (carro, imóvel, empréstimo) ou o que ficou em conta.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat icon={Landmark} label="Patrimônio hoje" value={money(net.total)}
          valueClass={net.total < 0 ? 'text-negative' : undefined}
          note={<>
            <span className="block">investimentos {money(net.investments)}</span>
            <span className="block">+ contas {money(net.accounts)}</span>
          </>} />
        <Stat icon={PiggyBank} iconClass="text-[var(--saved)]" label="Economizado" value={signed(saved)}
          valueClass={saved >= 0 ? 'text-positive' : 'text-negative'} note="receitas − despesas da visão mensal" />
        <Stat icon={Sparkles} iconClass="text-[var(--extraordinary)]" label="Extraordinário" value={money(Math.abs(extra))}
          note={extra >= 0 ? 'saídas − entradas extraordinárias' : 'entrou mais do que saiu'} />
        {/* extra = saídas − entradas; no resultado, o extraordinário entra com o sinal do
            gráfico (+ entrou, − saiu): o quanto o patrimônio mudou no período */}
        <Stat icon={TrendingUp} label="Resultado do ano" value={signed(saved - extra)}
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
          <CardContent><Composition items={net.items} total={net.total} /></CardContent>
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
          <CardDescription>Por mês, nos últimos 12 meses · economizado, extraordinário e patrimônio</CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" onClick={() => setTable((v) => !v)}>{table ? 'Gráfico' : 'Tabela'}</Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {table ? <MonthsTable series={series} /> : <WealthChart series={series} />}
          <p className="mt-3 text-xs text-muted-foreground">
            Patrimônio: ponto cheio é o saldo real (o app guarda uma foto a cada sincronização); ponto vazado
            é estimado a partir do mês seguinte, descontando o que entrou e saiu, sem a valorização dos
            investimentos nem o que não está conectado. A sobra também é aproximada:
            compras no cartão contam no mês da compra, e a conta só paga a fatura depois.
          </p>
        </CardContent>
      </Card>

      {/* overflow-clip: o cabeçalho da tabela gruda no topo da página, como no Painel */}
      <Card ref={txCard} className="scroll-mt-4 overflow-clip">
        <CardHeader>
          <CardTitle>Transações extraordinárias</CardTitle>
          <CardDescription>
            De {monthTitle(first).toLowerCase()} a {monthTitle(data.month).toLowerCase()}
          </CardDescription>
          <CardAction><Badge variant="secondary" className="tabular">{extraordinary.length}</Badge></CardAction>
        </CardHeader>
        <CardContent>
          {extraordinary.length ? (
            <TransactionList transactions={extraordinary} categories={categories} editable={!profile.readOnly}
              onChanged={refresh} filters={filters} onFiltersChange={setFilters} outsideToggle={false} withYear />
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhuma ainda. No Painel, abra os detalhes de um valor grande e pontual e ligue “Extraordinário”.
            </p>
          )}
        </CardContent>
      </Card>
    </>
  )
}

function MonthsTable({ series }) {
  const cols = [
    ['income', 'Receitas'], ['expenses', 'Despesas'], ['result', 'Economizado'],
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

// Subtipos da Pluggy, para a linha de detalhe de cada aplicação ou conta
const SUBTYPE = {
  TREASURY: 'Tesouro Direto', CDB: 'CDB', LCI: 'LCI', LCA: 'LCA', LC: 'LC', CRI: 'CRI', CRA: 'CRA',
  DEBENTURE: 'Debênture', REAL_ESTATE_FUND: 'Fundo imobiliário', STOCK: 'Ações', BDR: 'BDR',
  CHECKING_ACCOUNT: 'Conta corrente', SAVINGS_ACCOUNT: 'Poupança',
}
const monthYear = (iso) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`

// Composição do patrimônio: cada aplicação e conta, com a barra proporcional à maior,
// o valor e a % do total. Aplicação em roxo (a cor de Investido), conta em cinza; o
// tipo vem escrito na linha de detalhe, então a cor não é a única pista.
function Composition({ items, total }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-muted-foreground">Nenhum saldo ainda.</p>
  const max = Math.max(...items.map((x) => x.balance))
  return (
    <div className="space-y-3">
      {items.map((x, i) => {
        const detail = [SUBTYPE[x.subtype] ?? x.type, x.institution,
          x.due_date && `vence ${monthYear(x.due_date)}`].filter(Boolean)
        const gain = x.applied ? x.balance - x.applied : null
        return (
          <div key={`${x.kind}-${x.name}-${i}`}>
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
          </div>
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
