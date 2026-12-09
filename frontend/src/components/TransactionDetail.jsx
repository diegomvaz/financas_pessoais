import { useCallback, useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { api } from '../api'
import { useBackToClose } from '../back'
import { categoryPt, dateTime, dateWithWeekday, money } from '../format'
import {
  bankLabel, billMonth, cardPaymentTypeLabel, dateWithTime, feeLabel, formatCnpj, mccLabel, operationLabel,
  paymentMethodLabel, statusLabel, transactionMoment,
} from '../details'
import { OUTSIDE, PROVISIONAL_HINT, accountText } from '../transactions'
import CategoryPicker from './CategoryPicker'

/**
 * Detalhes de uma transação, num modal. `t` é a linha da lista (mostrada na hora);
 * o resto vem de GET /api/transactions/<id>, com o JSON completo da Pluggy.
 */
export default function TransactionDetail({ t, onClose, categories, onChanged, editable }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const close = useBackToClose(onClose)  // voltar do celular fecha o modal

  const load = useCallback(() => {
    let live = true
    api.get(`/api/transactions/${encodeURIComponent(t.id)}`)
      .then((d) => live && setDetail(d))
      .catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [t.id])
  useEffect(load, [load])

  const d = detail ?? t
  const raw = detail?.raw ?? {}
  const moment = transactionMoment(raw, t.date)

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="break-words">{d.description}</DialogTitle>
          <DialogDescription>{moment ?? dateWithWeekday(d.date)} · {accountText(d)}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('font-heading text-3xl font-normal tabular', d.flow > 0 && 'text-positive')}>
            {d.flow > 0 ? '+' : '−'} {money(Math.abs(d.flow))}
          </span>
          {d.status === 'PENDING' && <Badge variant="outline" className="font-normal">pendente</Badge>}
          {d.provisional && <Badge variant="outline" className="border-dashed font-normal">provisória</Badge>}
          {OUTSIDE[d.kind] && <Badge variant="secondary" className="font-normal">{OUTSIDE[d.kind].label}</Badge>}
        </div>

        {error && <p className="text-sm text-negative">{error}</p>}
        {!detail && !error && <DetailSkeleton />}
        {detail && (
          <div className="space-y-5">
            <Summary d={detail} raw={raw} moment={moment} categories={categories} editable={editable}
              onChanged={() => { onChanged?.(); load() }} />
            <Payment raw={raw} />
            <CardSection raw={raw} installments={detail.installments} />
            <Merchant raw={raw} />
            <Pair d={detail} />
            <Technical d={detail} raw={raw} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Compra em moeda estrangeira: o valor da lista é o em reais; este, o da compra
const foreignMoney = (v, currency) => {
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(Math.abs(v))
  } catch {
    return `${currency} ${Math.abs(v)}`
  }
}

// --- seções -----------------------------------------------------------------------

const present = (v) => v != null && v !== '' && v !== false

/** Seção com pares rótulo/valor; linhas sem valor somem, e a seção some se ficar vazia. */
function Section({ title, rows }) {
  const shown = rows.filter(([, v]) => present(v))
  if (!shown.length) return null
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      <dl className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {shown.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function ruleText(rule) {
  if (!rule) return null
  if (rule.kind === 'transaction') return 'escolhida por você nesta transação'
  if (rule.kind === 'card') return `regra sua: compras no cartão final ${rule.match}`
  return `regra sua: descrição contém “${rule.match}”`
}

function Summary({ d, raw, moment, categories, editable, onChanged }) {
  const op = operationLabel(raw.operationType)
  const opInfo = raw.operationTypeAdditionalInfo
  const sameInfo = opInfo && op && opInfo.replaceAll('_', ' ').toLowerCase() === op.toLowerCase()
  return (
    <Section title="Resumo" rows={[
      ['Data', moment ?? dateWithWeekday(d.date)],
      ['Conta', [d.connector_name, accountText(d)].filter(Boolean).join(' · ')],
      ['Categoria', <CategoryPicker key="c" t={d} categories={categories} onChanged={onChanged} editable={editable} />],
      ['Origem da categoria', d.rule ? ruleText(d.rule) : 'Pluggy'],
      ['Categoria da Pluggy', d.category_source !== 'pluggy' && categoryPt(d.pluggy_category)],
      ['Extraordinário', (editable || d.extraordinary) && (
        <ExtraordinarySwitch key="x" d={d} editable={editable} onChanged={onChanged} />
      )],
      ['Nos totais', OUTSIDE[d.kind]?.hint ?? (d.flow < 0 ? 'conta como despesa'
        : d.account_type === 'CREDIT' ? 'estorno ou crédito no cartão: abate as despesas' : 'conta como receita')],
      ['Situação', d.provisional ? `Provisória. ${PROVISIONAL_HINT}` : statusLabel(d.status)],
      ['Arquivo da fatura', raw.statement?.file],
      ['Tipo de operação', op && (opInfo && !sameInfo ? `${op} · ${opInfo}` : op)],
      ['Descrição no banco', raw.descriptionRaw && raw.descriptionRaw !== d.description && raw.descriptionRaw],
      ['Saldo após', raw.balance != null && money(raw.balance)],
      ['Moeda', raw.currencyCode && raw.currencyCode !== 'BRL' && raw.currencyCode],
    ]} />
  )
}

// Marcação de extraordinário: à parte da categoria, tira a transação da visão mensal
function ExtraordinarySwitch({ d, editable, onChanged }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  if (!editable) return 'sim: fora da visão mensal, aparece em Patrimônio'
  const change = async (value) => {
    setSaving(true)
    setError('')
    try {
      await api.put(`/api/transactions/${encodeURIComponent(d.id)}/extraordinary`, { extraordinary: value })
      onChanged?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Switch id="extraordinary" size="sm" checked={d.extraordinary} disabled={saving} onCheckedChange={change} />
      <label htmlFor="extraordinary" className="cursor-pointer text-muted-foreground">
        {d.extraordinary ? 'fora da visão mensal, aparece em Patrimônio' : 'valor grande e pontual (carro, imóvel, empréstimo)?'}
      </label>
      {error && <span className="text-negative">{error}</span>}
    </span>
  )
}

function partyRows(p) {
  if (!p) return []
  const doc = p.documentNumber?.value
  return [
    ['Nome', p.name],
    [p.documentNumber?.type ?? 'Documento', doc],
    ['Banco', bankLabel(p.routingNumber) ?? (p.routingNumberISPB && `ISPB ${p.routingNumberISPB}`)],
    ['Agência', p.branchNumber],
    ['Conta', p.accountNumber],
  ]
}

function Payment({ raw }) {
  const p = raw.paymentData
  if (!p) return null
  const b = p.boletoMetadata ?? {}
  return (
    <>
      <Section title="Pagamento" rows={[
        ['Forma', paymentMethodLabel(p.paymentMethod)],
        ['Mensagem', p.reason],
        ['Referência', p.referenceNumber],
        ['Linha digitável', b.digitableLine],
        ['Valor do boleto', b.baseAmount != null && money(b.baseAmount)],
        ['Juros', b.interestAmount ? money(b.interestAmount) : null],
        ['Desconto', b.discountAmount ? money(b.discountAmount) : null],
      ]} />
      <Section title="Quem recebeu" rows={partyRows(p.receiver)} />
      <Section title="Quem pagou" rows={partyRows(p.payer)} />
    </>
  )
}

// Valor total de uma compra parcelada: exato com todas as parcelas no banco, senão estimado
function totalText(inst, raw) {
  if (!inst) return null
  if (inst.exact) return money(inst.total)
  const each = money(Math.abs(raw.amount ?? 0))
  return `≈ ${money(inst.total)} (estimado: ${inst.count} × ${each}; só ${inst.known} das ${inst.count} parcelas estão aqui)`
}

function CardSection({ raw, installments: inst }) {
  const c = raw.creditCardMetadata
  if (!c) return null
  const parcel = c.totalInstallments > 1 ? `${c.installmentNumber ?? '?'} de ${c.totalInstallments}` : null
  return (
    <Section title={parcel ? 'Compra parcelada no cartão' : 'Cartão'} rows={[
      ['Valor total da compra', totalText(inst, raw)],
      ['Data da compra', dateWithTime(c.purchaseDate)],
      ['Parcela', parcel],
      ['Final do cartão', c.cardNumber],
      ['Forma', cardPaymentTypeLabel(c.paymentType)],
      ['Fatura', billMonth(c.billForecastDate)],
      ['Tipo de estabelecimento', mccLabel(c.payeeMCC)],
      ['Tarifa', feeLabel(c.feeTypeAdditionalInfo) ?? (c.feeType && c.feeType !== 'OTHER' ? feeLabel(c.feeType) : null)],
      ['Valor na moeda da compra', raw.amountInAccountCurrency != null && raw.currencyCode && raw.currencyCode !== 'BRL'
        && foreignMoney(raw.amount, raw.currencyCode)],
      ['Outros', c.otherCreditsAdditionalInfo && c.otherCreditsAdditionalInfo !== 'NA' && c.otherCreditsAdditionalInfo],
    ]} />
  )
}

function Merchant({ raw }) {
  const m = raw.merchant
  if (!m) return null
  return (
    <Section title="Estabelecimento" rows={[
      ['Nome', m.name],
      ['Razão social', m.businessName !== m.name && m.businessName],
      ['CNPJ', formatCnpj(m.cnpj)],
      ['Atividade (CNAE)', m.cnae],
      ['Categoria', m.category && categoryPt(m.category)],
    ]} />
  )
}

function Pair({ d }) {
  const p = d.pair
  if (!p) return null
  const title = d.kind === 'internal' ? 'Pagamento de fatura pareado' : 'Outra ponta da transferência'
  return (
    <Section title={title} rows={[
      ['Data', dateWithWeekday(p.date)],
      ['Descrição', p.description],
      ['Conta', accountText(p)],
      ['Valor', `${p.flow > 0 ? '+' : '−'} ${money(Math.abs(p.flow))}`],
    ]} />
  )
}

function Technical({ d, raw }) {
  return (
    <details className="group rounded-lg border px-3 py-2 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-muted-foreground select-none hover:text-foreground">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
        Dados técnicos e JSON completo da Pluggy
      </summary>
      <div className="mt-3 space-y-3">
        <Section title="Identificação" rows={[
          ['ID da transação', <code key="id" className="text-xs">{d.id}</code>],
          ['ID da categoria', raw.categoryId],
          ['Criada na Pluggy', raw.createdAt && dateTime(raw.createdAt)],
          ['Atualizada na Pluggy', raw.updatedAt && dateTime(raw.updatedAt)],
          ['Baixada aqui', d.synced_at && dateTime(d.synced_at)],
        ]} />
        <pre className="max-h-72 overflow-auto rounded-md bg-muted p-3 text-xs leading-relaxed">
          {JSON.stringify(raw, null, 2)}
        </pre>
      </div>
    </details>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-4" style={{ width: `${90 - i * 12}%` }} />)}
    </div>
  )
}
