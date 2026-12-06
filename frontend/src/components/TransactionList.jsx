import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { categoryPt, dateShort, dayHeader, money } from '../format'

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

// Transações do mês: tabela em telas largas, lista agrupada por dia no celular.
export default function TransactionList({ transactions }) {
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return transactions
    return transactions.filter((t) =>
      [t.description, categoryPt(t.category), t.account_name].some((s) => s?.toLowerCase().includes(q)))
  }, [transactions, query])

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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-24">Data</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Conta</TableHead>
                <TableHead className="text-right">Valor</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((t) => (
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
