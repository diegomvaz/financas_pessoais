import { useState } from 'react'
import { api } from '../api'

export default function Login({ config, onLogin }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(fn) {
    setBusy(true)
    setError('')
    try {
      onLogin(await fn())
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  function submit(e) {
    e.preventDefault()
    run(() => api.post(mode === 'login' ? '/api/auth/login' : '/api/auth/signup', { email, password }))
  }

  return (
    <div className="auth">
      <div className="card">
        <h1>Finanças pessoais</h1>
        <p className="muted small">Suas contas de todos os bancos num lugar só, via Open Finance (Pluggy).</p>

        {config.signupEnabled && (
          <div className="tabs">
            <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Entrar</button>
            <button className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>Criar conta</button>
          </div>
        )}

        <form className="stack" onSubmit={submit}>
          <label>Email
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>Senha
            <input
              type="password" required minLength={mode === 'signup' ? 8 : undefined}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password} onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {mode === 'signup' && <span className="muted small">Mínimo de 8 caracteres.</span>}
          {error && <p className="error small">{error}</p>}
          <button className="primary" disabled={busy}>{mode === 'login' ? 'Entrar' : 'Criar conta'}</button>
        </form>

        {config.demoEnabled && (
          <>
            <p className="divider">ou</p>
            <button style={{ width: '100%' }} disabled={busy} onClick={() => run(() => api.post('/api/auth/demo'))}>
              Ver demonstração
            </button>
            <p className="muted small" style={{ textAlign: 'center' }}>Dados fictícios do ambiente de testes da Pluggy.</p>
          </>
        )}
      </div>
    </div>
  )
}
