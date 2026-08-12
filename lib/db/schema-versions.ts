/**
 * Midor SQLite schema version registry.
 * Vault Markdown remains SSOT; this only versions the local index schema.
 */

export const SCHEMA_VERSION_017 = '0.1.7' as const
export const SCHEMA_VERSION_018 = '0.1.8' as const

export type SchemaVersion = typeof SCHEMA_VERSION_017 | typeof SCHEMA_VERSION_018

/** Target version this app expects after startup migration. */
export const TARGET_SCHEMA_VERSION: SchemaVersion = SCHEMA_VERSION_018

/** Meta table (not Prisma-managed) for schema versioning + recovery flags. */
export const META_TABLE = 'midor_schema_meta'

export const META_KEYS = {
  schemaVersion: 'schema_version',
  migratedAt: 'migrated_at',
  migrationFrom: 'migration_from',
  lastBackup: 'last_backup_path',
  appVersion: 'app_version',
} as const

/** Preserve counts for these user-facing tables across migration. */
export const PRESERVE_TABLES = [
  'Bookmark',
  'Category',
  'BookmarkCategory',
  'Setting',
  'Collection',
  'SharedCollection',
  'BookmarkCollection',
  'MediaItem',
  'LearningCard',
  'PrerequisiteEdge',
  'WikiLink',
  'LearningCurriculum',
  'LearningLesson',
  'LearningExercise',
  'LearningQuizItem',
  'CurriculumMessage',
  'Digest',
  'ImportJob',
] as const
