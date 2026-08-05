import Link from 'next/link'
import { Bookmark } from 'lucide-react'
import type { Category } from '@/lib/types'

interface CategoryCardProps {
  category: Category
}

export default function CategoryCard({ category }: CategoryCardProps) {
  return (
    <Link
      href={`/categories/${category.slug}`}
      className="block glass-card apple-lift p-5"
      style={{ borderLeftColor: category.color, borderLeftWidth: '3px' }}
    >
      <div className="relative z-10">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bookmark
              size={13}
              className="shrink-0"
              style={{ color: category.color, fill: category.color }}
            />
            <span className="font-semibold text-[var(--apple-label)] text-[13px] tracking-[-0.015em] truncate">
              {category.name}
            </span>
          </div>
          <span className="shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full glass-thin text-[var(--apple-label-secondary)] tabular-nums">
            {category.bookmarkCount}
          </span>
        </div>

        {category.description && (
          <p className="mt-2 text-[12px] text-[var(--apple-label-secondary)] leading-relaxed line-clamp-2">
            {category.description}
          </p>
        )}

        {!category.description && (
          <p className="mt-2 text-[12px] text-[var(--apple-label-tertiary)] italic">Sin descripción</p>
        )}

        <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[var(--apple-label-tertiary)]">
          <span>
            {category.bookmarkCount} nodo{category.bookmarkCount !== 1 ? 's' : ''}
          </span>
          {category.isAiGenerated && (
            <>
              <span>·</span>
              <span className="text-[var(--apple-blue)]">IA</span>
            </>
          )}
        </div>
      </div>
    </Link>
  )
}
