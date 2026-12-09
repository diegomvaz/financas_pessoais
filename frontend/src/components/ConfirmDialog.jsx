import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useBackToClose } from '../back'

/**
 * Confirmação de uma ação que não dá para desfazer (no lugar do `confirm()` do navegador).
 * Montado só enquanto aberto. `onConfirm` pode ser assíncrona: o modal fica esperando,
 * fecha quando ela termina e mostra o erro, se der errado. `children`: o que vai ser
 * afetado, abaixo da descrição.
 */
export default function ConfirmDialog({
  title, description, children, confirmLabel = 'Confirmar', busyLabel = 'Aguarde…', destructive = false,
  onConfirm, onClose,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Voltar do celular fecha o modal. Enquanto espera, Cancelar, X, Esc e clique fora não fecham
  const close = useBackToClose(onClose)

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      await onConfirm()
      close()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        {error && <p role="alert" className="text-sm text-negative">{error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>Cancelar</Button>
          <Button variant={destructive ? 'destructive' : 'default'} disabled={busy} onClick={confirm} autoFocus>
            {busy ? busyLabel : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
