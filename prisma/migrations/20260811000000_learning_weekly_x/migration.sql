-- Additive schema for Learning Center, Weekly, X jobs (compatible with 0.1.7)

-- PrerequisiteEdge provenance (nullable/defaults preserve existing rows)
ALTER TABLE "PrerequisiteEdge" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'accepted';
ALTER TABLE "PrerequisiteEdge" ADD COLUMN "provider" TEXT;
ALTER TABLE "PrerequisiteEdge" ADD COLUMN "model" TEXT;
ALTER TABLE "PrerequisiteEdge" ADD COLUMN "version" TEXT;
ALTER TABLE "PrerequisiteEdge" ADD COLUMN "confidence" REAL;
CREATE INDEX IF NOT EXISTS "PrerequisiteEdge_status_idx" ON "PrerequisiteEdge"("status");

-- Weekly newspaper
CREATE TABLE IF NOT EXISTS "WeeklyEdition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "weekKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "number" INTEGER,
    "title" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "lede" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "checksum" TEXT,
    "vaultPath" TEXT,
    "rawJson" TEXT,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "WeeklyEdition_weekKey_version_key" ON "WeeklyEdition"("weekKey", "version");
CREATE INDEX IF NOT EXISTS "WeeklyEdition_weekKey_idx" ON "WeeklyEdition"("weekKey");
CREATE INDEX IF NOT EXISTS "WeeklyEdition_status_idx" ON "WeeklyEdition"("status");
CREATE INDEX IF NOT EXISTS "WeeklyEdition_generatedAt_idx" ON "WeeklyEdition"("generatedAt");

CREATE TABLE IF NOT EXISTS "WeeklyArticle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "editionId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "section" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dek" TEXT,
    "bodyMd" TEXT NOT NULL,
    "whyItMatters" TEXT,
    "questionsJson" TEXT,
    "provenanceJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WeeklyArticle_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "WeeklyEdition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "WeeklyArticle_editionId_idx" ON "WeeklyArticle"("editionId");
CREATE UNIQUE INDEX IF NOT EXISTS "WeeklyArticle_editionId_order_key" ON "WeeklyArticle"("editionId", "order");

