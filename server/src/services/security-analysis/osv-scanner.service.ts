import crypto from "node:crypto";
import type { FindingSeverity } from "@reposentinel/shared";
import { env } from "../../config/env.js";
import type {
  NormalizedFindingDraft,
  NormalizedPackageDependency,
  ScannerExecutionResult,
} from "./types.js";

export type OsvFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

interface OsvReference {
  type?: string;
  url?: string;
}

interface OsvSeverityEntry {
  type?: string;
  score?: string;
}

interface OsvAffectedRangeEvent {
  introduced?: string;
  fixed?: string;
}

interface OsvAffectedEntry {
  package?: { ecosystem?: string; name?: string };
  ranges?: Array<{ type?: string; events?: OsvAffectedRangeEvent[] }>;
}

export interface OsvVulnerabilityRecord {
  id: string;
  aliases?: string[];
  summary?: string;
  details?: string;
  severity?: OsvSeverityEntry[];
  database_specific?: { severity?: string };
  affected?: OsvAffectedEntry[];
  references?: OsvReference[];
}

interface CacheEntry {
  vulns: OsvVulnerabilityRecord[];
  expiresAt: number;
}

const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const osvPackageCache = new Map<string, CacheEntry>();

export function clearOsvCache(): void {
  osvPackageCache.clear();
}

function mapOsvSeverity(vuln: OsvVulnerabilityRecord): FindingSeverity {
  const dbSeverity = vuln.database_specific?.severity?.toUpperCase();
  if (dbSeverity === "CRITICAL") return "CRITICAL";
  if (dbSeverity === "HIGH") return "HIGH";
  if (dbSeverity === "MODERATE" || dbSeverity === "MEDIUM") return "MEDIUM";
  if (dbSeverity === "LOW") return "LOW";

  for (const sev of vuln.severity ?? []) {
    if (typeof sev.score === "string") {
      // Check numeric prefix when present or vector string heuristic
      const numeric = Number.parseFloat(sev.score);
      if (Number.isFinite(numeric)) {
        if (numeric >= 9.0) return "CRITICAL";
        if (numeric >= 7.0) return "HIGH";
        if (numeric >= 4.0) return "MEDIUM";
        return "LOW";
      }
      if (sev.score.startsWith("CVSS:3")) {
        return "HIGH";
      }
    }
  }

  return "HIGH";
}

function extractFixedVersion(
  vuln: OsvVulnerabilityRecord,
  dep: NormalizedPackageDependency,
): string | null {
  for (const affected of vuln.affected ?? []) {
    const pkgName = affected.package?.name?.toLowerCase();
    if (pkgName && pkgName !== dep.name.toLowerCase()) continue;
    for (const range of affected.ranges ?? []) {
      for (const evt of range.events ?? []) {
        if (typeof evt.fixed === "string" && evt.fixed.trim()) {
          return evt.fixed.trim();
        }
      }
    }
  }
  return null;
}

export function normalizeOsvVulnerabilitiesForDependency(
  dep: NormalizedPackageDependency,
  vulns: OsvVulnerabilityRecord[],
): NormalizedFindingDraft[] {
  return vulns.map((vuln) => {
    const fixedVersion = extractFixedVersion(vuln, dep);
    const references = (vuln.references ?? [])
      .map((r) => r.url)
      .filter((u): u is string => typeof u === "string")
      .slice(0, 5);
    const aliases = (vuln.aliases ?? []).slice(0, 5);
    const severity = mapOsvSeverity(vuln);

    const fingerprint = crypto
      .createHash("sha256")
      .update(`OSV|${vuln.id}|${dep.ecosystem}|${dep.name}|${dep.version}|${dep.manifestPath}`)
      .digest("hex")
      .slice(0, 40);

    const summary =
      vuln.summary?.trim() ||
      vuln.details?.trim().slice(0, 220) ||
      `Known vulnerability ${vuln.id} affecting ${dep.name}@${dep.version}`;

    const remediation = fixedVersion
      ? `Upgrade ${dep.name} (${dep.ecosystem}) from ${dep.version} to >= ${fixedVersion}.`
      : `Review advisory ${vuln.id} and upgrade or mitigate ${dep.name} (${dep.ecosystem}).`;

    return {
      category: "DEPENDENCY_VULNERABILITY",
      severity,
      title: `${vuln.id}: ${dep.name}@${dep.version}`,
      description: summary,
      ruleId: vuln.id,
      relativePath: dep.manifestPath,
      startLine: dep.startLine,
      startColumn: 1,
      endLine: dep.startLine,
      endColumn: null,
      maskedEvidence: `${dep.ecosystem}:${dep.name}@${dep.version}`,
      fingerprint,
      confidence: "HIGH",
      tool: "OSV",
      remediation,
      metadata: {
        vulnerabilityId: vuln.id,
        aliases,
        ecosystem: dep.ecosystem,
        packageName: dep.name,
        installedVersion: dep.version,
        fixedVersion,
        references,
      },
    };
  });
}

