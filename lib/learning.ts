/**
 * Re-export barrel — keeps existing imports `@/lib/learning` working
 * after Sprint B modularization under lib/learning/*.
 */
export {
  generateCardsForBookmark,
  reviewCard,
  inferPrerequisites,
  compileLearningGraph,
  buildLearningPath,
  getNodeLearningContext,
  exportLearningGraphToVault,
} from './learning/index'