CREATE TABLE IF NOT EXISTS "WeeklyArticleSource" (
    "articleId" TEXT NOT NULL,
    "bookmarkId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'source',
    PRIMARY KEY ("articleId", "bookmarkId"),
    CONSTRAINT "WeeklyArticleSource_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "WeeklyArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WeeklyArticleSource_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "WeeklyArticleSource_bookmarkId_idx" ON "WeeklyArticleSource"("bookmarkId");

CREATE TABLE IF NOT EXISTS "WeeklyReadingState" (
    "editionId" TEXT NOT NULL PRIMARY KEY,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "savedForLater" BOOLEAN NOT NULL DEFAULT false,
    "scrollPct" REAL NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WeeklyReadingState_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "WeeklyEdition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Learning paths
CREATE TABLE IF NOT EXISTS "LearningGoal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "level" TEXT NOT NULL DEFAULT 'intermedio',
    "minutesPerDay" INTEGER NOT NULL DEFAULT 25,
    "status" TEXT NOT NULL DEFAULT 'active',
    "seedIdsJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "LearningGoal_status_idx" ON "LearningGoal"("status");

CREATE TABLE IF NOT EXISTS "LearningPath" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "goalId" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "level" TEXT NOT NULL DEFAULT 'intermedio',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "familyKey" TEXT NOT NULL,
    "minutesBudget" INTEGER,
    "vaultPath" TEXT,
    "rawJson" TEXT,
    "errorMessage" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "generatingSince" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LearningPath_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "LearningGoal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LearningPath_familyKey_version_key" ON "LearningPath"("familyKey", "version");
CREATE INDEX IF NOT EXISTS "LearningPath_status_idx" ON "LearningPath"("status");
CREATE INDEX IF NOT EXISTS "LearningPath_goalId_idx" ON "LearningPath"("goalId");
CREATE INDEX IF NOT EXISTS "LearningPath_familyKey_idx" ON "LearningPath"("familyKey");

CREATE TABLE IF NOT EXISTS "LearningPathStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pathId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "phase" TEXT NOT NULL DEFAULT 'intermediate',
    "title" TEXT NOT NULL,
    "objective" TEXT,
    "bookmarkId" TEXT,
    "curriculumId" TEXT,
    "reason" TEXT,
    "evidenceSource" TEXT,
    "evidenceKind" TEXT,
    "estimatedMin" INTEGER NOT NULL DEFAULT 15,
    CONSTRAINT "LearningPathStep_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearningPathStep_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LearningPathStep_pathId_order_key" ON "LearningPathStep"("pathId", "order");
CREATE INDEX IF NOT EXISTS "LearningPathStep_pathId_idx" ON "LearningPathStep"("pathId");
CREATE INDEX IF NOT EXISTS "LearningPathStep_bookmarkId_idx" ON "LearningPathStep"("bookmarkId");

CREATE TABLE IF NOT EXISTS "LearningEnrollment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pathId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "resumeStepOrder" INTEGER NOT NULL DEFAULT 1,
    "lastUnitTab" TEXT,
    "masteryScore" REAL NOT NULL DEFAULT 0,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "completedAt" DATETIME,
    CONSTRAINT "LearningEnrollment_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LearningEnrollment_pathId_key" ON "LearningEnrollment"("pathId");
CREATE INDEX IF NOT EXISTS "LearningEnrollment_status_idx" ON "LearningEnrollment"("status");

CREATE TABLE IF NOT EXISTS "LearningStepProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "lessonsDone" INTEGER NOT NULL DEFAULT 0,
    "lessonsTotal" INTEGER NOT NULL DEFAULT 0,
    "quizCorrect" INTEGER NOT NULL DEFAULT 0,
    "quizTotal" INTEGER NOT NULL DEFAULT 0,
    "evidenceScore" REAL NOT NULL DEFAULT 0,
    "lastActivityAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningStepProgress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "LearningEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearningStepProgress_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "LearningPathStep" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LearningStepProgress_enrollmentId_stepId_key" ON "LearningStepProgress"("enrollmentId", "stepId");
CREATE INDEX IF NOT EXISTS "LearningStepProgress_enrollmentId_idx" ON "LearningStepProgress"("enrollmentId");
CREATE INDEX IF NOT EXISTS "LearningStepProgress_stepId_idx" ON "LearningStepProgress"("stepId");

CREATE TABLE IF NOT EXISTS "LearningAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT,
    "kind" TEXT NOT NULL,
    "targetId" TEXT,
    "correct" BOOLEAN,
    "response" TEXT,
    "feedback" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningAttempt_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "LearningEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LearningAttempt_enrollmentId_createdAt_idx" ON "LearningAttempt"("enrollmentId", "createdAt");

CREATE TABLE IF NOT EXISTS "LearningEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pathId" TEXT,
    "kind" TEXT NOT NULL,
    "payload" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningEvent_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LearningEvent_pathId_createdAt_idx" ON "LearningEvent"("pathId", "createdAt");
CREATE INDEX IF NOT EXISTS "LearningEvent_kind_idx" ON "LearningEvent"("kind");

CREATE TABLE IF NOT EXISTS "XSyncJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "windowDays" INTEGER NOT NULL DEFAULT 7,
    "cursor" TEXT,
    "cutoffAt" DATETIME,
    "found" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "duplicated" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "inaccessible" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "estimateReads" INTEGER,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "rawMeta" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "XSyncJob_status_idx" ON "XSyncJob"("status");
CREATE INDEX IF NOT EXISTS "XSyncJob_kind_idx" ON "XSyncJob"("kind");
