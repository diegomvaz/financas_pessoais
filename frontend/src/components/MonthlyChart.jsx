import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'

// Receitas x despesas por mês (colunas agrupadas). Cores da paleta validada
// (--income/--expense), que já trocam com o tema. Clicar num mês abre o mês.
const baseConfig = {
  income: { label: 'Receitas', color: 'var(--income)' },
  expenses: { label: 'Despesas', color: 'var(--expense)' },
}

// `incomeLabel`: nome da série de receitas (ex.: "Receitas (média 12 meses)")
export default function MonthlyChart({ series, selected, onSelect, incomeLabel }) {
  const config = incomeLabel ? { ...baseConfig, income: { ...baseConfig.income, label: incomeLabel } } : baseConfig
  const max = Math.max(0, ...series.flatMap((s) => [s.income, s.expenses]))

  return (
    <ChartContainer config={config} className="aspect-auto h-full min-h-64 w-full">
      <BarChart
        data={series}
        barGap={2}
        margin={{ top: 8, right: 0, left: 0, bottom: 0 }}
        onClick={(state) => state?.activeLabel && onSelect?.(state.activeLabel)}
        className="cursor-pointer"
        accessibilityLayer
      >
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
        <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, max)} />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', radius: 6 }}
          content={
            <ChartTooltipContent
              className="min-w-44"
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
              formatter={(value, name, item) => (
                <>
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{config[name]?.label ?? name}</span>
                    <span className="tabular font-medium text-foreground">{money(value)}</span>
                  </span>
                </>
              )}
            />
          }
        />
        {/* mantém a ordem das barras (o padrão ordena por nome: despesas antes) */}
        <ChartLegend content={<ChartLegendContent />} itemSorter={(item) => (item.dataKey === 'income' ? 0 : 1)} />
        <Bar dataKey="income" fill="var(--color-income)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  )
}
