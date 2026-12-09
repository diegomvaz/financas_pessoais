import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'
import { useMediaQuery } from '../media'

// Resultado x despesas por mês (colunas agrupadas). O resultado é receitas − despesas,
// com as receitas que a série trouxer (a média de 12 meses ou as do mês) e pode ser
// negativo (a coluna desce do zero). Cores da paleta validada, que já trocam com o tema:
// o resultado pelo sinal, como o valor do card Resultado (--positive verde, --negative
// vermelho, distinto do laranja das despesas), e --expense nas despesas. O mês
// escolhido fica em destaque no eixo (`selected`). Com `expensesLabel` (uma categoria filtrada), só as despesas, com esse nome.
const baseConfig = {
  result: { label: 'Resultado', color: 'var(--positive)' },
  expenses: { label: 'Despesas', color: 'var(--expense)' },
}
const resultColor = (v) => (v < 0 ? 'var(--negative)' : 'var(--positive)')
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

// Rótulos nas duas colunas, em até 6 meses (4 no celular): com mais meses, um a cada
// tantos, contando do último (o mês escolhido), que sempre tem. Valor curto: o resultado
// com sinal ("+3,2 mil"), acima da coluna e, num resultado negativo, logo acima do zero
// (de onde a coluna desce), para não cair sobre os meses do eixo; as despesas acima da
// coluna, em cinza. Contorno na cor do card para ficar legível sobre a grade.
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

// `incomeLabel`: nome das receitas na dica (ex.: "Receitas (média 12 meses)")
// `expensesLabel`: só as despesas (a série traz só `month` e `expenses`), com esse nome
export default function MonthlyChart({ series, selected, incomeLabel = 'Receitas', expensesLabel }) {
  const only = !!expensesLabel
  const data = only ? series : series.map((s) => ({ ...s, result: s.income - s.expenses }))
  const max = Math.max(0, ...data.flatMap((s) => [only ? 0 : Math.abs(s.result), s.expenses]))
  const config = only ? { expenses: { ...baseConfig.expenses, label: expensesLabel } } : baseConfig
  const order = Object.keys(config)
  const wide = useMediaQuery('(min-width: 768px)')
  const last = data.length - 1
  const step = Math.ceil(data.length / (wide ? 6 : 4))
  const labeled = (index) => (last - index) % step === 0

  return (
    <ChartContainer config={config} className="aspect-auto h-full min-h-64 w-full">
      <BarChart
        data={data}
        barGap={6}
        margin={{ top: 20, right: 0, left: 0, bottom: 0 }}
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
              className="min-w-52"
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
              formatter={(value, name, item, index) => (
                <>
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: name === 'result' ? resultColor(value) : item.color }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{config[name]?.label ?? name}</span>
                    <span className="tabular font-medium text-foreground">
                      {name === 'result' ? signed(value) : money(value)}
                    </span>
                  </span>
                  {/* as receitas, de onde sai o resultado, embaixo das duas séries */}
                  {!only && index === order.length - 1 && (
                    <span className="mt-1 flex w-full justify-between gap-4 border-t pt-1">
                      <span className="text-muted-foreground">{incomeLabel}</span>
                      <span className="tabular font-medium text-foreground">{money(item.payload.income)}</span>
                    </span>
                  )}
                </>
              )}
            />
          }
        />
        {/* mantém a ordem das barras (o padrão ordena por nome: despesas antes) */}
        <ChartLegend content={<ChartLegendContent />} itemSorter={(item) => order.indexOf(item.dataKey)} />
        {/* radius nas pontas: num resultado negativo, o Recharts inverte a barra e o arredondamento vai junto */}
        {!only && (
          <Bar dataKey="result" fill="var(--color-result)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
            {data.map((s) => <Cell key={s.month} fill={resultColor(s.result)} />)}
            <LabelList dataKey="result" content={(p) => <BarLabel {...p} labeled={labeled} format={shortSigned} fill={resultColor(p.value)} />} />
          </Bar>
        )}
        <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
          <LabelList dataKey="expenses" content={(p) => (
            <BarLabel {...p} labeled={labeled} format={(v) => short.format(v)} fill="var(--muted-foreground)" />)} />
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}
