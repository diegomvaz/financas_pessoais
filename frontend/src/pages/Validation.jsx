import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCheck, Clock, FileUp, Trash2 } from 'lucide-react'
import { api } from '../api'
import ConfirmDialog from '../components/ConfirmDialog'
import Stat from '../components/Stat'
import { billMonth } from '../details'
import { dateShort, money } from '../format'
import { useMediaQuery } from '../media'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

// Situação de cada linha da conferência (financas/statements.py)
const STATUS = {
  ok: { label: 'conferida', variant: 'secondary', hint: 'Está no arquivo e na Pluggy, com o mesmo valor' },
  diff: { label: 'valor diferente', variant: 'destructive', hint: 'Está nos dois, mas o valor não é o mesmo' },
  provisional: { label: 'provisória', variant: 'default',
    hint: 'A Pluggy ainda não trouxe: virou uma transação provisória, que conta nos totais até ela chegar' },
  only_file: { label: 'só no arquivo', variant: 'destructive',
    hint: 'Está no arquivo, mas não na Pluggy, que já trouxe compras de depois dessa data. Não conta nos totais' },
  only_api: { label: 'só na Pluggy', variant: 'destructive', hint: 'Veio pela Pluggy nesta fatura, mas não está no arquivo' },
}
const DIVERGENT = ['diff', 'only_file', 'only_api']
const FILTERS = [
  { id: 'divergent', label: 'Divergências', match: (s) => DIVERGENT.includes(s) },
  { id: 'provisional', label: 'Provisórias', match: (s) => s === 'provisional' },
  { id: 'ok', label: 'Conferidas', match: (s) => s === 'ok' },
  { id: 'all', label: 'Todas', match: () => true },
]

