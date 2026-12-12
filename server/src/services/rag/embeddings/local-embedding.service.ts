import dns from "node:dns";
import fs from "node:fs/promises";
import https from "node:https";
import { env } from "../../../config/env.js";
import type { EmbeddingProvider, EmbeddingProviderStatus } from "../types.js";

export function l2NormalizeVector(values: number[]): number[] {
  let sumSquares = 0;
  for (const val of values) {
    sumSquares += val * val;
  }
  const norm = Math.sqrt(sumSquares);
  if (norm === 0 || !Number.isFinite(norm)) {
    throw new Error("Cannot normalize zero or non-finite embedding vector");
  }
  return values.map((v) => v / norm);
}

function ipv4SafeFetch(
  input: string | URL | Request,
  init?: RequestInit,
  redirectCount = 0,
): Promise<Response> {
  const urlString =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(urlString);
    const headerEntries: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((val, key) => {
        headerEntries[key] = val;
      });
    }

    const req = https.request(
      parsedUrl,
      {
        method: init?.method ?? "GET",
        headers: headerEntries,
        family: 4,
        timeout: 30_000,
      },
      (res) => {
        const status = res.statusCode ?? 200;
        const location = res.headers.location;
        if (location && status >= 300 && status < 400 && redirectCount < 8) {
          res.resume();
          const nextUrl = new URL(location, parsedUrl).toString();
          resolve(
            ipv4SafeFetch(
              nextUrl,
              { method: init?.method, headers: init?.headers },
              redirectCount + 1,
            ),
          );
          return;
        }

        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const bodyBuffer = Buffer.concat(chunks);
          const responseHeaders = new Headers();
          for (const [key, val] of Object.entries(res.headers)) {
            if (typeof val === "string") responseHeaders.set(key, val);
            else if (Array.isArray(val)) responseHeaders.set(key, val.join(", "));
          }
          resolve(
            new Response(bodyBuffer, {
              status,
              statusText: res.statusMessage ?? "",
              headers: responseHeaders,
            }),
          );
        });
        res.on("error", reject);
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Timeout fetching ${urlString}`));
    });
    req.on("error", reject);
    req.end();
  });
}

type FeatureExtractionPipeline = (
  texts: string[],
  options: { pooling: "mean"; normalize: boolean },
) => Promise<{
  data: Float32Array | number[];
  dims: number[];
}>;

export class LocalTransformersEmbeddingProvider implements EmbeddingProvider {
  private readonly providerName: string;
  private readonly modelName: string;
  private readonly expectedDimensions: number;
  private readonly cacheDir: string;
  private readonly batchSize: number;

  private extractorPromise: Promise<FeatureExtractionPipeline> | null = null;
  private extractorInstance: FeatureExtractionPipeline | null = null;
  private loading = false;
  private lastError: string | null = null;

  constructor(options?: {
    provider?: string;
    modelName?: string;
    dimensions?: number;
    cacheDir?: string;
    batchSize?: number;
  }) {
    this.providerName = options?.provider ?? env.EMBEDDING_PROVIDER;
    this.modelName = options?.modelName ?? env.EMBEDDING_MODEL;
    this.expectedDimensions = options?.dimensions ?? env.EMBEDDING_DIMENSIONS;
    this.cacheDir = options?.cacheDir ?? env.EMBEDDING_CACHE_DIR;
    this.batchSize = options?.batchSize ?? env.EMBEDDING_BATCH_SIZE;
  }

  public getStatus(): EmbeddingProviderStatus {
    return {
      provider: this.providerName,
      modelName: this.modelName,
      dimensions: this.expectedDimensions,
      cacheDir: this.cacheDir,
      initialized: this.extractorInstance !== null,
      loading: this.loading,
      lastError: this.lastError,
    };
  }

  public async ensureReady(): Promise<void> {
    await this.getOrInitializeExtractor();
  }

  private async getOrInitializeExtractor(): Promise<FeatureExtractionPipeline> {
    if (this.extractorInstance) {
      return this.extractorInstance;
    }

    if (!this.extractorPromise) {
      this.loading = true;
      this.lastError = null;
      this.extractorPromise = (async () => {
        try {
          dns.setDefaultResultOrder("ipv4first");
          await fs.mkdir(this.cacheDir, { recursive: true });
          const transformers = await import("@huggingface/transformers");
          transformers.env.cacheDir = this.cacheDir;
          transformers.env.allowLocalModels = true;
          transformers.env.fetch = ipv4SafeFetch as unknown as typeof fetch;

          const extractor = (await transformers.pipeline("feature-extraction", this.modelName, {
            dtype: "q8",
            device: "cpu",
          })) as unknown as FeatureExtractionPipeline;

          this.extractorInstance = extractor;
          return extractor;
        } catch (error) {
          this.extractorPromise = null;
          this.lastError = error instanceof Error ? error.message : String(error);
          throw new Error(
            `Local embedding model '${this.modelName}' failed to initialize: ${this.lastError}`,
          );
        } finally {
          this.loading = false;
        }
      })();
    }

    return this.extractorPromise;
  }

  public async embedTexts(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];

    const extractor = await this.getOrInitializeExtractor();
    const vectors: number[][] = [];

    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      const output = await extractor(batch, { pooling: "mean", normalize: true });
      const dims = output.dims;
      const vectorDim = dims[dims.length - 1] ?? 0;

      if (vectorDim !== this.expectedDimensions) {
        throw new Error(
          `Embedding dimension mismatch: expected ${this.expectedDimensions}, model '${this.modelName}' produced ${vectorDim}`,
        );
      }

      const rawData = output.data;
      for (let row = 0; row < batch.length; row++) {
        const start = row * vectorDim;
        const slice = Array.from(rawData.slice(start, start + vectorDim));
        vectors.push(l2NormalizeVector(slice));
      }
    }

    return vectors;
  }

  public async embedQuery(text: string): Promise<number[]> {
    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error("Query text cannot be empty");
    }
    const [vector] = await this.embedTexts([trimmed]);
    if (!vector) {
      throw new Error("Embedding provider returned empty result for query");
    }
    return vector;
  }
}

let sharedEmbeddingProvider: EmbeddingProvider | null = null;

export function getSharedEmbeddingProvider(): EmbeddingProvider {
  if (!sharedEmbeddingProvider) {
    sharedEmbeddingProvider = new LocalTransformersEmbeddingProvider();
  }
  return sharedEmbeddingProvider;
}
