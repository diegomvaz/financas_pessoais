import { useMemo } from 'react'
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'
import { useMediaQuery } from '../media'
import { ExtraLegend } from './MonthlyChart'

// Gráfico da visão acumulada, em dois eixos (tudo em reais):
// - colunas, no eixo da esquerda: as despesas ou o resultado de cada mês (alternador).
//   Despesas em --expense; o resultado pelo sinal (--positive verde, --negative vermelho, abaixo do zero), como na visão Mensal;
// - linha, num eixo próprio sem escala à mostra (os rótulos dão os valores): o resultado
//   acumulado (receitas − despesas desde o início do período) até cada mês, na cor do
//   economizado (Patrimônio). Eixo próprio: o acumulado cresce mês a mês e achataria as
//   colunas num eixo só. Sem `accumulated` nos meses (uma categoria filtrada), sem a linha;
// - com `average` (uma categoria filtrada), a média mensal do período, tracejada.
const resultColor = (v) => (v < 0 ? 'var(--negative)' : 'var(--positive)')
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

// Rótulos em até 6 meses (4 no celular): o valor do mês acima da coluna (num resultado
// negativo, logo acima do zero, de onde a coluna desce) e o acumulado acima do ponto
// (abaixo, se negativo). Com mais meses, um a cada tantos, contando do último, que sempre
// tem. Valor curto ("12 mil"), com contorno na cor do card para ficar legível.
const short = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const shortSigned = (v) => `${v < 0 ? '−' : '+'}${short.format(Math.abs(v))}`
const LABEL = { fontSize: 11, fontWeight: 500, stroke: 'var(--card)', strokeWidth: 3, paintOrder: 'stroke' }

// Com as extraordinárias incluídas, as colunas empilham a parte normal e a extraordinária
// (--extra-segment), como na visão Mensal; o total vai no rótulo, numa linha invisível.
const round2 = (v) => Math.round(v * 100) / 100

/**
 * `series`: [{ month, value, extra?, accumulated? }], e no resultado também `income` e
 * `expenses` (vão na dica). `extra`: a parte extraordinária do valor, empilhada. `kind`: 'expenses' ou 'result'. `label`: o nome das colunas.
 * `average`: a média mensal, numa linha tracejada (opcional).
 */
