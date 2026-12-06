import { useEffect, useState } from 'react'
import { api } from '../api'
import CategoryBars from '../components/CategoryBars'
import MonthlyChart from '../components/MonthlyChart'
import RefreshButton from '../components/RefreshButton'
import { categoryPt, dateShort, dateTime, money, monthLong, monthShort } from '../format'

const ACCOUNT_TYPE = { BANK: 'Conta', CREDIT: 'Cartão de crédito', INVESTMENT: 'Investimento', LOAN: 'Empréstimo' }

export default function Dashboard({ profile, goToSettings }) {
  const [month, setMonth] = useState(null)
  const [data, setData] = useState(null)
  const [txs, setTxs] = useState([])
  const [showTable, setShowTable] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const q = month ? `?month=${month}` : ''
    Promise.all([api.get(`/api/dashboard${q}`), api.get(`/api/transactions${q}`)])
      .then(([d, t]) => {
        setData(d)
        setTxs(t.transactions)
        if (!month) setMonth(d.month)
      })
      .catch((e) => setError(e.message))
  }, [month, reload])

  if (error) return <p className="error">{error}</p>
  if (!data) return <p className="muted">Carregando…</p>

  if (!data.accounts.length) {
    return (
      <div className="card stack">
        <h2>Nenhuma conta conectada ainda</h2>
        <p className="muted">
          {profile.readOnly
            ? 'A demonstração ainda não foi sincronizada. Tente de novo em alguns minutos.'
            : 'Adicione uma conexão bancária para ver seus dados aqui.'}
        </p>
        {!profile.readOnly && <div><button className="primary" onClick={goToSettings}>Ir para Conexões</button></div>}
      </div>
    )
  }

  const { summary, series, accounts } = data
  const bankBalance = accounts.filter((a) => a.type === 'BANK').reduce((s, a) => s + (a.balance ?? 0), 0)
  const result = summary.income - summary.expenses

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>Resumo de {monthLong(data.month)}</h1>
          <div className="muted small">Dados atualizados em {dateTime(data.syncedAt)}</div>
        </div>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          {!profile.readOnly && <RefreshButton onDone={() => setReload((n) => n + 1)} />}
          <label className="row" style={{ display: 'flex', width: 'auto' }}>
            Mês
            <select value={data.month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto' }}>
              {(data.months.includes(data.month) ? data.months : [data.month, ...data.months]).map((m) => (
                <option key={m} value={m}>{monthShort(m)}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <section className="tiles">
        <div className="card">
          <div className="tile-label">Saldo em contas</div>
          <div className="tile-value">{money(bankBalance)}</div>
          <div className="tile-note">soma das contas bancárias, hoje</div>
        </div>
        <div className="card">
          <div className="tile-label">Receitas do mês</div>
          <div className="tile-value">{money(summary.income)}</div>
        </div>
        <div className="card">
          <div className="tile-label">Despesas do mês</div>
          <div className="tile-value">{money(summary.expenses)}</div>
          <div className="tile-note">sem pagamento de fatura (já contado no cartão)</div>
        </div>
        <div className="card">
          <div className="tile-label">Resultado do mês</div>
          <div className="tile-value" style={{ color: result >= 0 ? 'var(--good)' : 'var(--critical)' }}>
            {result >= 0 ? '▲ ' : '▼ '}{money(result)}
          </div>
          <div className="tile-note">receitas − despesas</div>
        </div>
      </section>

      <section className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2>Receitas e despesas — últimos 6 meses</h2>
            <button className="link small" onClick={() => setShowTable((v) => !v)}>
              {showTable ? 'Ver gráfico' : 'Ver tabela'}
            </button>
          </div>
          {showTable ? (
            <table>
              <thead><tr><th>Mês</th><th className="num">Receitas</th><th className="num">Despesas</th><th className="num">Resultado</th></tr></thead>
              <tbody>
                {series.map((s) => (
                  <tr key={s.month}>
                    <td>{monthShort(s.month)}</td>
                    <td className="num">{money(s.income)}</td>
                    <td className="num">{money(s.expenses)}</td>
                    <td className="num">{money(s.income - s.expenses)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <MonthlyChart series={series} selected={data.month} onSelect={setMonth} />
          )}
        </div>
        <div className="card">
          <div className="card-header"><h2>Despesas por categoria</h2></div>
          <CategoryBars categories={summary.categories} />
        </div>
      </section>

      <section className="card">
        <div className="card-header"><h2>Contas</h2></div>
        <table>
          <thead><tr><th>Banco</th><th>Conta</th><th>Tipo</th><th className="num">Saldo</th></tr></thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td>{a.connector_name}</td>
                <td>{a.name}</td>
                <td>{ACCOUNT_TYPE[a.type] ?? a.type}</td>
                <td className="num">{money(a.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <div className="card-header">
          <h2>Transações de {monthLong(data.month)}</h2>
          <span className="muted small">{txs.length} transações</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Conta</th><th className="num">Valor</th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id} className={t.internal ? 'internal' : ''} title={t.internal ? 'Movimentação entre suas contas — não entra no total' : undefined}>
                  <td>{dateShort(t.date)}</td>
                  <td>{t.description}{t.status === 'PENDING' && <span className="muted small"> (pendente)</span>}</td>
                  <td>{categoryPt(t.category)}</td>
                  <td>{t.account_name}</td>
                  <td className="num">{t.amount >= 0 ? '+' : '−'} {money(Math.abs(t.amount))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
