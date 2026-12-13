import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootEnvPath = path.resolve(__dirname, "../../.env");
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}

const defaultTestDbUrl =
  "postgresql://reposentinel:reposentinel_dev_password@localhost:5432/reposentinel_test?schema=public";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || defaultTestDbUrl;
process.env.BCRYPT_SALT_ROUNDS = "8";
process.env.JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32
    ? process.env.JWT_SECRET
    : "test-only-jwt-secret-that-is-at-least-64-characters-long-1234567890";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.START_EMBEDDED_WORKER = "false";
process.env.INGESTION_QUEUE_NAME = "repository-ingestion-test";
process.env.CODE_INTELLIGENCE_QUEUE_NAME = "code-intelligence-test";
process.env.SECURITY_ANALYSIS_QUEUE_NAME = "security-analysis-test";
process.env.RAG_QUEUE_NAME = "rag-indexing-test";
process.env.CODE_REVIEW_QUEUE_NAME = "code-review-test";
process.env.QDRANT_COLLECTION_NAME = "reposentinel_chunks_test";
process.env.REPOSITORY_STORAGE_PATH = "/tmp/reposentinel-test-storage";
process.env.GEMINI_API_KEY = "";
process.env.OLLAMA_ENABLED = "false";
