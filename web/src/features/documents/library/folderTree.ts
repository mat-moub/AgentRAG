import type { Folder } from '../../../api'

/** The folder and the folders that hold it, from the inside out; empty when it is not in the list. */
export function folderAndAncestors(folders: Folder[], id: number | null | undefined): Folder[] {
  const chain: Folder[] = []
  let current = folders.find(folder => folder.id === id)
  while (current && !chain.includes(current)) {
    chain.push(current)
    const parentId: number | null = current.parentId
    current = folders.find(folder => folder.id === parentId)
  }
  return chain
}

/** IDs of the folder and of every folder below it; empty without a folder. */
export function subtreeIds(folders: Folder[], rootId: number | undefined): Set<number> {
  const ids = new Set<number>()
  const pending = rootId === undefined ? [] : [rootId]
  while (pending.length) {
    const id = pending.pop()!
    if (ids.has(id)) continue
    ids.add(id)
    for (const folder of folders) if (folder.parentId === id) pending.push(folder.id)
  }
  return ids
}
