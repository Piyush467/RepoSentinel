-- CreateEnum
CREATE TYPE "ConversationMessageRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "QuestionCategory" AS ENUM ('GENERAL_REPOSITORY', 'FILE_EXPLANATION', 'FUNCTION_EXPLANATION', 'SYMBOL_LOOKUP', 'DEPENDENCY_ANALYSIS', 'AUTHENTICATION_FLOW', 'SECURITY_ANALYSIS', 'CODE_FLOW', 'ARCHITECTURE', 'COMPARISON', 'UNKNOWN');

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "last_question_category" "QuestionCategory",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" "ConversationMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "question_category" "QuestionCategory",
    "abstained" BOOLEAN NOT NULL DEFAULT false,
    "confidence" DOUBLE PRECISION,
    "provider" TEXT,
    "model" TEXT,
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "total_tokens" INTEGER,
    "duration_ms" INTEGER,
    "retrieval_attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_citations" (
    "id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "file_id" TEXT,
    "chunk_id" TEXT,
    "evidence_id" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "start_line" INTEGER NOT NULL,
    "end_line" INTEGER NOT NULL,
    "symbol_name" TEXT,
    "qualified_name" TEXT,
    "language" TEXT,
    "retrieval_method" TEXT,
    "score" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_citations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversations_user_id_repository_id_updated_at_idx" ON "conversations"("user_id", "repository_id", "updated_at");

-- CreateIndex
CREATE INDEX "conversations_repository_id_idx" ON "conversations"("repository_id");

-- CreateIndex
CREATE INDEX "conversation_messages_conversation_id_created_at_idx" ON "conversation_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "message_citations_message_id_idx" ON "message_citations"("message_id");

-- CreateIndex
CREATE INDEX "message_citations_repository_id_idx" ON "message_citations"("repository_id");

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_citations" ADD CONSTRAINT "message_citations_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "conversation_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
