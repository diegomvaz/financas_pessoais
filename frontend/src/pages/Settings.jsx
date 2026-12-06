import { PluggyConnect } from 'react-pluggy-connect'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { dateTime } from '../format'

export default function Settings({ profile }) {
  const [items, setItems] = useState([])
  const [itemId, setItemId] = useState('')
  const [connectToken, setConnectToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const canEdit = !profile.readOnly

  const load = () => api.get('/api/items').then((d) => setItems(d.items)).catch((e) => setMsg({ ok: false, text: e.message }))
  useEffect(() => { load() }, [])

  async function run(fn, success) {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      if (success) setMsg({ ok: true, text: success })
    } catch (e) {
      setMsg({ ok: false, text: e.message })
    } finally {
      setBusy(false)
    }
  }

  const addItem = (id) => run(async () => {
    await api.post('/api/items', { itemId: id })
    setItemId('')
    await load()
  }, 'Conexão adicionada e sincronizada.')

  return (
    <>
      <h1>Conexões bancárias</h1>
      <section className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2>{profile.name}</h2>
          {canEdit && items.length > 0 && (
            <button disabled={busy} onClick={() => run(async () => { await api.post('/api/sync'); await load() }, 'Sincronizado.')}>
              Sincronizar agora
            </button>
          )}
        </div>

        {items.length ? (
          <table>
            <thead><tr><th>Banco</th><th>Status</th><th>Contas</th><th>Último sync</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{i.connector_name ?? '—'}<br /><code className="muted">{i.id}</code></td>
                  <td>{i.status ?? 'aguardando sync'}{i.sync_error && <div className="error small">{i.sync_error}</div>}</td>
                  <td>{i.accounts}</td>
                  <td className="small">{dateTime(i.synced_at)}</td>
                  {canEdit && (
                    <td>
                      <button className="link danger small" disabled={busy}
                        onClick={() => confirm('Remover esta conexão e seus dados deste app? (Nada é apagado na Pluggy.)') &&
                          run(async () => { await api.del(`/api/items/${i.id}`); await load() }, 'Conexão removida.')}>
                        remover
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Nenhuma conexão ainda.</p>
        )}

        {canEdit ? (
          <>
            <form className="row" onSubmit={(e) => { e.preventDefault(); addItem(itemId.trim()) }}>
              <label style={{ flex: 1, minWidth: 260 }}>Adicionar pelo Item ID
                <input required placeholder="00000000-0000-0000-0000-000000000000" value={itemId} onChange={(e) => setItemId(e.target.value)} />
              </label>
              <button className="primary" disabled={busy} style={{ alignSelf: 'end' }}>Adicionar</button>
            </form>
            <div className="row">
              <span className="muted small">ou</span>
              <button disabled={busy} onClick={() => run(async () => setConnectToken((await api.post('/api/connect-token')).accessToken))}>
                Conectar um banco pelo widget da Pluggy
              </button>
            </div>
            <p className="muted small">
              As conexões listadas em <code>PLUGGY_ITEM_IDS</code> entram sozinhas e voltam na próxima sincronização se removidas.
            </p>
          </>
        ) : (
          <p className="muted small">A demonstração é somente leitura.</p>
        )}
        {msg && <p className={`small ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</p>}

        {connectToken && (
          <PluggyConnect
            connectToken={connectToken}
            includeSandbox={true}
            onSuccess={({ item }) => { setConnectToken(''); addItem(item.id) }}
            onError={(err) => console.error('Falha na conexão', err)}
            onClose={() => setConnectToken('')}
          />
        )}
      </section>
    </>
  )
}
