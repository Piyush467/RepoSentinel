import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

config({ path: path.resolve(__dirname, "../../.env") });
config({ path: path.resolve(__dirname, "../.env") });

const defaultTestDbUrl =
  "postgresql://reposentinel:reposentinel_dev_password@localhost:5432/reposentinel_test?schema=public";

const testDatabaseUrl = process.env.TEST_DATABASE_URL || defaultTestDbUrl;
if (!testDatabaseUrl.includes("reposentinel_test")) {
  console.error(
    `Refusing to run test migrations against non-test DATABASE_URL: ${testDatabaseUrl}`,
  );
  process.exit(1);
}

const testEnv = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: testDatabaseUrl,
};

const prismaEntry = path.resolve(__dirname, "../node_modules/prisma/build/index.js");
const migrateResult = spawnSync(process.execPath, [prismaEntry, "migrate", "deploy"], {
  stdio: "inherit",
  env: testEnv,
});

if (migrateResult.status !== 0) {
  process.exit(migrateResult.status ?? 1);
}

const vitestEntry = path.resolve(__dirname, "../node_modules/vitest/vitest.mjs");
const testResult = spawnSync(process.execPath, [vitestEntry, "run", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: testEnv,
});

process.exit(testResult.status ?? 1);
