import { lazy, Suspense, useEffect, useState } from 'react'
import { Landmark, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { api } from '../api'
import { dateTime, timeAgo } from '../format'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

// O widget da Pluggy é pesado: só é baixado quando você abre a conexão
const PluggyConnect = lazy(() => import('react-pluggy-connect').then((m) => ({ default: m.PluggyConnect })))

const STATUS = {
  UPDATED: { label: 'Atualizada', variant: 'secondary' },
  UPDATING: { label: 'Atualizando', variant: 'outline' },
  OUTDATED: { label: 'Desatualizada', variant: 'outline' },
  LOGIN_ERROR: { label: 'Erro de acesso', variant: 'destructive' },
  WAITING_USER_INPUT: { label: 'Aguardando você', variant: 'destructive' },
}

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
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Conexões bancárias</h1>
        <p className="text-sm text-muted-foreground">{profile.name}</p>
      </div>

      {msg && (
        <p role="status" className={cn('rounded-lg border px-3 py-2 text-sm',
          msg.ok ? 'border-positive/30 bg-positive/5' : 'border-negative/30 bg-negative/5 text-negative')}>
          {msg.text}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Suas conexões</CardTitle>
          <CardDescription>Cada conexão é um banco ligado à sua conta na Pluggy.</CardDescription>
          {canEdit && items.length > 0 && (
            <CardAction>
              <Button variant="outline" size="sm" disabled={busy}
                onClick={() => run(async () => { await api.post('/api/sync'); await load() }, 'Sincronizado.')}
                title="Baixa o que a Pluggy já tem, sem consultar o banco">
                <RefreshCw /> Sincronizar
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {items.length ? (
            <ul className="divide-y">
              {items.map((i) => {
                const st = STATUS[i.status] ?? { label: i.status ?? 'aguardando sync', variant: 'outline' }
                return (
                  <li key={i.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted">
                      <Landmark className="size-5 text-muted-foreground" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{i.connector_name ?? '—'}</span>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {i.accounts} {i.accounts === 1 ? 'conta' : 'contas'} ·{' '}
                        <span title={dateTime(i.synced_at)}>sincronizada {timeAgo(i.synced_at)}</span>
                      </p>
                      <code className="block truncate text-xs text-muted-foreground">{i.id}</code>
                      {i.sync_error && <p className="text-xs text-negative">{i.sync_error}</p>}
                    </div>
                    {canEdit && (
                      <Button variant="ghost" size="icon-sm" disabled={busy} aria-label="Remover conexão" title="Remover conexão"
                        className="text-muted-foreground hover:text-negative"
                        onClick={() => confirm('Remover esta conexão e seus dados deste app? (Nada é apagado na Pluggy.)') &&
                          run(async () => { await api.del(`/api/items/${i.id}`); await load() }, 'Conexão removida.')}>
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma conexão ainda.</p>
          )}
        </CardContent>
        {!canEdit && (
          <CardFooter><p className="text-sm text-muted-foreground">A demonstração é somente leitura.</p></CardFooter>
        )}
      </Card>

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Adicionar conexão</CardTitle>
            <CardDescription>Conecte um banco pelo widget da Pluggy ou cole o ID de uma conexão que já existe.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button disabled={busy} onClick={() => run(async () => setConnectToken((await api.post('/api/connect-token')).accessToken))}>
              <Plus /> Conectar um banco
            </Button>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <Separator className="flex-1" /> ou pelo Item ID <Separator className="flex-1" />
            </div>
            <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); addItem(itemId.trim()) }}>
              <Input required placeholder="00000000-0000-0000-0000-000000000000" value={itemId}
                onChange={(e) => setItemId(e.target.value)} aria-label="Item ID" className="font-mono" />
              <Button type="submit" variant="outline" disabled={busy}>Adicionar</Button>
            </form>
            <p className="text-xs text-muted-foreground">
              As conexões listadas em <code>PLUGGY_ITEM_IDS</code> entram sozinhas e voltam na próxima sincronização se removidas.
            </p>
          </CardContent>
        </Card>
      )}

      {connectToken && (
        <Suspense fallback={null}>
          <PluggyConnect
            connectToken={connectToken}
            includeSandbox={true}
            onSuccess={({ item }) => { setConnectToken(''); addItem(item.id) }}
            onError={(err) => console.error('Falha na conexão', err)}
            onClose={() => setConnectToken('')}
          />
        </Suspense>
      )}
    </>
  )
}
