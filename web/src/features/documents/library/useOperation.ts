import { useState } from 'react'
import * as api from '../../../api'
import type { LibraryState } from '../useLibrary'

/** Runs one server operation at a time and keeps its error for the dialog that started it. */
export function useOperation(state: LibraryState, onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function attempt(operation: () => Promise<unknown>) {
    if (busy) return
    setBusy(true); setError('')
    try { await operation() }
    catch (e) { setError(api.errorMessage(e)) }
    finally { setBusy(false) }
  }
  return {
    busy, error, setError, attempt,
    /** Changes the library, reads it again, then closes the dialog unless told what to do instead. */
    run: (operation: () => Promise<unknown>, afterwards: () => unknown = onClose) =>
      attempt(async () => { await operation(); await state.refresh(); await afterwards() }),
    close: () => { if (!busy) onClose() },
  }
}
