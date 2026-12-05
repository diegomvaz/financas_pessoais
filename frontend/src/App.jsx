import { PluggyConnect } from 'react-pluggy-connect'
import { useState } from 'react'

export default function App() {
  const [connectToken, setConnectToken] = useState('')
  const [error, setError] = useState('')
  const [items, setItems] = useState([])

  async function openWidget() {
    setError('')
    try {
      const res = await fetch('/api/connect-token', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || res.statusText)
      setConnectToken(data.accessToken)
    } catch (e) {
      setError(`Erro ao gerar connect token: ${e.message}`)
    }
  }

  return (
    <main style={{ fontFamily: 'sans-serif', padding: 24, maxWidth: 640 }}>
      <h1>Finanças pessoais</h1>
      <button onClick={openWidget}>Conectar banco</button>

      {error && <p style={{ color: 'crimson' }}>{error}</p>}

      {items.length > 0 && (
        <>
          <h2>Conexões criadas</h2>
          <p>Copie os IDs para PLUGGY_ITEM_IDS no .env:</p>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                {item.connector?.name}: <code>{item.id}</code>
              </li>
            ))}
          </ul>
        </>
      )}

      {connectToken && (
        <PluggyConnect
          connectToken={connectToken}
          includeSandbox={true}
          onSuccess={({ item }) => {
            console.log('Conectado!', item)
            setItems((prev) => [...prev, item])
          }}
          onError={(err) => {
            console.error('Falha na conexão', err)
            setError(`Falha na conexão: ${err.message || JSON.stringify(err)}`)
          }}
          onClose={() => setConnectToken('')}
        />
      )}
    </main>
  )
}