const shortBill = (ym) => {
  const text = billMonth(ym)
  return text ? text[0].toUpperCase() + text.slice(1) : ym
}
// Valor do ponto de vista do bolso: negativo = gasto
const flowText = (v) => (v == null ? '—' : `${v > 0 ? '+' : '−'} ${money(Math.abs(v))}`)
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''} ${money(Math.abs(v))}`.trim()

// O arquivo vem do app do banco em UTF-8 ou no Windows-1252 que o cabeçalho do OFX declara
async function readText(file) {
  const bytes = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/**
 * Validação: faturas do cartão importadas de arquivo OFX (Nubank) e a conferência
 * com o que veio pela Pluggy. O que a Pluggy ainda não trouxe vira transação
 * provisória, que some quando a transação de verdade chega.
 */
export default function Validation({ profile }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)  // { account_id, bill }
  const [reload, setReload] = useState(0)
  const canEdit = !profile.readOnly

  useEffect(() => {
    let live = true
    api.get('/api/statements')
      .then((d) => {
        if (!live) return
        setData(d)
        // Mantém a fatura escolhida; senão, a mais recente
        setSelected((cur) => (cur && d.statements.some((s) => s.account_id === cur.account_id && s.bill === cur.bill)
          ? cur : d.statements[0] ? { account_id: d.statements[0].account_id, bill: d.statements[0].bill } : null))
      })
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [reload])
  const refresh = useCallback(() => setReload((n) => n + 1), [])

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <ValidationSkeleton />

  return (
    <>
      <div>
        <p className="text-sm text-muted-foreground">Validação</p>
        <h1 className="display text-3xl">Faturas do cartão</h1>
      </div>

      {canEdit
        ? <Upload cards={data.cards} onImported={(s) => { setSelected({ account_id: s.account_id, bill: s.bill }); refresh() }} />
        : <p className="text-sm text-muted-foreground">A demonstração é somente leitura: não dá para importar faturas.</p>}

      <StatementList statements={data.statements} selected={selected} onSelect={setSelected}
        canEdit={canEdit} onDeleted={refresh} />

      {selected && <Comparison key={`${selected.account_id}/${selected.bill}/${reload}`} {...selected} />}
    </>
  )
}

function Upload({ cards, onImported }) {
  const [account, setAccount] = useState('auto')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState([])
  const input = useRef(null)

  async function send(files) {
    setBusy(true)
    setResults([])
    let last = null
    for (const file of files) {
      try {
        const s = await api.post('/api/statements', {
          filename: file.name, content: await readText(file), accountId: account === 'auto' ? null : account,
        })
        last = s
        const parts = [`${s.lines} lançamentos`, `${s.counts.ok + s.counts.diff} conferidos`]
        if (s.counts.provisional) parts.push(`${s.counts.provisional} provisórios`)
        const divergent = s.counts.diff + s.counts.only_file + s.counts.only_api
        if (divergent) parts.push(`${divergent} divergências`)
        setResults((r) => [...r, { ok: true, text: `${file.name}: fatura de ${billMonth(s.bill)} (${s.account_name}), ${parts.join(', ')}.` }])
      } catch (e) {
        setResults((r) => [...r, { ok: false, text: `${file.name}: ${e.message}` }])
      }
    }
    setBusy(false)
    if (input.current) input.current.value = ''
    if (last) onImported(last)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Importar fatura</CardTitle>
        <CardDescription>
          Exporte a fatura do cartão em OFX no app do Nubank, aberta ou fechada, e envie aqui. O que a Pluggy ainda
          não trouxe vira uma transação provisória, que conta nos totais até a de verdade chegar. Enviar de novo a mesma
          fatura troca a anterior.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select value={account} onValueChange={setAccount} disabled={busy}>
            <SelectTrigger className="sm:w-72" aria-label="Cartão da fatura"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Cartão: identificar pelo arquivo</SelectItem>
              {cards.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{c.connector_name ? ` · ${c.connector_name}` : ''}</SelectItem>)}
            </SelectContent>
          </Select>
          <input ref={input} type="file" accept=".ofx,application/x-ofx" multiple className="sr-only" tabIndex={-1}
            onChange={(e) => e.target.files.length && send([...e.target.files])} />
          <Button disabled={busy || !cards.length} onClick={() => input.current?.click()}>
            <FileUp /> {busy ? 'Importando…' : 'Escolher arquivos OFX'}
          </Button>
        </div>
        {!cards.length && <p className="text-sm text-muted-foreground">Nenhum cartão de crédito conectado.</p>}
        {results.length > 0 && (
          <ul role="status" className="space-y-1 text-sm">
            {results.map((r, i) => <li key={i} className={cn(!r.ok && 'text-negative')}>{r.text}</li>)}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function StatementList({ statements, selected, onSelect, canEdit, onDeleted }) {
  const [removing, setRemoving] = useState(null)  // fatura cuja exclusão está sendo confirmada
  const isSelected = (s) => selected?.account_id === s.account_id && selected?.bill === s.bill

  return (
    <Card>
      <CardHeader>
        <CardTitle>Faturas importadas</CardTitle>
        <CardDescription>Escolha uma para conferir com a Pluggy.</CardDescription>
      </CardHeader>
      <CardContent>
        {statements.length ? (
          <ul className="divide-y">
            {statements.map((s) => {
              const divergent = s.counts.diff + s.counts.only_file + s.counts.only_api
              const gap = Math.round((s.api_total - s.file_total) * 100) / 100
              return (
                <li key={`${s.account_id}/${s.bill}`} className="flex items-center gap-2">
                  <button type="button" onClick={() => onSelect({ account_id: s.account_id, bill: s.bill })}
                    aria-current={isSelected(s) || undefined}
                    className={cn('-mx-2 flex min-w-0 flex-1 flex-col gap-1 rounded-md px-2 py-3 text-left transition-colors hover:bg-muted/60',
                      'sm:flex-row sm:items-center sm:gap-4', isSelected(s) && 'bg-muted')}>
                    <span className="min-w-0 sm:w-56">
                      <span className="block font-medium">Fatura de {billMonth(s.bill)}</span>
                      <span className="block truncate text-xs text-muted-foreground">{s.account_name} · {s.filename || 'arquivo'}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="font-normal">{s.counts.ok + s.counts.diff} conferidas</Badge>
                      {s.counts.provisional > 0 && <Badge className="font-normal">{s.counts.provisional} provisórias</Badge>}
                      {divergent > 0 && <Badge variant="destructive" className="font-normal">{divergent} divergências</Badge>}
                    </span>
                    <span className="tabular text-sm sm:ml-auto sm:text-right">
                      {money(s.file_total)}
                      <span className="block text-xs text-muted-foreground">
                        {gap === 0 ? 'igual à Pluggy' : `Pluggy ${money(s.api_total)}`}
                      </span>
                    </span>
                  </button>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label="Remover fatura importada" title="Remover fatura importada"
                      className="text-muted-foreground hover:text-negative" onClick={() => setRemoving(s)}>
                      <Trash2 />
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma fatura importada ainda.</p>
        )}
      </CardContent>
      {removing && <RemoveStatement s={removing} onClose={() => setRemoving(null)} onDeleted={onDeleted} />}
    </Card>
  )
}

function RemoveStatement({ s, onClose, onDeleted }) {
  const { provisional } = s.counts
  return (
    <ConfirmDialog destructive title="Remover fatura importada?" confirmLabel="Remover" busyLabel="Removendo…"
      description="A fatura sai da conferência. Dá para importar o arquivo de novo depois."
      onClose={onClose}
      onConfirm={async () => {
        await api.del(`/api/statements/${encodeURIComponent(s.account_id)}/${s.bill}`)
        onDeleted()
      }}>
      <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
        <p className="font-medium">Fatura de {billMonth(s.bill)}</p>
        <p className="truncate text-xs text-muted-foreground">{s.account_name} · {s.filename || 'arquivo'} · {s.lines} lançamentos</p>
      </div>
      <p className="text-sm">
        {provisional
          ? <>{provisional === 1 ? 'A transação provisória' : `As ${provisional} transações provisórias`} dela, que a Pluggy
              ainda não trouxe, também {provisional === 1 ? 'sai' : 'saem'} dos totais
              ({money(s.provisional_total)}).</>
          : 'Ela não tem transações provisórias: os totais não mudam.'}
      </p>
    </ConfirmDialog>
  )
}

function Comparison({ account_id, bill }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState(null)
  const wide = useMediaQuery('(min-width: 768px)')

  useEffect(() => {
    let live = true
    api.get(`/api/statements/${encodeURIComponent(account_id)}/${bill}`)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [account_id, bill])

  if (error) return <p className="text-negative">{error}</p>
  if (!data) return <Skeleton className="h-96" />

  const count = (f) => data.rows.filter((r) => f.match(r.status)).length
  // Abre nas divergências, se houver; senão em todas
  const active = filter ?? (count(FILTERS[0]) ? 'divergent' : 'all')
  const rows = data.rows.filter((r) => FILTERS.find((f) => f.id === active).match(r.status))
  const gap = Math.round((data.api_total - data.file_total) * 100) / 100
  const provisional = data.rows.filter((r) => r.status === 'provisional')
  const divergent = data.counts.diff + data.counts.only_file + data.counts.only_api

  return (
    <section className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">Conferência · {data.account_name}</p>
        <h2 className="display text-2xl">{shortBill(bill)}</h2>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat icon={FileUp} label="No arquivo" value={money(data.file_total)}
          note={`${data.lines} lançamentos, sem o pagamento da fatura anterior`} />
        <Stat icon={CheckCheck} label="Na Pluggy" value={money(data.api_total)}
          note={gap === 0 ? 'igual ao arquivo' : `${signed(gap)} em relação ao arquivo`} />
        <Stat icon={AlertTriangle} label="Divergências" value={divergent}
          valueClass={divergent ? 'text-negative' : undefined}
          note={divergent ? 'valor diferente ou de um lado só' : 'tudo bate'} />
        <Stat icon={Clock} label="Provisórias" value={money(data.provisional_total)}
          note={`${provisional.length} ${provisional.length === 1 ? 'lançamento' : 'lançamentos'} que a Pluggy ainda não trouxe`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Lançamentos</CardTitle>
          <CardDescription>
            {data.cutoff
              ? <>A Pluggy trouxe compras deste cartão até {dateShort(data.cutoff)}. Do arquivo, o que é de depois e ainda não veio
                  vira provisória; o que é de antes e não veio fica como divergência, fora dos totais.</>
              : 'A Pluggy ainda não trouxe compras deste cartão: tudo o que está no arquivo vira provisória.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Sem contêiner com rolagem: numa tela estreita as abas quebram de linha */}
          <Tabs value={active} onValueChange={setFilter}>
            <TabsList aria-label="Quais lançamentos mostrar" className="flex-wrap justify-start gap-y-2 group-data-horizontal/tabs:h-auto">
              {FILTERS.map((f) => (
                <TabsTrigger key={f.id} value={f.id} className="h-8">
                  {f.label} <Badge variant="secondary" className="tabular h-4 px-1 text-[10px]">{count(f)}</Badge>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {!rows.length
            ? <p className="py-6 text-center text-sm text-muted-foreground">Nada aqui.</p>
            : wide ? <RowsTable rows={rows} /> : <RowsList rows={rows} />}
        </CardContent>
      </Card>
    </section>
  )
}

function StatusBadge({ status }) {
  const s = STATUS[status]
  return <Badge variant={s.variant} className="font-normal" title={s.hint}>{s.label}</Badge>
}

const rowKey = (r) => r.file?.key ?? r.api.id
const rowDate = (r) => (r.file ?? r.api).date
// Mesma descrição dos dois lados (sem diferenciar maiúsculas e o "Parcela"): mostra uma só
const sameText = (a, b) => (a ?? '').toLowerCase().replace(/\s*-\s*parcela\s*/, ' ') === (b ?? '').toLowerCase()

function RowsTable({ rows }) {
  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="w-24">Data</TableHead>
          <TableHead>No arquivo</TableHead>
          <TableHead>Na Pluggy</TableHead>
          <TableHead className="w-32 text-right">Arquivo</TableHead>
          <TableHead className="w-32 text-right">Pluggy</TableHead>
          <TableHead className="w-36">Situação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={rowKey(r)}>
            <TableCell className="tabular text-muted-foreground">{dateShort(rowDate(r))}</TableCell>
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
  )
}

function RowsList({ rows }) {
  return (
    <ul className="divide-y">
      {rows.map((r) => (
        <li key={rowKey(r)} className="flex items-start justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{(r.file ?? r.api).description}</p>
            <p className="truncate text-xs text-muted-foreground">
              <span className="tabular">{dateShort(rowDate(r))}</span>
              {r.status === 'diff' && <> · Pluggy <span className="tabular text-negative">{flowText(r.api.flow)}</span></>}
              {r.file && r.api && !sameText(r.file.description, r.api.description) && <> · Pluggy: {r.api.description}</>}
            </p>
            <div className="mt-1"><StatusBadge status={r.status} /></div>
          </div>
          <span className="tabular text-sm font-medium whitespace-nowrap">{flowText(r.file?.amount ?? r.api.flow)}</span>
        </li>
      ))}
    </ul>
  )
}

function ValidationSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-64" />
      <Skeleton className="h-40" />
      <Skeleton className="h-56" />
    </div>
  )
}
