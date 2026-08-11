/**
 * Learning domain modules (Sprint B split).
 * Public API matches the previous lib/learning.ts surface + Learning Center v1.
 */
export { generateCardsForBookmark } from './cards'
export { reviewCard } from './sm2'
export { inferPrerequisites, compileLearningGraph } from './prereqs'
export { buildLearningPath, getNodeLearningContext } from './path'
export { exportLearningGraphToVault } from './export-taxonomy'
export { createGoal, listGoals, getGoal } from './goal'
export { buildPathFromSeeds, getPathDetail, listPaths, expireStaleGeneratingPaths } from './path-builder'
export { applyProgress, getResumeState, getOrCreateEnrollment } from './progress'
export { getTodayQueue } from './today'
export {
  validatePathSteps,
  validateEdges,
  findCycles,
  assertNoIssues,
  isStaleGenerating,
} from './validators'
export { exportPathToVault } from './export-path'
