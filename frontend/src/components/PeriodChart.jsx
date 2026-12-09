import { useMemo } from 'react'
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'
import { useMediaQuery } from '../media'

// Gráfico da visão acumulada, em dois eixos (tudo em reais), igual nos dois modos:
// - barras, no eixo da esquerda: as despesas de cada mês, na cor de despesas da visão Mensal;
// - linha, num eixo próprio sem escala à mostra (os rótulos dão os valores): o resultado
//   acumulado (receitas − despesas desde o início do período) até cada mês, na cor do
//   economizado (Patrimônio). Eixo próprio: o acumulado cresce mês a mês e achataria as
//   barras num eixo só.
// Com `expensesLabel` (uma categoria filtrada), só as barras das despesas, com esse nome.
const CONFIG = {
  expenses: { label: 'Despesas do mês', color: 'var(--expense)' },
  result: { label: 'Resultado acumulado', color: 'var(--saved)' },
}
const ORDER = Object.keys(CONFIG)
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

// Rótulos em até 6 meses (4 no celular): as despesas acima da barra e o resultado acima
// do ponto (abaixo, se negativo). Com mais meses, um a cada tantos, contando do último,
// que sempre tem. Valor curto ("12 mil"), com contorno
// na cor do card para ficar legível sobre as barras e a linha.
const short = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const shortSigned = (v) => `${v < 0 ? '−' : '+'}${short.format(Math.abs(v))}`
const LABEL = { fontSize: 11, fontWeight: 500, stroke: 'var(--card)', strokeWidth: 3, paintOrder: 'stroke' }

export default function PeriodChart({ series, expensesLabel }) {
  const only = !!expensesLabel
  const config = only ? { expenses: { ...CONFIG.expenses, label: expensesLabel } } : CONFIG
  const data = useMemo(() => {
    if (only) return series  // só month e expenses
    let result = 0
    return series.map((s) => {
      result += s.income - s.expenses
      return { month: s.month, expenses: s.expenses, result }
    })
  }, [series, only])
  const barMax = Math.max(0, ...data.map((s) => s.expenses))
  const last = data.length - 1
  const wide = useMediaQuery('(min-width: 640px)')
  const step = Math.ceil(data.length / (wide ? 6 : 4))
  const labeled = (index) => (last - index) % step === 0

  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <ComposedChart data={data} margin={{ top: 20, right: 8, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd"
          tickFormatter={monthShort} />
        <YAxis yAxisId="expenses" tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, barMax)} />
        {/* escala do resultado escondida: os rótulos da linha já dão os valores */}
        {!only && <YAxis yAxisId="result" orientation="right" hide />}
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', radius: 6 }}
          content={
            <ChartTooltipContent
              className="min-w-56"
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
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
        <Bar yAxisId="expenses" dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} maxBarSize={28}
          isAnimationActive={false}>
          <LabelList dataKey="expenses" content={({ x, y, width, value, index }) => labeled(index) && value > 0 && (
            <text {...LABEL} x={x + width / 2} y={y - 5} textAnchor="middle" fill="var(--muted-foreground)">
              {short.format(value)}
            </text>
          )} />
        </Bar>
        {!only && <Line yAxisId="result" dataKey="result" type="linear" stroke="var(--color-result)" strokeWidth={2.5}
          dot={{ r: 3, fill: 'var(--color-result)', stroke: 'var(--card)', strokeWidth: 1.5 }}
          activeDot={{ r: 5, stroke: 'var(--background)', strokeWidth: 2 }} isAnimationActive={false}>
          <LabelList dataKey="result" content={({ x, y, value, index }) => labeled(index) && value != null && (
            <text {...LABEL} x={x} y={value >= 0 ? y - 9 : y + 16} textAnchor={index === last ? 'end' : 'middle'} fill="var(--color-result)">
              {shortSigned(value)}
            </text>
          )} />
        </Line>}
      </ComposedChart>
    </ChartContainer>
  )
}