export default function PeriodChart({ series, kind = 'expenses', label, average }) {
  const result = kind === 'result'
  const format = result ? shortSigned : (v) => short.format(v)
  const colorOf = (v) => (result ? resultColor(v) : 'var(--expense)')
  const line = series.some((s) => s.accumulated != null)
  const config = {
    base: { label, color: result ? 'var(--positive)' : 'var(--expense)' },
    accumulated: { label: 'Resultado acumulado', color: 'var(--foreground)' },
  }
  const max = Math.max(0, ...series.map((s) => Math.abs(s.value)), Math.abs(average ?? 0))
  const last = series.length - 1
  const wide = useMediaQuery('(min-width: 640px)')
  const phone = !useMediaQuery('(min-width: 768px)')
  const step = Math.ceil(series.length / (wide ? 6 : 4))
  const labeled = (index) => (last - index) % step === 0
  const stacked = series.some((s) => s.extra)
  const data = useMemo(() => series.map((s) => ({ ...s, base: stacked ? round2(s.value - (s.extra ?? 0)) : s.value })),
    [series, stacked])

  return (
    <div className="flex h-full flex-col gap-2">
    {stacked && <ExtraLegend normal={result ? 'var(--positive)' : 'var(--expense)'} />}
    <ChartContainer config={config} className="aspect-auto min-h-72 w-full flex-1">
      <ComposedChart data={data} margin={{ top: 20, right: 8, left: 0, bottom: 0 }} stackOffset="sign" accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd"
          tickFormatter={monthShort} />
        {/* no celular, sem a escala: as colunas ganham a largura e os rótulos dão os valores */}
        <YAxis yAxisId="value" hide={phone} tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, max)} />
        {/* escala do acumulado escondida: os rótulos da linha já dão os valores */}
        {line && <YAxis yAxisId="accumulated" orientation="right" hide />}
        <ChartTooltip
          cursor={{ fill: 'var(--muted)' }}
          content={
            <ChartTooltipContent
              className="min-w-56"
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
              formatter={(value, name, item, index) => (
                <>
                  {/* as colunas mostram o total do mês (com as extraordinárias, as duas partes embaixo) */}
                  <span className="size-2.5 shrink-0 "
                    style={{ background: name === 'base' ? colorOf(item.payload.value) : item.color }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{config[name]?.label ?? name}</span>
                    <span className="tabular font-medium text-foreground">
                      {name === 'base' ? (result ? signed(item.payload.value) : money(item.payload.value)) : signed(value)}
                    </span>
                  </span>
                  {name === 'base' && stacked && (
                    <span className="mt-1 w-full space-y-0.5 border-t pt-1">
                      {[['Normais', item.payload.base], ['Extraordinárias', item.payload.extra ?? 0]].map(([l, v]) => (
                        <span key={l} className="flex justify-between gap-4">
                          <span className="text-muted-foreground">{l}</span>
                          <span className="tabular font-medium text-foreground">{result ? signed(v) : money(v)}</span>
                        </span>
                      ))}
                    </span>
                  )}
                  {/* no resultado, depois da última série: as receitas e despesas do mês */}
                  {result && index === (line ? 1 : 0) && (
                    <span className="mt-1 w-full space-y-0.5 border-t pt-1">
                      {[['Receitas', item.payload.income], ['Despesas', item.payload.expenses]].map(([l, v]) => (
                        <span key={l} className="flex justify-between gap-4">
                          <span className="text-muted-foreground">{l}</span>
                          <span className="tabular font-medium text-foreground">{money(v)}</span>
                        </span>
                      ))}
                    </span>
                  )}
                  {average != null && index === 0 && (
                    <span className="mt-1 flex w-full justify-between gap-4 border-t pt-1">
                      <span className="text-muted-foreground">Média mensal</span>
                      <span className="tabular font-medium text-foreground">{money(average)}</span>
                    </span>
                  )}
                </>
              )}
            />
          }
        />
        {/* radius nas pontas: num resultado negativo, o Recharts inverte a coluna e o arredondamento vai junto */}
        <Bar yAxisId="value" dataKey="base" stackId="v" fill="var(--color-base)" radius={0} maxBarSize={28}
          isAnimationActive={false}>
          {result && data.map((s) => <Cell key={s.month} fill={resultColor(s.base)} />)}
          {!stacked && <LabelList dataKey="value" content={({ x, y, width, height, value, index }) => labeled(index) && value != null && (
            <text {...LABEL} x={x + width / 2} y={Math.min(y, y + height) - 5} textAnchor="middle"
              fill={result ? resultColor(value) : 'var(--muted-foreground)'}>
              {format(value)}
            </text>
          )} />}
        </Bar>
        {stacked && (
          <Bar yAxisId="value" dataKey="extra" stackId="v" fill="var(--extra-segment)"
            radius={0} maxBarSize={28} isAnimationActive={false} tooltipType="none" />
        )}
        {stacked && (
          <Line yAxisId="value" dataKey="value" stroke="none" dot={false} activeDot={false} isAnimationActive={false}
            tooltipType="none">
            <LabelList dataKey="value" content={({ x, y, value, index }) => labeled(index) && value != null && (
              <text {...LABEL} x={x} y={value < 0 ? y + 14 : y - 5} textAnchor="middle"
                fill={result ? resultColor(value) : 'var(--muted-foreground)'}>{format(value)}</text>
            )} />
          </Line>
        )}
        {average != null && (
          <ReferenceLine yAxisId="value" y={average} stroke="var(--muted-foreground)" strokeDasharray="4 4" ifOverflow="extendDomain"
            label={{ ...LABEL, value: `média ${format(average)}`, position: 'insideTopLeft', fill: 'var(--muted-foreground)' }} />
        )}
        {line && <Line yAxisId="accumulated" dataKey="accumulated" type="linear" stroke="var(--color-accumulated)" strokeWidth={2.5}
          dot={{ r: 3, fill: 'var(--color-accumulated)', stroke: 'var(--card)', strokeWidth: 1.5 }}
          activeDot={{ r: 5, stroke: 'var(--background)', strokeWidth: 2 }} isAnimationActive={false}>
          <LabelList dataKey="accumulated" content={({ x, y, value, index }) => labeled(index) && value != null && (
            <text {...LABEL} x={x} y={value >= 0 ? y - 9 : y + 16} textAnchor={index === last ? 'end' : 'middle'} fill="var(--color-accumulated)">
              {shortSigned(value)}
            </text>
          )} />
        </Line>}
      </ComposedChart>
    </ChartContainer>
    </div>
  )
}
