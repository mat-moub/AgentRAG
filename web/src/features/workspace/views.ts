/** What the main area shows. The first three search the sources; the others are pages opened from them. */
export type SearchView = 'chat' | 'explore' | 'wiki'
export type View = SearchView | 'document' | 'sources' | 'admin'

export const isSearchView = (view: View): view is SearchView => view === 'chat' || view === 'explore' || view === 'wiki'
