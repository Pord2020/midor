/**
 * Learning domain modules (Sprint B split).
 * Public API matches the previous lib/learning.ts surface + Learning Center v1/v2.
 */
export { generateCardsForBookmark } from './cards'
export { reviewCard, applySm2Step } from './sm2'
export { inferPrerequisites, compileLearningGraph } from './prereqs'
export { buildLearningPath, getNodeLearningContext } from './path'
export { exportLearningGraphToVault } from './export-taxonomy'
export {
  createGoal,
  listGoals,
  getGoal,
  resolveSeedsFromQuery,
  parseSeedIds,
} from './goal'
export {
  buildPathFromSeeds,
  getPathDetail,
  listPaths,
  expireStaleGeneratingPaths,
  regeneratePath,
  stableFamilyKey,
  nextPathVersion,
  atMostOneReadyPerFamily,
} from './path-builder'
export {
  applyProgress,
  getResumeState,
  getOrCreateEnrollment,
  computeEvidenceScore,
  computeMasteryScore,
  resumePointsToPathStep,
  singleActiveEnrollment,
} from './progress'
export { getTodayQueue, planDailyQueue } from './today'
export {
  applyPathEdits,
  pathHasEvidence,
  validateStepPrereqOrder,
  checkHardPrereqOrder,
  renumberSteps,
  pathOrdersAreValid,
} from './path-edit'
export { getUnitView } from './unit'
export {
  validatePathSteps,
  validateEdges,
  findCycles,
  assertNoIssues,
  isStaleGenerating,
} from './validators'
export { exportPathToVault } from './export-path'