async function hydrateVulnerabilityDetails(
  vulnIds: string[],
  apiUrl: string,
  timeoutMs: number,
  fetchFn: OsvFetchFn,
): Promise<Map<string, OsvVulnerabilityRecord>> {
  const detailsById = new Map<string, OsvVulnerabilityRecord>();
  const uniqueIds = [...new Set(vulnIds)];
  const CONCURRENCY = 4;

  for (let i = 0; i < uniqueIds.length; i += CONCURRENCY) {
    const chunk = uniqueIds.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (id) => {
        try {
          const response = await fetchFn(
            `${apiUrl.replace(/\/+$/, "")}/vulns/${encodeURIComponent(id)}`,
            {
              method: "GET",
              headers: { Accept: "application/json" },
              signal: AbortSignal.timeout(timeoutMs),
            },
          );
          if (response.ok) {
            const payload = (await response.json()) as OsvVulnerabilityRecord;
            if (payload && typeof payload.id === "string") {
              detailsById.set(id, payload);
            }
          }
        } catch {
          // Keep minimal batch ID record if per-vuln hydration fails
        }
      }),
    );
  }

  return detailsById;
}

export async function runOsvDependencyScanner(params: {
  dependencies: NormalizedPackageDependency[];
  apiUrl?: string;
  timeoutMs?: number;
  batchSize?: number;
  fetchImpl?: OsvFetchFn;
  useCache?: boolean;
}): Promise<ScannerExecutionResult & { dependenciesScanned: number }> {
  const apiUrl = (params.apiUrl ?? env.OSV_API_URL).replace(/\/+$/, "");
  const timeoutMs = params.timeoutMs ?? env.OSV_TIMEOUT_MS;
  const batchSize = params.batchSize ?? env.OSV_BATCH_SIZE;
  const fetchFn: OsvFetchFn = params.fetchImpl ?? fetch;
  const useCache = params.useCache ?? true;

  if (params.dependencies.length === 0) {
    return {
      status: "COMPLETED",
      findings: [],
      dependenciesScanned: 0,
    };
  }

  // Deduplicate exact (ecosystem, name, version) queries across multiple lockfiles
  const uniquePackages = new Map<string, NormalizedPackageDependency>();
  for (const dep of params.dependencies) {
    const key = `${dep.ecosystem}:${dep.name}@${dep.version}`;
    if (!uniquePackages.has(key)) {
      uniquePackages.set(key, dep);
    }
  }

  const now = Date.now();
  const vulnsByPackageKey = new Map<string, OsvVulnerabilityRecord[]>();
  const uncachedDeps: NormalizedPackageDependency[] = [];

  for (const [key, dep] of uniquePackages.entries()) {
    if (useCache) {
      const cached = osvPackageCache.get(key);
      if (cached && cached.expiresAt > now) {
        vulnsByPackageKey.set(key, cached.vulns);
        continue;
      }
    }
    uncachedDeps.push(dep);
  }

  try {
    for (let i = 0; i < uncachedDeps.length; i += batchSize) {
      const batch = uncachedDeps.slice(i, i + batchSize);
      const response = await fetchFn(`${apiUrl}/querybatch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          queries: batch.map((dep) => ({
            version: dep.version,
            package: {
              name: dep.name,
              ecosystem: dep.ecosystem,
            },
          })),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status === 429) {
        return {
          status: "FAILED",
          findings: [],
          dependenciesScanned: params.dependencies.length,
          errorMessage: "OSV.dev API rate limit exceeded (HTTP 429)",
        };
      }

      if (!response.ok) {
        return {
          status: "FAILED",
          findings: [],
          dependenciesScanned: params.dependencies.length,
          errorMessage: `OSV.dev API returned HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as {
        results?: Array<{ vulns?: OsvVulnerabilityRecord[] }>;
      };

      if (!payload || !Array.isArray(payload.results)) {
        return {
          status: "FAILED",
          findings: [],
          dependenciesScanned: params.dependencies.length,
          errorMessage: "Unexpected response shape from OSV.dev querybatch",
        };
      }

      // Collect any IDs missing summary/affected details for optional hydration
      const idsNeedingHydration: string[] = [];
      for (const resultItem of payload.results) {
        for (const v of resultItem.vulns ?? []) {
          if (v.id && !v.summary && !v.affected) {
            idsNeedingHydration.push(v.id);
          }
        }
      }

      const hydratedMap =
        idsNeedingHydration.length > 0
          ? await hydrateVulnerabilityDetails(idsNeedingHydration, apiUrl, timeoutMs, fetchFn)
          : new Map<string, OsvVulnerabilityRecord>();

      batch.forEach((dep, idx) => {
        const key = `${dep.ecosystem}:${dep.name}@${dep.version}`;
        const rawVulns = payload.results?.[idx]?.vulns ?? [];
        const enriched = rawVulns.map((v) => hydratedMap.get(v.id) ?? v);
        vulnsByPackageKey.set(key, enriched);
        if (useCache) {
          osvPackageCache.set(key, {
            vulns: enriched,
            expiresAt: Date.now() + DEFAULT_CACHE_TTL_MS,
          });
        }
      });
    }

    const findings: NormalizedFindingDraft[] = [];
    const seenFingerprints = new Set<string>();

    for (const dep of params.dependencies) {
      const key = `${dep.ecosystem}:${dep.name}@${dep.version}`;
      const vulns = vulnsByPackageKey.get(key) ?? [];
      for (const finding of normalizeOsvVulnerabilitiesForDependency(dep, vulns)) {
        if (!seenFingerprints.has(finding.fingerprint)) {
          seenFingerprints.add(finding.fingerprint);
          findings.push(finding);
        }
      }
    }

    return {
      status: "COMPLETED",
      findings,
      dependenciesScanned: params.dependencies.length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: "FAILED",
      findings: [],
      dependenciesScanned: params.dependencies.length,
      errorMessage: `OSV.dev vulnerability lookup failed: ${message.slice(0, 300)}`,
    };
  }
}
