import { useMemo } from 'react'
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'

// Gráfico da visão acumulada, nas cores de receitas e despesas da visão Mensal e, no
// resultado, a do economizado (Patrimônio):
// - "total": linhas do acumulado mês a mês (quanto já entrou e saiu desde o início do
//   período) e o resultado acumulado até cada mês;
// - "avg": colunas de cada mês, o resultado de cada mês (sem acumular) em linha com
//   pontos e a média mensal de receitas e despesas em linhas tracejadas.
const CONFIG = {
  income: { label: 'Receitas', color: 'var(--income)' },
  expenses: { label: 'Despesas', color: 'var(--expense)' },
  result: { label: 'Resultado', color: 'var(--saved)' },
}
const TOTAL_CONFIG = {
  income: { ...CONFIG.income, label: 'Receitas acumuladas' },
  expenses: { ...CONFIG.expenses, label: 'Despesas acumuladas' },
  result: { ...CONFIG.result, label: 'Resultado acumulado' },
}
const ORDER = Object.keys(CONFIG)
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

// Rótulos poucos, para não poluir: no acumulado, só o valor final de cada linha; na
// média mensal, o resultado do melhor e do pior mês e o valor das médias tracejadas.
// Valor curto ("12 mil"), com contorno na cor do card para ficar legível sobre as linhas.
const short = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const shortSigned = (v) => `${v < 0 ? '−' : '+'}${short.format(Math.abs(v))}`
const LABEL = { fontSize: 11, fontWeight: 500, stroke: 'var(--card)', strokeWidth: 3, paintOrder: 'stroke' }

// Rótulo do último ponto de uma linha, acima (dy < 0) ou abaixo dele
function EndLabel({ x, y, value, index, last, color, dy, format }) {
  if (index !== last || value == null) return null
  return <text {...LABEL} x={x} y={y + dy} textAnchor="end" fill={color}>{format(value)}</text>
}

export default function PeriodChart({ series, mode, average }) {
  const total = mode === 'total'
  const data = useMemo(() => {
    if (!total) return series.map((s) => ({ ...s, result: s.income - s.expenses }))
    let income = 0
    let expenses = 0
    return series.map((s) => {
      income += s.income
      expenses += s.expenses
      return { month: s.month, income, expenses, result: income - expenses }
    })
  }, [series, total])
  const max = Math.max(0, ...data.flatMap((s) => ORDER.map((k) => Math.abs(s[k]))))
  const negative = data.some((s) => s.result < 0)
  const last = data.length - 1
  // média mensal: o melhor e o pior mês levam o valor do resultado
  const results = data.map((s) => s.result)
  const highlight = new Set(total || data.length < 2 ? [] : [Math.max(...results), Math.min(...results)])
  const config = total ? TOTAL_CONFIG : CONFIG

  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <ComposedChart data={data} barGap={2} margin={{ top: 20, right: 8, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd"
          tickFormatter={monthShort} />
        <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, max)} />
        {negative && <ReferenceLine y={0} stroke="var(--border)" />}
        <ChartTooltip
          cursor={total ? { stroke: 'var(--border)' } : { fill: 'var(--muted)', radius: 6 }}
          content={
            <ChartTooltipContent
              className="min-w-56"
              labelFormatter={(_, payload) => (total ? `Até ${monthTitle(payload[0].payload.month).toLowerCase()}`
                : monthTitle(payload[0].payload.month))}
              formatter={(value, name, item) => (
                <>
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{config[name]?.label ?? name}</span>
                    <span className="tabular font-medium text-foreground">
                      {name === 'result' ? signed(value) : money(value)}
                    </span>
                  </span>
                </>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} itemSorter={(item) => ORDER.indexOf(item.dataKey)} />
        {total ? (
          <>
            <Line dataKey="income" type="linear" stroke="var(--color-income)" strokeWidth={2} dot={false}
              activeDot={{ r: 4 }} isAnimationActive={false}>
              <LabelList dataKey="income" content={(p) => (
                <EndLabel {...p} last={last} color="var(--color-income)" dy={-8} format={(v) => short.format(v)} />)} />
            </Line>
            <Line dataKey="expenses" type="linear" stroke="var(--color-expenses)" strokeWidth={2} dot={false}
              activeDot={{ r: 4 }} isAnimationActive={false}>
              <LabelList dataKey="expenses" content={(p) => (
                <EndLabel {...p} last={last} color="var(--color-expenses)" dy={16} format={(v) => short.format(v)} />)} />
            </Line>
          </>
        ) : (
          <>
            <Bar dataKey="income" fill="var(--color-income)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <ReferenceLine y={average.income} stroke="var(--color-income)" strokeDasharray="4 4" ifOverflow="extendDomain"
              label={{ ...LABEL, value: `média ${short.format(average.income)}`, position: 'insideTopRight', fill: 'var(--color-income)' }} />
            <ReferenceLine y={average.expenses} stroke="var(--color-expenses)" strokeDasharray="4 4" ifOverflow="extendDomain"
              label={{ ...LABEL, value: `média ${short.format(average.expenses)}`, position: 'insideBottomRight', fill: 'var(--color-expenses)' }} />
          </>
        )}
        {/* resultado por cima: acumulado em linha cheia; mês a mês com um ponto em cada mês */}
        <Line dataKey="result" type="linear" stroke="var(--color-result)" strokeWidth={2.5}
          dot={total ? false : { r: 3, fill: 'var(--color-result)', stroke: 'var(--card)', strokeWidth: 1.5 }}
          activeDot={{ r: 5, stroke: 'var(--background)', strokeWidth: 2 }} isAnimationActive={false}>
          <LabelList dataKey="result" content={(p) => (total
            ? <EndLabel {...p} last={last} color="var(--color-result)" dy={-8} format={shortSigned} />
            : p.value != null && highlight.has(p.value) && (
              <text {...LABEL} x={p.x} y={p.value >= 0 ? p.y - 9 : p.y + 16} textAnchor="middle" fill="var(--color-result)">
                {shortSigned(p.value)}
              </text>
            ))} />
        </Line>
      </ComposedChart>
    </ChartContainer>
  )
}
