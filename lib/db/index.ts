export {
  migrateDatabase,
  ensureDatabaseMigrated,
  createEmptyDb018,
  createVerifiedBackup,
  restoreFromBackup,
  detectSchemaVersion,
  apply018Migrations,
  resolveDbPath,
  bootstrapFromFullSchema,
} from './migrator'
export type { MigrateReport, MigrateOptions, Snapshot, MigrateStatus } from './migrator'
export {
  TARGET_SCHEMA_VERSION,
  SCHEMA_VERSION_017,
  SCHEMA_VERSION_018,
  META_TABLE,
  META_KEYS,
  PRESERVE_TABLES,
} from './schema-versions'
