import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'

// Para onde foi o dinheiro em cada mês: economizado (resultado da visão mensal),
// investido e extraordinário, em colunas agrupadas sobre o zero (podem ser negativos:
// mês no vermelho, resgate maior que aplicação, entrada extraordinária).
// Cores: slots 3, 7 e 4 da paleta validada (--saved/--invested/--extraordinary).
const WEALTH_SERIES = {
  result: { label: 'Economizado', color: 'var(--saved)' },
  invested: { label: 'Investido', color: 'var(--invested)' },
  extraordinary: { label: 'Extraordinário', color: 'var(--extraordinary)' },
}
const ORDER = Object.keys(WEALTH_SERIES)

export default function WealthChart({ series }) {
  const max = Math.max(0, ...series.flatMap((s) => ORDER.map((k) => Math.abs(s[k]))))
  return (
    <ChartContainer config={WEALTH_SERIES} className="aspect-auto h-72 w-full">
      <BarChart data={series} barGap={2} margin={{ top: 8, right: 0, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd"
          tickFormatter={monthShort} />
        <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, max)} />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', radius: 6 }}
          content={
            <ChartTooltipContent
              className="min-w-52"
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
              formatter={(value, name, item, index) => (
                <>
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{WEALTH_SERIES[name]?.label ?? name}</span>
                    <span className="tabular font-medium text-foreground">{money(value)}</span>
                  </span>
                  {index === ORDER.length - 1 && (
                    <span className="mt-1 flex w-full justify-between gap-4 border-t pt-1">
                      <span className="text-muted-foreground">Sobra em conta</span>
                      <span className="tabular font-medium text-foreground">{money(item.payload.free)}</span>
                    </span>
                  )}
                </>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} itemSorter={(item) => ORDER.indexOf(item.dataKey)} />
        {ORDER.map((k) => (
          // radius nas pontas: em valores negativos, o Recharts inverte a barra e o arredondamento vai junto
          <Bar key={k} dataKey={k} fill={`var(--color-${k})`} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
        ))}
      </BarChart>
    </ChartContainer>
  )
}
