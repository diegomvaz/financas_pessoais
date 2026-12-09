import { useCallback, useState } from 'react'

/**
 * Ordenação de uma lista sem a página pular ao trocar a ordem.
 *
 * - Ancoragem de rolagem: ao reordenar, o React move as linhas no DOM, e o navegador
 *   (Chrome, Firefox) rola a página atrás da linha visível que usava de âncora. O
 *   contêiner dos resultados recebe `overflow-anchor: none` (`anchorClass`).
 * - Encolher: a lista é o fim da página, e uma ordem que a deixa mais curta (no
 *   celular, a lista corrida não tem os títulos dos dias) faria o navegador subir a
 *   página. Ao trocar a ordem, os resultados mantêm a altura que tinham (`minHeight`),
 *   até a lista mudar (novos dados, busca ou filtros: `rows` é outra).
 *
 * `rows`: a lista já filtrada (a que é ordenada). `ref`: o contêiner dos resultados,
 * que deve ter `anchorClass` e o `minHeight` devolvido.
 */
export function useSortWithoutJump(initial, rows, ref) {
  const [sort, setSortState] = useState(initial)
  // A altura guardada vale só para a lista em que a ordem mudou
  const [held, setHeld] = useState({ rows: null, height: 0 })
  const setSort = useCallback((next) => {
    const height = ref.current?.offsetHeight ?? 0
    setHeld((h) => ({ rows, height: h.rows === rows ? Math.max(h.height, height) : height }))
    setSortState(next)
  }, [rows, ref])
  return { sort, setSort, minHeight: held.rows === rows ? held.height : 0 }
}

export const anchorClass = '[overflow-anchor:none]'
