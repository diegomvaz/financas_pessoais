import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, XAxis, YAxis } from 'recharts'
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

/**
 * `series`: [{ month, value }], e no resultado também `income` e `expenses` (vão na dica).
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

  return (
    <ChartContainer config={config} className="aspect-auto h-full min-h-64 w-full">
      <BarChart data={series} margin={{ top: 20, right: 0, left: 0, bottom: 0 }} accessibilityLayer>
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
          cursor={{ fill: 'var(--muted)', radius: 6 }}
          content={
            <ChartTooltipContent
              className="min-w-52"
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
              formatter={(value, name, item) => (
                <>
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: colorOf(value) }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="tabular font-medium text-foreground">{result ? signed(value) : money(value)}</span>
                  </span>
                  <span className="mt-1 w-full space-y-0.5 border-t pt-1">
                    {/* no resultado, as receitas e despesas de onde ele sai */}
                    {result && [[incomeLabel, item.payload.income], ['Despesas', item.payload.expenses]].map(([l, v]) => (
                      <span key={l} className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{l}</span>
                        <span className="tabular font-medium text-foreground">{money(v)}</span>
                      </span>
                    ))}
                    {average != null && (
                      <span className="flex justify-between gap-4">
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
        {/* radius nas pontas: num resultado negativo, o Recharts inverte a barra e o arredondamento vai junto */}
        <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
          {result && series.map((s) => <Cell key={s.month} fill={resultColor(s.value)} />)}
          <LabelList dataKey="value" content={(p) => (
            <BarLabel {...p} labeled={labeled} format={format} fill={result ? resultColor(p.value) : 'var(--muted-foreground)'} />)} />
        </Bar>
        {average != null && (
          <ReferenceLine y={average} stroke="var(--muted-foreground)" strokeDasharray="4 4" ifOverflow="extendDomain"
            label={{ ...LABEL, value: `média ${format(average)}`, position: 'insideTopLeft', fill: 'var(--muted-foreground)' }} />
        )}
      </BarChart>
    </ChartContainer>
  )
}
