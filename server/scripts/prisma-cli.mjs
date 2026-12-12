import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root monorepo .env first, then optional package-local .env
config({ path: path.resolve(__dirname, "../../.env") });
config({ path: path.resolve(__dirname, "../.env") });

const prismaEntry = path.resolve(__dirname, "../node_modules/prisma/build/index.js");
const result = spawnSync(process.execPath, [prismaEntry, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});

process.exit(result.status ?? 1);
