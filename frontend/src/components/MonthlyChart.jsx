import { useMemo } from 'react'
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'
import { useMediaQuery } from '../media'

// Uma série por mês em colunas, a das despesas ou a do resultado, e a média de 12 meses
// numa linha tracejada. Cores da paleta validada, que já trocam com o tema: despesas em
// --expense; o resultado pelo sinal, como o valor do card Resultado (--positive verde,
// --negative vermelho, distinto do laranja das despesas), abaixo do zero quando negativo.
// O mês escolhido fica em destaque no eixo (`selected`).
const resultColor = (v) => (v < 0 ? 'var(--negative)' : 'var(--positive)')
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

// Rótulos em até 6 meses (4 no celular): com mais meses, um a cada tantos, contando do
// último (o mês escolhido), que sempre tem. Valor curto ("3,2 mil"; com sinal no
// resultado), acima da coluna e, num resultado negativo, logo acima do zero (de onde a
// coluna desce), para não cair sobre os meses do eixo. Contorno na cor do card para ficar
// legível sobre a grade e a linha da média.
const short = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const shortSigned = (v) => `${v < 0 ? '−' : '+'}${short.format(Math.abs(v))}`
const LABEL = { fontSize: 10, fontWeight: 500, stroke: 'var(--card)', strokeWidth: 3, paintOrder: 'stroke' }

function BarLabel({ x, y, width, height, value, index, labeled, format, fill }) {
  if (value == null || !labeled(index)) return null
  return (
    <text {...LABEL} x={x + width / 2} y={Math.min(y, y + height) - 5} textAnchor="middle" fill={fill}>
      {format(value)}
    </text>
  )
}

// Com as extraordinárias incluídas, as colunas das despesas empilham a parte normal (na
// cor de sempre) e a extraordinária (--extra-segment), com o total no rótulo, que vai numa
// linha invisível, no topo da pilha. O resultado não é segmentado (sem `extra`).
const round2 = (v) => Math.round(v * 100) / 100

export function ExtraLegend({ normal }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="size-2.5" style={{ background: normal }} /> Normais</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-2.5 bg-(--extra-segment)" /> Extraordinárias</span>
    </div>
  )
}

/**
 * `series`: [{ month, value, extra? }], e no resultado também `income` e `expenses` (vão
 * na dica). `extra`: a parte extraordinária do valor (já somada nele), empilhada.
 * `kind`: 'expenses' ou 'result'. `label`: o nome da série. `average`: a média de 12
 * meses (null = sem dados). `incomeLabel`: o nome das receitas na dica do resultado.
 */
export default function MonthlyChart({ series, selected, kind = 'expenses', label, average, incomeLabel = 'Receitas' }) {
  const result = kind === 'result'
  const format = result ? shortSigned : (v) => short.format(v)
  const colorOf = (v) => (result ? resultColor(v) : 'var(--expense)')
  const config = { value: { label, color: result ? 'var(--positive)' : 'var(--expense)' } }
  const max = Math.max(0, ...series.map((s) => Math.abs(s.value)), Math.abs(average ?? 0))
  const wide = useMediaQuery('(min-width: 768px)')
  const last = series.length - 1
  const step = Math.ceil(series.length / (wide ? 6 : 4))
  const labeled = (index) => (last - index) % step === 0
  const stacked = series.some((s) => s.extra)
  const data = useMemo(() => series.map((s) => ({ ...s, base: stacked ? round2(s.value - (s.extra ?? 0)) : s.value })),
    [series, stacked])

  return (
    <div className="flex h-full flex-col gap-2">
    {stacked && <ExtraLegend normal={result ? 'var(--positive)' : 'var(--expense)'} />}
    <ChartContainer config={config} className="aspect-auto min-h-64 w-full flex-1">
      <ComposedChart data={data} margin={{ top: 20, right: 0, left: 0, bottom: 0 }} stackOffset="sign" accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          interval={0}
          tick={({ x, y, payload }) => (
            <text x={x} y={y + 10} textAnchor="middle"
              className={payload.value === selected ? 'fill-foreground font-semibold' : 'fill-muted-foreground'}>
              {monthShort(payload.value)}
            </text>
          )}
        />
        {/* no celular, sem a escala: as colunas ganham a largura e os rótulos dão os valores */}
        <YAxis hide={!wide} tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, max)} />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)' }}
          content={
            <ChartTooltipContent
              // largura fixa: sem ela, a caixa soma as linhas de baixo à de cima e fica larga demais
              className={result ? 'w-68' : 'w-56'}
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
              formatter={(_, name, item) => (
                <>
                  <span className="size-2.5 shrink-0 " style={{ background: colorOf(item.payload.value) }} />
                  <span className="flex flex-1 justify-between gap-3">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="tabular font-medium text-foreground">{result ? signed(item.payload.value) : money(item.payload.value)}</span>
                  </span>
                  <span className="mt-1 w-full space-y-0.5 border-t pt-1">
                    {/* empilhado: quanto é normal e quanto é extraordinário */}
                    {stacked && [['Normais', item.payload.base], ['Extraordinárias', item.payload.extra ?? 0]].map(([l, v]) => (
                      <span key={l} className="flex justify-between gap-3">
                        <span className="text-muted-foreground">{l}</span>
                        <span className="tabular font-medium text-foreground">{result ? signed(v) : money(v)}</span>
                      </span>
                    ))}
                    {/* no resultado, as receitas e despesas de onde ele sai */}
                    {result && [[incomeLabel, item.payload.income], ['Despesas', item.payload.expenses]].map(([l, v]) => (
                      <span key={l} className="flex justify-between gap-3">
                        <span className="text-muted-foreground">{l}</span>
                        <span className="tabular font-medium text-foreground">{money(v)}</span>
                      </span>
                    ))}
                    {average != null && (
                      <span className="flex justify-between gap-3">
                        <span className="text-muted-foreground">Média 12 meses</span>
                        <span className="tabular font-medium text-foreground">{result ? signed(average) : money(average)}</span>
                      </span>
                    )}
                  </span>
                </>
              )}
            />
          }
        />
        <Bar dataKey="base" stackId="v" fill="var(--color-value)" radius={0} maxBarSize={36} isAnimationActive={false}>
          {result && data.map((s) => <Cell key={s.month} fill={resultColor(s.base)} />)}
          {!stacked && <LabelList dataKey="value" content={(p) => (
            <BarLabel {...p} labeled={labeled} format={format} fill={result ? resultColor(p.value) : 'var(--muted-foreground)'} />)} />}
        </Bar>
        {stacked && (
          <Bar dataKey="extra" stackId="v" fill="var(--extra-segment)"
            radius={0} maxBarSize={36} isAnimationActive={false} tooltipType="none" />
        )}
        {stacked && (
          <Line dataKey="value" stroke="none" dot={false} activeDot={false} isAnimationActive={false} tooltipType="none">
            <LabelList dataKey="value" content={({ x, y, value, index }) => labeled(index) && value != null && (
              <text {...LABEL} x={x} y={value < 0 ? y + 14 : y - 5} textAnchor="middle"
                fill={result ? resultColor(value) : 'var(--muted-foreground)'}>{format(value)}</text>
            )} />
          </Line>
        )}
        {average != null && (
          <ReferenceLine y={average} stroke="var(--muted-foreground)" strokeDasharray="4 4" ifOverflow="extendDomain"
            label={{ ...LABEL, value: `média ${format(average)}`, position: 'insideTopLeft', fill: 'var(--muted-foreground)' }} />
        )}
      </ComposedChart>
    </ChartContainer>
    </div>
  )
}
