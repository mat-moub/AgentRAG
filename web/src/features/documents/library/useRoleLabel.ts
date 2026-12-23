import type { Folder } from '../../../api'
import { useI18n } from '../../../i18n'

/** Names the rights the user has on a folder. */
export function useRoleLabel() {
  const { t } = useI18n()
  return (role: Folder['role']) => role === 'read' ? t.common.readAccess : role === 'write' ? t.common.writeAccess : t.common.owner
}
