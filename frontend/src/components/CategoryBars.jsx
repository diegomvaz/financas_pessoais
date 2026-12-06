import { categoryPt, money } from '../format'

// Barras horizontais de uma série (despesas por categoria), valor na ponta.
export default function CategoryBars({ categories }) {
  if (!categories.length) return <p className="muted">Nenhuma despesa neste mês.</p>
  const max = Math.max(...categories.map((c) => c.total))
  return (
    <div className="bars">
      {categories.map((c) => (
        <div className="bar-row" key={c.category} title={`${c.count} transações`}>
          <span>{categoryPt(c.category)}</span>
          <span className="bar-track">
            <span className="bar" style={{ width: `calc((100% - 6.5rem) * ${c.total / max})` }} />
            <span className="bar-value">{money(c.total)}</span>
          </span>
        </div>
      ))}
    </div>
  )
}
