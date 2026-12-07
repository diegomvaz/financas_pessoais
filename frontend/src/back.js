import { useEffect, useRef } from 'react'

const KEY = 'financasModal'

/**
 * Botão voltar (celular e navegador) fecha o modal em vez de sair do app. Devolve a
 * função que o modal usa para se fechar (X, Esc, clique fora).
 *
 * - Onde há `CloseWatcher` (Chrome no Android): o voltar fecha o modal sem navegar no
 *   histórico, então o navegador não anima a tela deslizando para o lado.
 * - Nos outros: o modal empilha uma entrada no histórico, e voltar a tira e dispara
 *   `onClose`. Fechar pelo app tira a entrada com `history.back()`, e o fechamento
 *   acontece sempre no `popstate`, por um caminho só.
 */
export function useBackToClose(onClose) {
  const latest = useRef(onClose)
  useEffect(() => { latest.current = onClose })
  const watcher = useRef(null)
  // Um id por modal: o StrictMode monta duas vezes (sem empilhar de novo), e uma
  // entrada que sobrou de antes (ex.: depois de recarregar a página) não é confundida
  const id = useRef(null)
  if (id.current === null) id.current = `${Date.now()}-${Math.random()}`

  useEffect(() => {
    if ('CloseWatcher' in window) {
      const w = new window.CloseWatcher()
      w.onclose = () => latest.current()
      watcher.current = w
      return () => { w.destroy(); watcher.current = null }
    }
    if (history.state?.[KEY] !== id.current) history.pushState({ ...history.state, [KEY]: id.current }, '')
    const onPop = () => { if (history.state?.[KEY] !== id.current) latest.current() }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  return () => {
    if (watcher.current) {
      watcher.current.destroy()  // fechado pelo app: o voltar não tem mais o que fechar
      watcher.current = null
      latest.current()
    } else if (history.state?.[KEY] === id.current) history.back()
    else latest.current()
  }
}
