import { useEffect, useState } from 'react'
import { Landmark, PiggyBank, Sparkles, TrendingUp, Wallet } from 'lucide-react'
import { api } from '../api'
import Stat from '../components/Stat'
import WealthChart from '../components/WealthChart'
import { dateShort, money, monthShort, monthTitle } from '../format'
import { accountText } from '../transactions'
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
export default function Wealth() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [table, setTable] = useState(false)

  useEffect(() => {
    api.get('/api/wealth').then(setData).catch((e) => setError(e.message))
  }, [])

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <WealthSkeleton />

  const { series, extraordinary } = data
  const first = series[0].month
  const saved = sum(series, 'result')
  const invested = sum(series, 'invested')
  const extra = sum(series, 'extraordinary')
  const free = sum(series, 'free')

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
        <Stat icon={PiggyBank} iconClass="text-[var(--saved)]" label="Economizado" value={signed(saved)}
          valueClass={saved >= 0 ? 'text-positive' : 'text-negative'} note="receitas − despesas da visão mensal" />
        <Stat icon={TrendingUp} iconClass="text-[var(--invested)]" label="Investido" value={signed(invested)}
          note={invested >= 0 ? 'aplicado − resgatado' : 'resgatou mais do que aplicou'} />
        <Stat icon={Sparkles} iconClass="text-[var(--extraordinary)]" label="Extraordinário" value={money(Math.abs(extra))}
          note={extra >= 0 ? 'saídas − entradas extraordinárias' : 'entrou mais do que saiu'} />
        <Stat icon={Wallet} label="Sobra em conta" value={signed(free)} valueClass={free < 0 ? 'text-negative' : undefined}
          note={<>economizado − investido − extraordinário
            <span className="mt-0.5 block"><Landmark className="mr-1 inline size-3" aria-hidden="true" />saldo hoje: {money(data.bankBalance)}</span></>} />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Para onde foi o dinheiro</CardTitle>
          <CardDescription>Por mês, nos últimos 12 meses</CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" onClick={() => setTable((v) => !v)}>{table ? 'Gráfico' : 'Tabela'}</Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {table ? <MonthsTable series={series} /> : <WealthChart series={series} />}
          <p className="mt-3 text-xs text-muted-foreground">
            A sobra é aproximada: compras no cartão contam no mês da compra, e a conta só paga a fatura depois.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Extraordinários</CardTitle>
          <CardDescription>
            Transações na categoria Extraordinário, de {monthTitle(first).toLowerCase()} a {monthTitle(data.month).toLowerCase()}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {extraordinary.length ? <ExtraordinaryList items={extraordinary} /> : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhuma ainda. No Painel, troque a categoria de um valor grande e pontual para “Extraordinário”.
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
            {cols.map(([k]) => (
              <TableCell key={k} className={cn('tabular text-right', (k === 'result' || k === 'free') && s[k] < 0 && 'text-negative')}>
                {money(s[k])}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function ExtraordinaryList({ items }) {
  return (
    <ul className="divide-y">
      {items.map((t) => (
        <li key={t.id} className="flex items-start justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium" title={t.description}>{t.description}</p>
            <p className="truncate text-xs text-muted-foreground">
              <span className="tabular">{dateShort(t.date)}</span> · {accountText(t)}
            </p>
          </div>
          <span className={cn('tabular text-sm font-medium whitespace-nowrap', t.flow > 0 && 'text-positive')}>
            {t.flow > 0 ? '+' : '−'} {money(Math.abs(t.flow))}
          </span>
        </li>
      ))}
    </ul>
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
