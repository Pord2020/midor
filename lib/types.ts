export interface MediaItem {
  id: string
  type: string
  url: string
  thumbnailUrl: string | null
  imageTags?: string | null
}

export interface BookmarkCategory {
  id: string
  name: string
  slug: string
  color: string
  confidence: number | null
}

export interface BookmarkWithMedia {
  id: string
  sourceId: string
  sourceType: string
  title?: string | null
  content?: string | null
  text: string
  authorHandle?: string | null
  authorName?: string | null
  tweetCreatedAt: string | null
  importedAt?: string
  mediaItems: MediaItem[]
  categories: BookmarkCategory[]
  /** Vault-origin fields (Second Brain) */
  source?: string
  area?: string | null
  vaultPath?: string | null
  status?: string | null
}

export const VAULT_NOTE_TYPES = ['concepto', 'entidad', 'fuente', 'moc', 'insight'] as const

export function isVaultNote(b: { source?: string | null; sourceType?: string | null; vaultPath?: string | null }): boolean {
  if (b.source === 'vault' || b.vaultPath) return true
  return VAULT_NOTE_TYPES.includes(b.sourceType as (typeof VAULT_NOTE_TYPES)[number])
}

export interface Category {
  id: string
  name: string
  slug: string
  color: string
  description: string | null
  isAiGenerated: boolean
  createdAt: string
  bookmarkCount: number
}

export interface Collection {
  id: string
  name: string
  description: string | null
  color: string
  emoji: string
  createdAt: string
  bookmarkCount: number
}

export interface StatsResponse {
  totalBookmarks: number
  totalCategories: number
  totalMedia: number
  recentBookmarks: BookmarkWithMedia[]
  topCategories: { name: string; slug: string; color: string; count: number }[]
}

export interface BookmarksResponse {
  bookmarks: BookmarkWithMedia[]
  total: number
  page: number
  limit: number
}
