import { useMemo } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'

// Gráfico da visão acumulada, nas cores de receitas e despesas do Painel:
// - "total": linhas do acumulado mês a mês (quanto já entrou e saiu desde o início do
//   período); a distância entre elas é o resultado acumulado;
// - "avg": colunas de cada mês, com a média mensal do período em linhas tracejadas.
const CONFIG = {
  income: { label: 'Receitas', color: 'var(--income)' },
  expenses: { label: 'Despesas', color: 'var(--expense)' },
}

export default function PeriodChart({ series, mode, average }) {
  const total = mode === 'total'
  const data = useMemo(() => {
    if (!total) return series
    let income = 0
    let expenses = 0
    return series.map((s) => {
      income += s.income
      expenses += s.expenses
      return { month: s.month, income, expenses }
    })
  }, [series, total])
  const max = Math.max(0, ...data.flatMap((s) => [s.income, s.expenses]))
  const config = total
    ? { income: { ...CONFIG.income, label: 'Receitas acumuladas' }, expenses: { ...CONFIG.expenses, label: 'Despesas acumuladas' } }
    : CONFIG

  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <ComposedChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd"
          tickFormatter={monthShort} />
        <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, max)} />
        <ChartTooltip
          cursor={total ? { stroke: 'var(--border)' } : { fill: 'var(--muted)', radius: 6 }}
          content={
            <ChartTooltipContent
              className="min-w-52"
              labelFormatter={(_, payload) => (total ? `Até ${monthTitle(payload[0].payload.month).toLowerCase()}`
                : monthTitle(payload[0].payload.month))}
              formatter={(value, name, item, index) => (
                <>
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{config[name]?.label ?? name}</span>
                    <span className="tabular font-medium text-foreground">{money(value)}</span>
                  </span>
                  {index === 1 && (
                    <span className="mt-1 flex w-full justify-between gap-4 border-t pt-1">
                      <span className="text-muted-foreground">{total ? 'Resultado acumulado' : 'Resultado'}</span>
                      <span className="tabular font-medium text-foreground">
                        {money(item.payload.income - item.payload.expenses)}
                      </span>
                    </span>
                  )}
                </>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} itemSorter={(item) => (item.dataKey === 'income' ? 0 : 1)} />
        {total ? (
          <>
            <Line dataKey="income" type="linear" stroke="var(--color-income)" strokeWidth={2} dot={false}
              activeDot={{ r: 4 }} isAnimationActive={false} />
            <Line dataKey="expenses" type="linear" stroke="var(--color-expenses)" strokeWidth={2} dot={false}
              activeDot={{ r: 4 }} isAnimationActive={false} />
          </>
        ) : (
          <>
            <Bar dataKey="income" fill="var(--color-income)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <ReferenceLine y={average.income} stroke="var(--color-income)" strokeDasharray="4 4" ifOverflow="extendDomain" />
            <ReferenceLine y={average.expenses} stroke="var(--color-expenses)" strokeDasharray="4 4" ifOverflow="extendDomain" />
          </>
        )}
      </ComposedChart>
    </ChartContainer>
  )
}
