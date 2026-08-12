-- CreateTable
CREATE TABLE "Bookmark" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'fuente',
    "title" TEXT,
    "content" TEXT,
    "text" TEXT NOT NULL,
    "authorHandle" TEXT,
    "authorName" TEXT,
    "tweetCreatedAt" DATETIME,
    "importedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "rawJson" TEXT,
    "semanticTags" TEXT,
    "entities" TEXT,
    "enrichedAt" DATETIME,
    "enrichmentMeta" TEXT,
    "source" TEXT NOT NULL DEFAULT 'vault',
    "repoMeta" TEXT,
    "highlights" TEXT,
    "readingStatus" TEXT,
    "queuedAt" DATETIME,
    "reminderAt" DATETIME,
    "reminderNote" TEXT,
    "threadData" TEXT,
    "learningNote" TEXT,
    "vaultPath" TEXT,
    "frontmatter" TEXT,
    "status" TEXT,
    "area" TEXT
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#6366f1',
    "description" TEXT,
    "isAiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "BookmarkCategory" (
    "bookmarkId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "confidence" REAL NOT NULL DEFAULT 1.0,

    PRIMARY KEY ("bookmarkId", "categoryId"),
    CONSTRAINT "BookmarkCategory_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookmarkCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MediaItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bookmarkId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "thumbnailUrl" TEXT,
    "localPath" TEXT,
    "imageTags" TEXT,
    CONSTRAINT "MediaItem_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "filename" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "processedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "Collection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#6366f1',
    "emoji" TEXT NOT NULL DEFAULT '📁',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SharedCollection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "collectionId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SharedCollection_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Digest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "content" TEXT NOT NULL,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "WeeklyEdition" (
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

