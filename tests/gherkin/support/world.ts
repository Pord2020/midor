import { setWorldConstructor, World } from '@cucumber/cucumber'
import type { IWorldOptions } from '@cucumber/cucumber'

export type ConceptSeed = { id: string; title: string | null }

export class MidorWorld extends World {
  /** Seeded concepto bookmark ids (shared catalog) */
  conceptIds: string[] = []
  /** All seeded bookmark ids */
  bookmarkIds: string[] = []

  goalId?: string
  pathId?: string
  pathVersion?: number
  pathFamilyKey?: string
  regeneratedPathId?: string
  stepId?: string
  foreignPathId?: string
  foreignStepId?: string
  enrollmentId?: string
  resumeOrder?: number
  masteryScore?: number

  lastError?: Error | null
  lastResult: unknown
  lastFeedback?: string
  lastReinforcement?: { recommend: boolean; message: string } | null

  weekKey?: string
  editionId?: string
  editionVersion?: number
  editions: Array<{ id: string; weekKey: string; version: number }> = []

  oauthState?: string
  oauthVerifier?: string
  oauthChallenge?: string
  oauthRedirectUri?: string
  authorizeUrl?: string
  connectionStatus?: string

  syncJobId?: string
  importCreated?: number
  importDuplicated?: number
  importStatus?: string

  mcpResult?: { ok: boolean; error?: string; content?: string }
  taxonomyAvailable?: boolean
  taxonomyThreads: Array<{ id: string; canSeedPath: boolean }> = []
  packageVersion?: string
  gitSha?: string | null

  constructor(options: IWorldOptions) {
    super(options)
  }

  resetScenarioState() {
    this.goalId = undefined
    this.pathId = undefined
    this.pathVersion = undefined
    this.pathFamilyKey = undefined
    this.regeneratedPathId = undefined
    this.stepId = undefined
    this.foreignPathId = undefined
    this.foreignStepId = undefined
    this.enrollmentId = undefined
    this.resumeOrder = undefined
    this.masteryScore = undefined
    this.lastError = null
    this.lastResult = undefined
    this.lastFeedback = undefined
    this.lastReinforcement = null
    this.weekKey = undefined
    this.editionId = undefined
    this.editionVersion = undefined
    this.editions = []
    this.oauthState = undefined
    this.oauthVerifier = undefined
    this.oauthChallenge = undefined
    this.oauthRedirectUri = undefined
    this.authorizeUrl = undefined
    this.connectionStatus = undefined
    this.syncJobId = undefined
    this.importCreated = undefined
    this.importDuplicated = undefined
    this.importStatus = undefined
    this.mcpResult = undefined
    this.taxonomyAvailable = undefined
    this.taxonomyThreads = []
    this.packageVersion = undefined
    this.gitSha = undefined
  }
}

setWorldConstructor(MidorWorld)
