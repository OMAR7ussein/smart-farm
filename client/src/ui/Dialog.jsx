import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../i18n/I18nProvider'
import { Button } from './Button'
import { errorText } from './errors'
import { Notice } from './Notice'

// Modal dialogs on the native <dialog> element (focus stays inside, Esc
// closes). Rendered only while open.

export function Dialog({ open, onClose, title, children, footer, width = 480 }) {
  const ref = useRef(null)
  const { t } = useI18n()

  useEffect(() => {
    const d = ref.current
    if (open && d && !d.open) d.showModal()
  }, [open])

  if (!open) return null
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className="m-auto w-[calc(100%-32px)] rounded-lg border border-line bg-surface p-0 text-ink shadow-[0_8px_24px_rgba(0,0,0,0.18)] backdrop:bg-black/40"
      style={{ maxWidth: width }}
    >
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
        <h2 className="text-md font-bold">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="rounded-sm p-1 text-muted hover:bg-surface-2 hover:text-ink">
          <X size={18} />
        </button>
      </div>
      <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
    </dialog>
  )
}

/**
 * "Are you sure?" for actions that change something real (irrigation,
 * deleting). `onConfirm` may be async; its error is shown in the dialog.
 */
export function ConfirmDialog({ open, onClose, title, body, confirmLabel, danger = false, onConfirm }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        setError(null)
        onClose()
      }}
      title={title}
      width={420}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={confirm} disabled={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {body && <div className="text-base text-ink-2">{body}</div>}
      {error && <Notice tone="bad" className="mt-3">{errorText(t, error)}</Notice>}
    </Dialog>
  )
}
