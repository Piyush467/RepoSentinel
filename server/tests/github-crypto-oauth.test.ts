import crypto from "node:crypto";
import { githubOAuthStartBodySchema } from "@reposentinel/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectDatabase, prisma } from "../src/config/index.js";
import {
  assertSafeGitHubUrl,
  completeGitHubOAuthCallback,
  createGitHubAppJwt,
  decryptGitHubSecret,
  disconnectGitHubAccountForUser,
  encryptGitHubSecret,
  getDecryptedUserAccessToken,
  githubRequestJson,
  redactGitHubSecrets,
  startGitHubOAuthForUser,
} from "../src/services/github/index.js";

describe("Part 11 GitHub Security, Token Crypto, OAuth & HTTP Client", () => {
  const ts = Date.now();
  const userAEmail = `p11-oauth-a-${ts}@example.com`;
  const userBEmail = `p11-oauth-b-${ts}@example.com`;
  let userAId = "";
  let userBId = "";

  const syntheticOAuthToken = `${["gho", "syntheticTestAccessToken1234567890"].join("_")}`;
  const syntheticRefreshToken = `${["ghr", "syntheticTestRefreshToken1234567890"].join("_")}`;

  beforeAll(async () => {
    const userA = await prisma.user.create({
      data: { email: userAEmail, name: "OAuth User A", passwordHash: "hash" },
    });
    const userB = await prisma.user.create({
      data: { email: userBEmail, name: "OAuth User B", passwordHash: "hash" },
    });
    userAId = userA.id;
    userBId = userB.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
    await disconnectDatabase();
  });

  it("encrypts and decrypts GitHub secrets with AES-256-GCM, key rotation, and AAD binding", () => {
    const encrypted = encryptGitHubSecret(syntheticOAuthToken, "github-token:user-1");
    expect(encrypted.ciphertext).not.toContain("syntheticTestAccessToken");
    expect(encrypted.keyVersion).toBe(2);

    const decrypted = decryptGitHubSecret(encrypted, "github-token:user-1");
    expect(decrypted).toBe(syntheticOAuthToken);

    // Wrong owner AAD must fail authentication tag verification
    expect(() => decryptGitHubSecret(encrypted, "github-token:user-2")).toThrow();

    // Previous key version v1 must still decrypt seamlessly during key rotation
    const v1Key = Buffer.from(
      "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
      "hex",
    );
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", v1Key, iv);
    cipher.setAAD(Buffer.from("github-token:user-1", "utf8"));
    const legacyCipher = Buffer.concat([
      cipher.update(syntheticOAuthToken, "utf8"),
      cipher.final(),
    ]);
    const legacyDecrypted = decryptGitHubSecret(
      {
        ciphertext: legacyCipher.toString("base64"),
        iv: iv.toString("base64"),
        authTag: cipher.getAuthTag().toString("base64"),
        keyVersion: 1,
      },
      "github-token:user-1",
    );
    expect(legacyDecrypted).toBe(syntheticOAuthToken);
  });

  it("redacts GitHub tokens and bearer credentials from logs and strings", () => {
    const raw = `Authorization: Bearer supersecretvalue12345 token=${syntheticOAuthToken}`;
    const cleaned = redactGitHubSecrets(raw);
    expect(cleaned).not.toContain(syntheticOAuthToken);
    expect(cleaned).not.toContain("supersecretvalue12345");
    expect(cleaned).toContain("[REDACTED_GITHUB_TOKEN]");
    expect(cleaned).toContain("Bearer [REDACTED]");
  });

  it("signs verifiable RS256 JWTs for GitHub App authentication", () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const jwt = createGitHubAppJwt({ appId: "12345", privateKey: pem, nowSeconds: 1_700_000_000 });
    const parts = jwt.split(".");
    expect(parts).toHaveLength(3);

    const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as {
      iss: string;
      iat: number;
      exp: number;
    };
    expect(payload.iss).toBe("12345");
    expect(payload.exp - payload.iat).toBe(600);

    const verified = crypto.verify(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
      publicKey,
      Buffer.from(parts[2]!, "base64url"),
    );
    expect(verified).toBe(true);
  });

  it("enforces OAuth state & PKCE validation, rejects cross-user/replay callbacks, and clears tokens on disconnect", async () => {
    const { authorizeUrl } = await startGitHubOAuthForUser(userAId, "/repositories");
    const parsedUrl = new URL(authorizeUrl);
    const state = parsedUrl.searchParams.get("state")!;
    expect(state.length).toBeGreaterThan(20);
    expect(parsedUrl.searchParams.get("code_challenge_method")).toBe("S256");

    const mockFetch: typeof fetch = async (input) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://github.com/login/oauth/access_token") {
        return new Response(
          JSON.stringify({
            access_token: syntheticOAuthToken,
            refresh_token: syntheticRefreshToken,
            scope: "read:user",
            expires_in: 28800,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://api.github.com/user") {
        return new Response(JSON.stringify({ id: 987654, login: "octo-dev", name: "Octo Dev" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "https://api.github.com/user/installations") {
        return new Response(
          JSON.stringify({
            total_count: 1,
            installations: [
              {
                id: 55501,
                account: { id: 987654, login: "octo-dev", type: "User" },
                target_type: "User",
                repository_selection: "selected",
                permissions: { contents: "read", pull_requests: "write" },
                events: ["pull_request"],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    // Wrong user cannot hijack another user's OAuth state
    await expect(
      completeGitHubOAuthCallback(userBId, { code: "code-1", state }, { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({ code: "GITHUB_OAUTH_STATE_INVALID" });

    // Valid callback succeeds and stores encrypted ciphertext (never plaintext)
    const completed = await completeGitHubOAuthCallback(
      userAId,
      { code: "code-1", state },
      { fetchImpl: mockFetch },
    );
    expect(completed.connection.githubLogin).toBe("octo-dev");
    expect(completed.redirectPath).toBe("/repositories");

    const dbConn = await prisma.gitHubConnection.findFirstOrThrow({ where: { userId: userAId } });
    expect(dbConn.accessTokenCiphertext).toBeTruthy();
    expect(dbConn.accessTokenCiphertext).not.toContain(syntheticOAuthToken);

    // State replay must be rejected
    await expect(
      completeGitHubOAuthCallback(userAId, { code: "code-1", state }, { fetchImpl: mockFetch }),
    ).rejects.toMatchObject({ code: "GITHUB_OAUTH_STATE_EXPIRED" });

    // Disconnect wipes encrypted credentials
    const disconnected = await disconnectGitHubAccountForUser(userAId);
    expect(disconnected.disconnected).toBe(true);
    const afterDisconnect = await prisma.gitHubConnection.findUniqueOrThrow({
      where: { id: dbConn.id },
    });
    expect(afterDisconnect.status).toBe("DISCONNECTED");
    expect(afterDisconnect.accessTokenCiphertext).toBeNull();
  });

  it("blocks non-allowlisted hosts/protocols (SSRF) and handles transient retries & rate limits", async () => {
    expect(() => assertSafeGitHubUrl("http://api.github.com/user")).toThrow();
    expect(() => assertSafeGitHubUrl("https://evil.example.com/user")).toThrow();
    expect(() => assertSafeGitHubUrl("https://user:pass@api.github.com/user")).toThrow();

    let attempts = 0;
    const retryFetch: typeof fetch = async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(JSON.stringify({ message: "Temporary 503" }), { status: 503 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const res = await githubRequestJson<{ ok: boolean }>("https://api.github.com/zen", {
      fetchImpl: retryFetch,
      retryDelayMs: async () => undefined,
    });
    expect(attempts).toBe(2);
    expect(res.data.ok).toBe(true);

    // Non-transient 401 should NOT retry
    let authAttempts = 0;
    const authFailFetch: typeof fetch = async () => {
      authAttempts += 1;
      return new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 });
    };
    await expect(
      githubRequestJson("https://api.github.com/user", {
        fetchImpl: authFailFetch,
        retryDelayMs: async () => undefined,
      }),
    ).rejects.toMatchObject({ code: "GITHUB_UNAUTHORIZED" });
    expect(authAttempts).toBe(1);

    // Rate limit 429 exhausts retries cleanly
    const rateLimitFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 429,
        headers: { "retry-after": "0" },
      });
    await expect(
      githubRequestJson("https://api.github.com/user", {
        fetchImpl: rateLimitFetch,
        maxRetries: 1,
        retryDelayMs: async () => undefined,
      }),
    ).rejects.toMatchObject({ code: "GITHUB_RATE_LIMIT_EXCEEDED" });
  });

  it("refreshes expiring OAuth user tokens automatically, surfaces OAuth HTTP 200 errors, and blocks open redirects", async () => {
    expect(githubOAuthStartBodySchema.safeParse({ redirectPath: "//evil.com" }).success).toBe(
      false,
    );
    expect(githubOAuthStartBodySchema.safeParse({ redirectPath: "/\\evil.com" }).success).toBe(
      false,
    );
    expect(githubOAuthStartBodySchema.safeParse({ redirectPath: "/settings" }).success).toBe(true);

    // HTTP 200 OAuth error payload should surface descriptive message
    const { authorizeUrl } = await startGitHubOAuthForUser(userBId, "/settings");
    const badCodeState = new URL(authorizeUrl).searchParams.get("state")!;
    await expect(
      completeGitHubOAuthCallback(
        userBId,
        { code: "expired-code", state: badCodeState },
        {
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                error: "bad_verification_code",
                error_description: "The code passed is incorrect or expired.",
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
        },
      ),
    ).rejects.toMatchObject({
      code: "GITHUB_OAUTH_EXCHANGE_FAILED",
      message: "The code passed is incorrect or expired.",
    });

    // Near-expiry user token triggers refresh_token grant and rotates encrypted ciphertext
    const encOld = encryptGitHubSecret(syntheticOAuthToken, `github-token:${userBId}`);
    const encRefresh = encryptGitHubSecret(syntheticRefreshToken, `github-token:${userBId}`);
    const refreshedToken = `${["ghu", "refreshedSyntheticToken123456"].join("_")}`;

    await prisma.gitHubConnection.create({
      data: {
        userId: userBId,
        githubUserId: `gh-refresh-${ts}`,
        githubLogin: "refresh-user",
        status: "ACTIVE",
        scopes: ["read:user"],
        accessTokenCiphertext: encOld.ciphertext,
        accessTokenIv: encOld.iv,
        accessTokenAuthTag: encOld.authTag,
        refreshTokenCiphertext: encRefresh.ciphertext,
        refreshTokenIv: encRefresh.iv,
        refreshTokenAuthTag: encRefresh.authTag,
        tokenKeyVersion: encOld.keyVersion,
        tokenExpiresAt: new Date(Date.now() - 60_000),
      },
    });

    const refreshed = await getDecryptedUserAccessToken(userBId, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            access_token: refreshedToken,
            refresh_token: `${["ghr", "rotatedSyntheticRefresh999"].join("_")}`,
            expires_in: 28800,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });

    expect(refreshed.token).toBe(refreshedToken);
    const updatedRow = await prisma.gitHubConnection.findFirstOrThrow({
      where: { userId: userBId, status: "ACTIVE" },
    });
    expect(updatedRow.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 60_000);
  });
});
