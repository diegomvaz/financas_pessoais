import { useMemo } from 'react'
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { axisMoney, money, monthShort, monthTitle } from '../format'

// Evolução mês a mês, em dois eixos (tudo em reais):
// - barras, no eixo da esquerda: o economizado (resultado da visão mensal; negativo =
//   gastou mais do que entrou) e o extraordinário pelo fluxo (+ entrou, − saiu);
// - linha, no eixo da direita: o patrimônio no fim de cada mês; ponto cheio = foto real
//   (gravada a cada sync), ponto vazado = estimado. Eixo próprio, sem começar do zero:
//   o patrimônio é muito maior que as barras, que num eixo só ficariam achatadas.
// Cores: --saved e --extraordinary da paleta validada; a linha em tom neutro, distinta
// das barras pela forma.
const WEALTH_SERIES = {
  result: { label: 'Economizado / gasto', color: 'var(--saved)' },
  extraFlow: { label: 'Extraordinário', color: 'var(--extraordinary)' },
  net_worth: { label: 'Patrimônio', color: 'var(--foreground)' },
}
const ORDER = Object.keys(WEALTH_SERIES)
const signed = (v) => `${v >= 0 ? '+' : '−'} ${money(Math.abs(v))}`

// Rótulos seletivos, para não poluir: só as barras grandes (≥ 15% da maior), uma por
// mês (a maior, para os rótulos não se encostarem), e o último ponto do patrimônio. Valor curto ("242 mil"), na cor do texto secundário.
const short = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 0 })
const shortSigned = (v) => `${v < 0 ? '−' : '+'}${short.format(Math.abs(v))}`
// contorno na cor do card: o rótulo continua legível quando a linha passa por ele
const LABEL = { fontSize: 11, fill: 'var(--muted-foreground)', textAnchor: 'middle', stroke: 'var(--card)', strokeWidth: 3, paintOrder: 'stroke' }

// `show`: os valores que levam rótulo nesta série (o índice que o Recharts passa ao
// rótulo nem sempre é o do mês, então a escolha vai pelo valor)
// Ponto da linha do patrimônio: cheio quando é foto real, vazado quando é estimado
function NetWorthDot({ cx, cy, payload, index }) {
  if (cx == null || cy == null || payload?.net_worth == null) return <g key={`nw-${index}`} />
  const estimated = payload.net_worth_estimated
  return (
    <circle key={`nw-${index}`} cx={cx} cy={cy} r={3.5} strokeWidth={estimated ? 1.5 : 2}
      fill={estimated ? 'var(--card)' : 'var(--color-net_worth)'}
      stroke={estimated ? 'var(--color-net_worth)' : 'var(--card)'} />
  )
}

function BarLabel({ x, y, width, height, value, show }) {
  if (value == null || !show.has(value)) return null
  const top = Math.min(y, y + height)
  const bottom = Math.max(y, y + height)
  // acima da barra positiva, abaixo da negativa
  return <text {...LABEL} x={x + width / 2} y={value >= 0 ? top - 5 : bottom + 13}>{shortSigned(value)}</text>
}

export default function WealthChart({ series }) {
  const data = useMemo(() => series.map((s) => ({ ...s, extraFlow: -s.extraordinary })), [series])
  const barMax = Math.max(0, ...data.flatMap((s) => [Math.abs(s.result), Math.abs(s.extraFlow)]))
  const nwMax = Math.max(0, ...data.map((s) => Math.abs(s.net_worth ?? 0)))
  // por mês, a barra que leva rótulo (ou nenhuma)
  const show = { result: new Set(), extraFlow: new Set() }
  for (const s of data) {
    const k = Math.abs(s.result) >= Math.abs(s.extraFlow) ? 'result' : 'extraFlow'
    if (Math.abs(s[k]) >= barMax * 0.15) show[k].add(s[k])
  }
  const last = data.length - 1
  return (
    <ChartContainer config={WEALTH_SERIES} className="aspect-auto h-72 w-full">
      <ComposedChart data={data} barGap={2} margin={{ top: 20, right: 8, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd"
          tickFormatter={monthShort} />
        <YAxis yAxisId="bars" tickLine={false} axisLine={false} width={72} tickFormatter={(v) => axisMoney(v, barMax)} />
        <YAxis yAxisId="net_worth" orientation="right" domain={['auto', 'auto']} tickLine={false} axisLine={false}
          width={72} tickFormatter={(v) => axisMoney(v, nwMax)} />
        <ReferenceLine yAxisId="bars" y={0} stroke="var(--border)" />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', radius: 6 }}
          content={
            <ChartTooltipContent
              className="min-w-56"
              labelFormatter={(_, payload) => monthTitle(payload[0].payload.month)}
              formatter={(value, name, item, index) => (
                <>
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} />
                  <span className="flex flex-1 justify-between gap-4">
                    <span className="text-muted-foreground">
                      {WEALTH_SERIES[name]?.label ?? name}
                      {name === 'net_worth' && item.payload.net_worth_estimated && ' (estimado)'}
                    </span>
                    <span className="tabular font-medium text-foreground">
                      {name === 'net_worth' ? money(value) : signed(value)}
                    </span>
                  </span>
                  {index === ORDER.length - 1 && (
                    <span className="mt-1 w-full space-y-0.5 border-t pt-1">
                      <span className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Investido</span>
                        <span className="tabular font-medium text-foreground">{signed(item.payload.invested)}</span>
                      </span>
                      <span className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Sobra em conta</span>
                        <span className="tabular font-medium text-foreground">{signed(item.payload.free)}</span>
                      </span>
                    </span>
                  )}
                </>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} itemSorter={(item) => ORDER.indexOf(item.dataKey)} />
        {/* radius nas pontas: em valores negativos, o Recharts inverte a barra e o arredondamento vai junto */}
        <Bar yAxisId="bars" dataKey="result" fill="var(--color-result)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false}>
          <LabelList dataKey="result" content={(p) => <BarLabel {...p} show={show.result} />} />
        </Bar>
        <Bar yAxisId="bars" dataKey="extraFlow" fill="var(--color-extraFlow)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false}>
          <LabelList dataKey="extraFlow" content={(p) => <BarLabel {...p} show={show.extraFlow} />} />
        </Bar>
        <Line yAxisId="net_worth" dataKey="net_worth" type="linear" stroke="var(--color-net_worth)" strokeWidth={2}
          dot={(p) => <NetWorthDot key={`nw-${p.index}`} {...p} />}
          activeDot={{ r: 5, stroke: 'var(--background)', strokeWidth: 2 }} isAnimationActive={false}>
          <LabelList dataKey="net_worth" content={({ x, y, value, index }) => index === last && value != null && (
            <text {...LABEL} x={x} y={y - 10} textAnchor="end" fill="var(--foreground)" fontWeight={500}>
              {short.format(value)}
            </text>
          )} />
        </Line>
      </ComposedChart>
    </ChartContainer>
  )
}
