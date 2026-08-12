-- Wave 2 additive columns: goal onboarding, path provenance, step reflection

ALTER TABLE "LearningGoal" ADD COLUMN "purpose" TEXT;
ALTER TABLE "LearningGoal" ADD COLUMN "horizonDays" INTEGER;
ALTER TABLE "LearningGoal" ADD COLUMN "sourceMode" TEXT;
ALTER TABLE "LearningGoal" ADD COLUMN "freeTextQuery" TEXT;

ALTER TABLE "LearningPath" ADD COLUMN "provenanceJson" TEXT;

ALTER TABLE "LearningStepProgress" ADD COLUMN "reflectionText" TEXT;
ALTER TABLE "LearningStepProgress" ADD COLUMN "lastDifficulty" TEXT;
ALTER TABLE "LearningStepProgress" ADD COLUMN "errorStreak" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "LearningStepProgress" ADD COLUMN "hasApplication" BOOLEAN NOT NULL DEFAULT false;
