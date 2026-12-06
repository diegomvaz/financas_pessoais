import { useState } from 'react'
import { axisMoney, money, monthShort } from '../format'

// Colunas agrupadas: receitas (série 1) x despesas (série 2) por mês.
// Specs: colunas <= 24px, ponta arredondada 4px, gap de 2px, grid hairline, tooltip.
// Largura do viewBox próxima da largura real do cartão, para o texto não encolher
const W = 480
const H = 230
const PAD = { top: 12, right: 4, bottom: 28, left: 58 }
const BAR = 20
const GAP = 2

function niceMax(v) {
  if (v <= 0) return 1000
  const pow = 10 ** Math.floor(Math.log10(v))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow * 4 >= v) * pow
  return step * 4
}

function columnPath(x, y, w, h) {
  // topo arredondado (4px), base reta
  const r = Math.min(4, h, w / 2)
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
}

export default function MonthlyChart({ series, selected, onSelect }) {
  const [hover, setHover] = useState(null)
  const max = niceMax(Math.max(...series.flatMap((s) => [s.income, s.expenses])))
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const band = plotW / series.length
  const y = (v) => PAD.top + plotH - (v / max) * plotH
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i)

  return (
    <div className="chart">
      <div className="legend">
        <span><i className="swatch" style={{ background: 'var(--series-1)' }} /> Receitas</span>
        <span><i className="swatch" style={{ background: 'var(--series-2)' }} /> Despesas</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Receitas e despesas por mês">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth="1" />
            <text x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{axisMoney(t, max)}</text>
          </g>
        ))}
        {series.map((s, i) => {
          const cx = PAD.left + band * i + band / 2
          const isSel = s.month === selected
          return (
            <g key={s.month}>
              {[['income', 'var(--series-1)', cx - BAR - GAP / 2], ['expenses', 'var(--series-2)', cx + GAP / 2]].map(
                ([key, color, x]) => {
                  const h = Math.max(0, y(0) - y(s[key]))
                  return h > 0 ? <path key={key} d={columnPath(x, y(s[key]), BAR, h)} fill={color} /> : null
                },
              )}
              <text x={cx} y={H - 8} textAnchor="middle" style={isSel ? { fill: 'var(--text-primary)', fontWeight: 600 } : undefined}>
                {monthShort(s.month)}
              </text>
              {/* área de hover/clique maior que as colunas */}
              <rect
                x={PAD.left + band * i} y={PAD.top} width={band} height={plotH + PAD.bottom}
                fill="transparent" style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                onClick={() => onSelect?.(s.month)}
              />
            </g>
          )
        })}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--border)" strokeWidth="1" />
      </svg>
      {hover !== null && (
        <div
          className="tooltip"
          style={{
            left: `${((PAD.left + band * hover + band / 2) / W) * 100}%`,
            top: `${(y(Math.max(series[hover].income, series[hover].expenses)) / H) * 100}%`,
          }}
        >
          <strong>{monthShort(series[hover].month)}</strong>
          <div className="row"><i className="swatch" style={{ background: 'var(--series-1)' }} /> Receitas {money(series[hover].income)}</div>
          <div className="row"><i className="swatch" style={{ background: 'var(--series-2)' }} /> Despesas {money(series[hover].expenses)}</div>
        </div>
      )}
    </div>
  )
}
