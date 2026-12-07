import { useEffect, useRef } from 'react'

const KEY = 'financasModal'

/**
 * Botão voltar (celular e navegador) fecha o modal em vez de sair do app. Ao abrir, o
 * modal empilha uma entrada no histórico; voltar a tira e dispara `onClose`. Fechar pelo
 * X, pelo Esc ou clicando fora usa a função devolvida, que tira a entrada com
 * `history.back()`: o fechamento acontece sempre no `popstate`, por um caminho só.
 */
export function useBackToClose(onClose) {
  const latest = useRef(onClose)
  useEffect(() => { latest.current = onClose })
  // Um id por modal: o StrictMode monta duas vezes (sem empilhar de novo), e uma
  // entrada que sobrou de antes (ex.: depois de recarregar a página) não é confundida
  const id = useRef(null)
  if (id.current === null) id.current = `${Date.now()}-${Math.random()}`

  useEffect(() => {
    if (history.state?.[KEY] !== id.current) history.pushState({ ...history.state, [KEY]: id.current }, '')
    const onPop = () => { if (history.state?.[KEY] !== id.current) latest.current() }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  return () => (history.state?.[KEY] === id.current ? history.back() : latest.current())
}
