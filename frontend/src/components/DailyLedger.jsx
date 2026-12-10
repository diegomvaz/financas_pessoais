import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Landmark, Scale, TrendingUp,
} from 'lucide-react'
import { api } from '../api'
import { categoryPt, dateShort, dateWithWeekday, money, monthTitle } from '../format'
import { useMediaQuery } from '../media'
import Stat from './Stat'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

// Tipos de alerta (financas/ledger.py)
const ALERT_LABELS = {
  balance: 'saldo não bate',
  investment_without_account: 'investimento sem a conta',
  account_without_investment: 'conta sem o investimento',
  investment_amount_diff: 'valor diferente',
  own_transfer: 'transferência sem a outra ponta',
  bill_without_card: 'fatura sem o cartão',
  card_without_account: 'cartão sem a conta',
  yield: 'rendimento estranho',
}
// Para onde o dinheiro foi: só os movimentos entre as suas contas, cartões e investimentos
const FLOW_LABELS = { transfer: 'entre contas', card: 'fatura', investment: 'investimento', reinvest: 'reaplicação' }
const TX_KIND = { transfer: 'entre contas', card: 'fatura', investment: 'investimento' }

const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''} ${money(Math.abs(v))}`.trim()
const currentMonth = () => {
  const d = new Date(Date.now() - 3 * 3600 * 1000)  // Brasília
  return d.toISOString().slice(0, 7)
}
const addMonth = (ym, n) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/**
 * Extrato diário de um mês: o saldo de cada conta dia a dia (esperado pelas transações e
 * o informado pela Pluggy, quando gravado), os investimentos, para onde o dinheiro foi
 * e os alertas do que não bate (GET /api/ledger).
 */
export default function DailyLedger() {
  const [month, setMonth] = useState(currentMonth)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(() => new Set())  // dias abertos no extrato

  useEffect(() => {
    let live = true
    setError('')
    api.get(`/api/ledger?month=${month}`)
      .then((d) => {
        if (!live) return
        setData(d)
        setOpened(new Set(d.days.filter((day) => day.alerts.length).map((day) => day.day)))  // abre os com alerta
      })
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [month])

  const loading = data && data.month !== month
  // Meses com dados, até o atual
  const months = useMemo(() => {
    const now = currentMonth()
    const list = (data?.months ?? []).filter((m) => m <= now)
    return list.includes(now) ? list : [now, ...list]
  }, [data])

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <LedgerSkeleton />

  const oldest = months.at(-1)
  const openDay = (day) => {
    setOpened((s) => new Set(s).add(day))
    requestAnimationFrame(() => document.getElementById(`dia-${day}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const toggle = (day) => setOpened((s) => {
    const next = new Set(s)
    if (next.has(day)) next.delete(day)
    else next.add(day)
    return next
  })

  const accounts = data.accounts
  const known = accounts.filter((a) => a.opening != null)
  const opening = known.reduce((s, a) => s + a.opening, 0)
  const closing = known.reduce((s, a) => s + a.closing, 0)
  const inflow = accounts.reduce((s, a) => s + a.inflow, 0)
  const outflow = accounts.reduce((s, a) => s + a.outflow, 0)
  const errors = data.alerts.filter((a) => a.severity === 'error').length
  const checks = data.days.flatMap((d) => d.accounts.filter((a) => a.reported != null && !a.reference))
  const matching = checks.filter((a) => Math.abs(a.diff) < 0.01).length

  return (
    <div aria-busy={loading || undefined} className={cn('space-y-6 transition-opacity duration-200', loading && 'pointer-events-none opacity-50')}>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon-sm" aria-label="Mês anterior" disabled={month <= oldest}
          onClick={() => setMonth(addMonth(month, -1))}><ChevronLeft /></Button>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="w-48" aria-label="Mês"><SelectValue>{monthTitle(month)}</SelectValue></SelectTrigger>
          <SelectContent>
            {months.map((m) => <SelectItem key={m} value={m}>{monthTitle(m)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon-sm" aria-label="Mês seguinte" disabled={month >= currentMonth()}
          onClick={() => setMonth(addMonth(month, 1))}><ChevronRight /></Button>
      </div>

      <p className="text-sm text-muted-foreground">
        {data.recording_since
          ? <>Os saldos informados pela Pluggy são gravados desde {dateShort(data.recording_since)}, a cada sincronização.
              Antes disso, o saldo de cada dia é reconstruído pelas transações (estimado) e não dá para conferir.</>
          : 'Ainda não há saldos gravados: o saldo de cada dia é reconstruído pelas transações e não dá para conferir.'}
      </p>

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat icon={Landmark} label="Saldo em contas" value={money(closing)}
          note={<>no início do mês {money(opening)}</>} />
        <Stat icon={Scale} label="Entradas e saídas" value={signed(inflow - outflow)}
          valueClass={inflow - outflow < 0 ? 'text-negative' : undefined}
          note={<>entraram {money(inflow)} · saíram {money(outflow)}</>} />
        <Stat icon={Check} label="Saldos conferidos" value={checks.length ? `${matching} de ${checks.length}` : '—'}
          valueClass={checks.length && matching < checks.length ? 'text-negative' : undefined}
          note={checks.length ? 'saldos informados que batem com as transações' : data.days.some((d) => d.accounts.some((a) => a.reference)) ? 'só a primeira gravação, a referência: confere a partir da próxima' : 'nenhum saldo gravado no mês'} />
        <Stat icon={AlertTriangle} label="Alertas" value={data.alerts.length}
          valueClass={errors ? 'text-negative' : undefined}
          note={data.alerts.length ? `${errors} ${errors === 1 ? 'erro' : 'erros'}, ${data.alerts.length - errors} para conferir` : 'nada fora do esperado'} />
      </section>

      <Alerts alerts={data.alerts} onOpenDay={openDay} />
      <Accounts accounts={accounts} end={data.end} />
      {data.investments.length > 0 && <Investments investments={data.investments} end={data.end} />}

      <Card className="overflow-clip">
        <CardHeader>
          <CardTitle>Extrato dia a dia</CardTitle>
          <CardDescription>
            Os dias com movimentação, saldo gravado ou alerta. Clique num dia para ver as transações de cada conta e para
            onde o dinheiro foi.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.days.length ? (
            <ul className="divide-y">
              {data.days.map((d) => (
                <Day key={d.day} d={d} alerts={data.alerts} open={opened.has(d.day)} onToggle={() => toggle(d.day)} />
              ))}
            </ul>
          ) : <p className="py-6 text-center text-sm text-muted-foreground">Nada neste mês.</p>}
        </CardContent>
      </Card>
    </div>
  )
}

function Alerts({ alerts, onOpenDay }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Alertas</CardTitle>
        <CardDescription>
          O que não bate entre saldos, transações e investimentos. Erro: falta algo ou o saldo não fecha. Para conferir:
          diferenças que podem ter explicação (custos, contas ou investimentos não conectados).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {alerts.length ? (
          <ul className="divide-y">
            {alerts.map((a, i) => (
              <li key={i}>
                <button type="button" onClick={() => onOpenDay(a.day)}
                  className="-mx-2 block w-[calc(100%+1rem)] space-y-1 rounded-md px-2 py-2.5 text-left hover:bg-muted/60">
                  <span className="flex items-center gap-2">
                    <Badge variant={a.severity === 'error' ? 'destructive' : 'outline'} className="font-normal">
                      {a.severity === 'error' ? 'erro' : 'conferir'}
                    </Badge>
                    <span className="min-w-0 truncate text-sm font-medium">{ALERT_LABELS[a.kind] ?? a.kind}</span>
                    {a.amount != null && <span className="tabular ml-auto shrink-0 text-sm font-medium">{signed(a.amount)}</span>}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    <span className="tabular">{dateShort(a.day).slice(0, 5)}</span>{a.account && <> · {a.account}</>}
                  </span>
                  <span className="block text-sm">{a.message}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Check className="size-4 text-positive" /> Nenhum alerta neste mês.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

// Diferença informado − calculado. Nos investimentos, a que é esperada é o rendimento
function Diff({ diff, income = false, unexplained = false, reference = false }) {
  if (reference) {
    return <span className="text-muted-foreground" title="Primeira gravação de saldo: o calculado parte dela, então ainda não há o que conferir">referência</span>
  }
  if (diff == null) return <span className="text-muted-foreground">—</span>
  if (Math.abs(diff) < 0.01) return <span className="inline-flex items-center gap-1 text-positive"><Check className="size-3.5" /> bate</span>
  if (income && !unexplained) return <span className="text-muted-foreground">{signed(diff)} <span className="text-xs">rendimento</span></span>
  return <span className="font-medium text-negative">{signed(diff)}</span>
}

const reportedAt = (value, day) => (value == null
  ? <span className="text-muted-foreground">não gravado</span>
  : <>{money(value)} <span className="text-xs text-muted-foreground">({dateShort(day).slice(0, 5)})</span></>)
const opening = (r) => (r.opening == null ? '—' : <>{money(r.opening)}{r.opening_estimated && <span className="text-xs text-muted-foreground"> est.</span>}</>)

// Uma linha de rótulo e valor dos cartões do celular
function Field({ label, children, className }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-2', className)}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular text-right">{children}</dd>
    </div>
  )
}

/** Tabela no computador, cartões no celular (sem rolagem para o lado). */
function MonthTable({ title, description, rows, columns, name }) {
  const wide = useMediaQuery('(min-width: 768px)')
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {wide ? (
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[26%]">{name}</TableHead>
                {columns.map((c) => <TableHead key={c.label} className="text-right">{c.label}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="truncate" title={r.name}>{r.name ?? '—'}</TableCell>
                  {columns.map((c) => <TableCell key={c.label} className={cn('tabular text-right whitespace-normal', c.className?.(r))}>{c.render(r)}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="py-3">
                <p className="mb-1.5 truncate text-sm font-medium">{r.name ?? '—'}</p>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-0.5 text-sm min-[420px]:grid-cols-2">
                  {columns.map((c) => <Field key={c.label} label={c.label} className={c.className?.(r)}>{c.render(r)}</Field>)}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function Accounts({ accounts, end }) {
  const columns = [
    { label: 'Início', render: opening },
    { label: 'Entradas', render: (a) => money(a.inflow), className: () => 'text-positive' },
    { label: 'Saídas', render: (a) => money(a.outflow) },
    { label: `Calculado (${dateShort(end).slice(0, 5)})`, render: (a) => (a.closing == null ? '—' : money(a.closing)) },
    { label: 'Informado', render: (a) => reportedAt(a.reported, a.reported_day) },
    { label: 'Diferença', render: (a) => <Diff diff={a.reported_diff} reference={a.reference} /> },
  ]
  return (
    <MonthTable title="Contas no mês" name="Conta" rows={accounts} columns={columns}
      description={<>Calculado: o saldo pelas transações. Informado: o último saldo que a Pluggy deu no mês; a
        diferença compara esse saldo com as transações que ela já tinha naquele momento.</>} />
  )
}

function Investments({ investments, end }) {
  const columns = [
    { label: 'Início', render: opening },
    { label: 'Aplicado', render: (i) => (i.applied ? money(i.applied) : '—') },
    { label: 'Resgatado', render: (i) => (i.withdrawn ? money(i.withdrawn) : '—') },
    { label: `Calculado (${dateShort(end).slice(0, 5)})`, render: (i) => (i.closing == null ? '—' : money(i.closing)) },
    { label: 'Informado', render: (i) => reportedAt(i.reported, i.reported_day) },
    { label: 'Diferença', render: (i) => <Diff diff={i.reported_diff} income unexplained={i.unexplained} reference={i.reference} /> },
  ]
  return (
    <MonthTable title="Investimentos no mês" name="Investimento" rows={investments} columns={columns}
      description={<>Calculado: o saldo da gravação anterior mais as aplicações e menos os resgates. A diferença
        para o informado é o rendimento no período; fica em vermelho quando foge do esperado (pode faltar um
        movimento). Antes da primeira gravação, o saldo é estimado e sem rendimento.</>} />
  )
}

/** Calculado, informado e diferença de uma conta ou investimento no dia. */
function BalanceCheck({ c, income = false }) {
  if (c.expected == null && c.reported == null) return null
  return (
    <dl className="grid grid-cols-3 gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm">
      <div>
        <dt className="text-xs text-muted-foreground">Calculado{c.estimated && ' (estimado)'}</dt>
        <dd className="tabular">{c.expected == null ? '—' : money(c.expected)}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Informado</dt>
        <dd className="tabular">{c.reported == null ? <span className="text-muted-foreground">—</span> : money(c.reported)}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Diferença</dt>
        <dd className="tabular"><Diff diff={c.diff} income={income} unexplained={c.unexplained} reference={c.reference} /></dd>
      </div>
    </dl>
  )
}

function Day({ d, alerts, open, onToggle }) {
  const inflow = d.accounts.reduce((s, a) => s + (a.inflow ?? 0), 0)
  const outflow = d.accounts.reduce((s, a) => s + (a.outflow ?? 0), 0)
  const dayAlerts = d.alerts.map((i) => alerts[i])
  const errors = dayAlerts.filter((a) => a.severity === 'error').length
  const moves = d.flows.filter((f) => FLOW_LABELS[f.kind])
  const diverges = d.accounts.some((a) => !a.reference && a.diff != null && Math.abs(a.diff) >= 0.01)
    || d.investments.some((i) => i.unexplained)
  return (
    <li id={`dia-${d.day}`} className="scroll-mt-20">
      <button type="button" onClick={onToggle} aria-expanded={open}
        className="-mx-2 flex w-[calc(100%+1rem)] flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-2.5 text-left hover:bg-muted/60">
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
        <span className="font-medium capitalize">{dateWithWeekday(d.day)}</span>
        {dayAlerts.length > 0 && (
          <Badge variant={errors ? 'destructive' : 'outline'} className="font-normal">
            {dayAlerts.length} {dayAlerts.length === 1 ? 'alerta' : 'alertas'}
          </Badge>
        )}
        {!dayAlerts.length && diverges && <Badge variant="outline" className="font-normal">diferença</Badge>}
        <span className="tabular ml-auto text-sm">
          {inflow > 0 && <span className="text-positive">+ {money(inflow)}</span>}
          {inflow > 0 && outflow > 0 && <span className="text-muted-foreground"> · </span>}
          {outflow > 0 && <span>− {money(outflow)}</span>}
        </span>
      </button>
      {open && (
        <div className="space-y-5 pt-1 pb-4 md:pl-6">
          {dayAlerts.length > 0 && (
            <ul className="space-y-1 text-sm">
              {dayAlerts.map((a, i) => (
                <li key={i} className={cn('flex gap-2', a.severity === 'error' ? 'text-negative' : 'text-foreground')}>
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>{a.message}{a.amount != null && <span className="tabular"> ({signed(a.amount)})</span>}</span>
                </li>
              ))}
            </ul>
          )}
          {moves.length > 0 && (
            <section>
              <h3 className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Para onde o dinheiro foi</h3>
              <ul className="divide-y text-sm">
                {moves.map((f, i) => (
                  <li key={i} className="flex items-center gap-x-2 gap-y-0.5 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{f.from}</span>
                        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{f.to}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">{FLOW_LABELS[f.kind]}</span>
                    </span>
                    <span className="tabular shrink-0">{money(f.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {d.accounts.map((a) => <DayAccount key={a.id} a={a} />)}
          {d.investments.map((i) => <DayInvestment key={i.id} i={i} />)}
        </div>
      )}
    </li>
  )
}

function DayAccount({ a }) {
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 text-sm font-medium"><Landmark className="size-3.5 text-muted-foreground" /> {a.name}</h3>
      <BalanceCheck c={a} />
      {a.reported != null && Math.abs(a.ahead ?? 0) >= 0.01 && (
        <p className="text-xs text-muted-foreground">
          O saldo informado já incluía {signed(a.ahead)} de lançamentos datados para depois (o banco data o que é de
          fim de semana no próximo dia útil).
        </p>
      )}
      {a.transactions.length > 0 && (
        <ul className="divide-y text-sm">
          {a.transactions.map((t) => (
            <li key={t.id} className="flex items-center gap-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={t.description}>{t.description}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {categoryPt(t.category)}{TX_KIND[t.kind] && <> · {TX_KIND[t.kind]}</>}{t.status === 'PENDING' && ' · pendente'}
                </span>
              </span>
              <span className={cn('tabular shrink-0', t.amount > 0 && 'text-positive')}>{signed(t.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DayInvestment({ i }) {
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        <TrendingUp className="size-3.5 shrink-0 text-muted-foreground" /> <span className="truncate">{i.name ?? 'Investimento'}</span>
      </h3>
      <BalanceCheck c={i} income />
      {i.movements.length > 0 && (
        <ul className="divide-y text-sm">
          {i.movements.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-1.5">
              <span className="min-w-0 flex-1 truncate">{m.label}</span>
              <span className="tabular shrink-0">{signed(-m.flow)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function LedgerSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-64" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
      </div>
      <Skeleton className="h-64" />
    </div>
  )
}
