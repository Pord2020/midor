-- Synthetic Midor 0.1.7 schema (pre learning-paths / weekly / x-sync / prereq provenance).
-- Used only by migrator tests. Not applied in production.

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

CREATE TABLE "Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#6366f1',
    "description" TEXT,
    "isAiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "BookmarkCategory" (
    "bookmarkId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "confidence" REAL NOT NULL DEFAULT 1.0,
    PRIMARY KEY ("bookmarkId", "categoryId"),
    CONSTRAINT "BookmarkCategory_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookmarkCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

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

CREATE TABLE "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

CREATE TABLE "Collection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#6366f1',
    "emoji" TEXT NOT NULL DEFAULT '📁',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "SharedCollection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "collectionId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SharedCollection_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "Digest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "content" TEXT NOT NULL,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL
);

CREATE TABLE "BookmarkCollection" (
    "bookmarkId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("bookmarkId", "collectionId"),
    CONSTRAINT "BookmarkCollection_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookmarkCollection_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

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

-- 0.1.7 PrerequisiteEdge: no status/provider/model/version/confidence
CREATE TABLE "PrerequisiteEdge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "topicId" TEXT NOT NULL,
    "prerequisiteId" TEXT NOT NULL,
    "strength" TEXT NOT NULL DEFAULT 'soft',
    "reason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'ai',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PrerequisiteEdge_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PrerequisiteEdge_prerequisiteId_fkey" FOREIGN KEY ("prerequisiteId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "WikiLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fromId" TEXT NOT NULL,
    "toSlug" TEXT NOT NULL,
    "toId" TEXT,
    "context" TEXT
);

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

CREATE TABLE "LearningLesson" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "curriculumId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "bodyMd" TEXT NOT NULL,
    "durationMin" INTEGER NOT NULL DEFAULT 10,
    CONSTRAINT "LearningLesson_curriculumId_fkey" FOREIGN KEY ("curriculumId") REFERENCES "LearningCurriculum" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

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

CREATE TABLE "CurriculumMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "curriculumId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CurriculumMessage_curriculumId_fkey" FOREIGN KEY ("curriculumId") REFERENCES "LearningCurriculum" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Bookmark_sourceId_key" ON "Bookmark"("sourceId");
CREATE INDEX "Bookmark_authorHandle_idx" ON "Bookmark"("authorHandle");
CREATE INDEX "Bookmark_source_idx" ON "Bookmark"("source");
CREATE INDEX "Bookmark_area_idx" ON "Bookmark"("area");
CREATE INDEX "Bookmark_vaultPath_idx" ON "Bookmark"("vaultPath");
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");
CREATE INDEX "MediaItem_bookmarkId_idx" ON "MediaItem"("bookmarkId");
CREATE UNIQUE INDEX "SharedCollection_collectionId_key" ON "SharedCollection"("collectionId");
CREATE UNIQUE INDEX "SharedCollection_slug_key" ON "SharedCollection"("slug");
CREATE INDEX "BookmarkCollection_collectionId_idx" ON "BookmarkCollection"("collectionId");
CREATE INDEX "LearningCard_bookmarkId_idx" ON "LearningCard"("bookmarkId");
CREATE INDEX "PrerequisiteEdge_topicId_idx" ON "PrerequisiteEdge"("topicId");
CREATE INDEX "PrerequisiteEdge_prerequisiteId_idx" ON "PrerequisiteEdge"("prerequisiteId");
CREATE UNIQUE INDEX "PrerequisiteEdge_topicId_prerequisiteId_key" ON "PrerequisiteEdge"("topicId", "prerequisiteId");
CREATE INDEX "WikiLink_fromId_idx" ON "WikiLink"("fromId");
CREATE UNIQUE INDEX "WikiLink_fromId_toSlug_key" ON "WikiLink"("fromId", "toSlug");
CREATE UNIQUE INDEX "LearningCurriculum_bookmarkId_key" ON "LearningCurriculum"("bookmarkId");
CREATE INDEX "LearningLesson_curriculumId_idx" ON "LearningLesson"("curriculumId");
CREATE INDEX "LearningExercise_curriculumId_idx" ON "LearningExercise"("curriculumId");
CREATE INDEX "LearningQuizItem_curriculumId_idx" ON "LearningQuizItem"("curriculumId");
CREATE INDEX "CurriculumMessage_curriculumId_createdAt_idx" ON "CurriculumMessage"("curriculumId", "createdAt");