-- CreateTable
CREATE TABLE "WeeklyArticle" (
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

-- CreateTable
CREATE TABLE "WeeklyArticleSource" (
    "articleId" TEXT NOT NULL,
    "bookmarkId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'source',

    PRIMARY KEY ("articleId", "bookmarkId"),
    CONSTRAINT "WeeklyArticleSource_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "WeeklyArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WeeklyArticleSource_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WeeklyReadingState" (
    "editionId" TEXT NOT NULL PRIMARY KEY,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "savedForLater" BOOLEAN NOT NULL DEFAULT false,
    "scrollPct" REAL NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WeeklyReadingState_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "WeeklyEdition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BookmarkCollection" (
    "bookmarkId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("bookmarkId", "collectionId"),
    CONSTRAINT "BookmarkCollection_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookmarkCollection_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningCard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bookmarkId" TEXT NOT NULL,
    "front" TEXT NOT NULL,
    "back" TEXT NOT NULL,
    "cardType" TEXT NOT NULL DEFAULT 'qa',
    "easeFactor" REAL NOT NULL DEFAULT 2.5,
    "intervalDays" INTEGER NOT NULL DEFAULT 0,
    "repetitions" INTEGER NOT NULL DEFAULT 0,
    "dueAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReviewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL DEFAULT 'ai',
    CONSTRAINT "LearningCard_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PrerequisiteEdge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "topicId" TEXT NOT NULL,
    "prerequisiteId" TEXT NOT NULL,
    "strength" TEXT NOT NULL DEFAULT 'soft',
    "reason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'ai',
    "status" TEXT NOT NULL DEFAULT 'accepted',
    "provider" TEXT,
    "model" TEXT,
    "version" TEXT,
    "confidence" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PrerequisiteEdge_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PrerequisiteEdge_prerequisiteId_fkey" FOREIGN KEY ("prerequisiteId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WikiLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fromId" TEXT NOT NULL,
    "toSlug" TEXT NOT NULL,
    "toId" TEXT,
    "context" TEXT
);

-- CreateTable
CREATE TABLE "LearningCurriculum" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bookmarkId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'intermedio',
    "status" TEXT NOT NULL DEFAULT 'ready',
    "rawJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LearningLesson" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "curriculumId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "bodyMd" TEXT NOT NULL,
    "durationMin" INTEGER NOT NULL DEFAULT 10,
    CONSTRAINT "LearningLesson_curriculumId_fkey" FOREIGN KEY ("curriculumId") REFERENCES "LearningCurriculum" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningExercise" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "curriculumId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "solution" TEXT,
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    CONSTRAINT "LearningExercise_curriculumId_fkey" FOREIGN KEY ("curriculumId") REFERENCES "LearningCurriculum" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningQuizItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "curriculumId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "explanation" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'open',
    "choicesJson" TEXT,
    CONSTRAINT "LearningQuizItem_curriculumId_fkey" FOREIGN KEY ("curriculumId") REFERENCES "LearningCurriculum" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CurriculumMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "curriculumId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CurriculumMessage_curriculumId_fkey" FOREIGN KEY ("curriculumId") REFERENCES "LearningCurriculum" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningGoal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "purpose" TEXT,
    "horizonDays" INTEGER,
    "sourceMode" TEXT,
    "freeTextQuery" TEXT,
    "level" TEXT NOT NULL DEFAULT 'intermedio',
    "minutesPerDay" INTEGER NOT NULL DEFAULT 25,
    "status" TEXT NOT NULL DEFAULT 'active',
    "seedIdsJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LearningPath" (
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
    "provenanceJson" TEXT,
    "errorMessage" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "generatingSince" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LearningPath_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "LearningGoal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningPathStep" (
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

-- CreateTable
CREATE TABLE "LearningEnrollment" (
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

-- CreateTable
CREATE TABLE "LearningStepProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "lessonsDone" INTEGER NOT NULL DEFAULT 0,
    "lessonsTotal" INTEGER NOT NULL DEFAULT 0,
    "quizCorrect" INTEGER NOT NULL DEFAULT 0,
    "quizTotal" INTEGER NOT NULL DEFAULT 0,
    "evidenceScore" REAL NOT NULL DEFAULT 0,
    "reflectionText" TEXT,
    "lastDifficulty" TEXT,
    "errorStreak" INTEGER NOT NULL DEFAULT 0,
    "hasApplication" BOOLEAN NOT NULL DEFAULT false,
    "lastActivityAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningStepProgress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "LearningEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearningStepProgress_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "LearningPathStep" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningAttempt" (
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

-- CreateTable
CREATE TABLE "LearningEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pathId" TEXT,
    "kind" TEXT NOT NULL,
    "payload" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningEvent_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "XSyncJob" (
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

-- CreateIndex
CREATE UNIQUE INDEX "Bookmark_sourceId_key" ON "Bookmark"("sourceId");

-- CreateIndex
CREATE INDEX "Bookmark_authorHandle_idx" ON "Bookmark"("authorHandle");

-- CreateIndex
CREATE INDEX "Bookmark_tweetCreatedAt_idx" ON "Bookmark"("tweetCreatedAt");

-- CreateIndex
CREATE INDEX "Bookmark_enrichedAt_idx" ON "Bookmark"("enrichedAt");

-- CreateIndex
CREATE INDEX "Bookmark_source_idx" ON "Bookmark"("source");

-- CreateIndex
CREATE INDEX "Bookmark_sourceType_idx" ON "Bookmark"("sourceType");

-- CreateIndex
CREATE INDEX "Bookmark_readingStatus_idx" ON "Bookmark"("readingStatus");

-- CreateIndex
CREATE INDEX "Bookmark_reminderAt_idx" ON "Bookmark"("reminderAt");

-- CreateIndex
CREATE INDEX "Bookmark_area_idx" ON "Bookmark"("area");

-- CreateIndex
CREATE INDEX "Bookmark_vaultPath_idx" ON "Bookmark"("vaultPath");

-- CreateIndex
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");

-- CreateIndex
CREATE INDEX "MediaItem_bookmarkId_idx" ON "MediaItem"("bookmarkId");

-- CreateIndex
CREATE INDEX "MediaItem_url_idx" ON "MediaItem"("url");

-- CreateIndex
CREATE UNIQUE INDEX "SharedCollection_collectionId_key" ON "SharedCollection"("collectionId");

-- CreateIndex
CREATE UNIQUE INDEX "SharedCollection_slug_key" ON "SharedCollection"("slug");

-- CreateIndex
CREATE INDEX "WeeklyEdition_weekKey_idx" ON "WeeklyEdition"("weekKey");

-- CreateIndex
CREATE INDEX "WeeklyEdition_status_idx" ON "WeeklyEdition"("status");

-- CreateIndex
CREATE INDEX "WeeklyEdition_generatedAt_idx" ON "WeeklyEdition"("generatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyEdition_weekKey_version_key" ON "WeeklyEdition"("weekKey", "version");

-- CreateIndex
CREATE INDEX "WeeklyArticle_editionId_idx" ON "WeeklyArticle"("editionId");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyArticle_editionId_order_key" ON "WeeklyArticle"("editionId", "order");

-- CreateIndex
CREATE INDEX "WeeklyArticleSource_bookmarkId_idx" ON "WeeklyArticleSource"("bookmarkId");

-- CreateIndex
CREATE INDEX "BookmarkCollection_collectionId_idx" ON "BookmarkCollection"("collectionId");

-- CreateIndex
CREATE INDEX "LearningCard_bookmarkId_idx" ON "LearningCard"("bookmarkId");

-- CreateIndex
CREATE INDEX "LearningCard_dueAt_idx" ON "LearningCard"("dueAt");

-- CreateIndex
CREATE INDEX "PrerequisiteEdge_topicId_idx" ON "PrerequisiteEdge"("topicId");

-- CreateIndex
CREATE INDEX "PrerequisiteEdge_prerequisiteId_idx" ON "PrerequisiteEdge"("prerequisiteId");

-- CreateIndex
CREATE INDEX "PrerequisiteEdge_status_idx" ON "PrerequisiteEdge"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PrerequisiteEdge_topicId_prerequisiteId_key" ON "PrerequisiteEdge"("topicId", "prerequisiteId");

-- CreateIndex
CREATE INDEX "WikiLink_fromId_idx" ON "WikiLink"("fromId");

-- CreateIndex
CREATE INDEX "WikiLink_toSlug_idx" ON "WikiLink"("toSlug");

-- CreateIndex
CREATE INDEX "WikiLink_toId_idx" ON "WikiLink"("toId");

-- CreateIndex
CREATE UNIQUE INDEX "WikiLink_fromId_toSlug_key" ON "WikiLink"("fromId", "toSlug");

-- CreateIndex
CREATE UNIQUE INDEX "LearningCurriculum_bookmarkId_key" ON "LearningCurriculum"("bookmarkId");

-- CreateIndex
CREATE INDEX "LearningCurriculum_status_idx" ON "LearningCurriculum"("status");

-- CreateIndex
CREATE INDEX "LearningLesson_curriculumId_idx" ON "LearningLesson"("curriculumId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningLesson_curriculumId_order_key" ON "LearningLesson"("curriculumId", "order");

-- CreateIndex
CREATE INDEX "LearningExercise_curriculumId_idx" ON "LearningExercise"("curriculumId");

-- CreateIndex
CREATE INDEX "LearningQuizItem_curriculumId_idx" ON "LearningQuizItem"("curriculumId");

-- CreateIndex
CREATE INDEX "CurriculumMessage_curriculumId_createdAt_idx" ON "CurriculumMessage"("curriculumId", "createdAt");

-- CreateIndex
CREATE INDEX "LearningGoal_status_idx" ON "LearningGoal"("status");

-- CreateIndex
CREATE INDEX "LearningPath_status_idx" ON "LearningPath"("status");

-- CreateIndex
CREATE INDEX "LearningPath_goalId_idx" ON "LearningPath"("goalId");

-- CreateIndex
CREATE INDEX "LearningPath_familyKey_idx" ON "LearningPath"("familyKey");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPath_familyKey_version_key" ON "LearningPath"("familyKey", "version");

-- CreateIndex
CREATE INDEX "LearningPathStep_pathId_idx" ON "LearningPathStep"("pathId");

-- CreateIndex
CREATE INDEX "LearningPathStep_bookmarkId_idx" ON "LearningPathStep"("bookmarkId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPathStep_pathId_order_key" ON "LearningPathStep"("pathId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "LearningEnrollment_pathId_key" ON "LearningEnrollment"("pathId");

-- CreateIndex
CREATE INDEX "LearningEnrollment_status_idx" ON "LearningEnrollment"("status");

-- CreateIndex
CREATE INDEX "LearningStepProgress_enrollmentId_idx" ON "LearningStepProgress"("enrollmentId");

-- CreateIndex
CREATE INDEX "LearningStepProgress_stepId_idx" ON "LearningStepProgress"("stepId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningStepProgress_enrollmentId_stepId_key" ON "LearningStepProgress"("enrollmentId", "stepId");

-- CreateIndex
CREATE INDEX "LearningAttempt_enrollmentId_createdAt_idx" ON "LearningAttempt"("enrollmentId", "createdAt");

-- CreateIndex
CREATE INDEX "LearningEvent_pathId_createdAt_idx" ON "LearningEvent"("pathId", "createdAt");

-- CreateIndex
CREATE INDEX "LearningEvent_kind_idx" ON "LearningEvent"("kind");

-- CreateIndex
CREATE INDEX "XSyncJob_status_idx" ON "XSyncJob"("status");

-- CreateIndex
CREATE INDEX "XSyncJob_kind_idx" ON "XSyncJob"("kind");
