import crypto from "node:crypto";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, prisma } from "../src/config/index.js";
import { authenticate, errorHandler, requireRole } from "../src/middleware/index.js";
import { ACCESS_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_NAME } from "../src/utils/cookies.js";
import { hashRefreshToken } from "../src/utils/tokens.js";

function extractCookieMap(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!setCookieHeader) {
    return cookies;
  }

  const lines = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const line of lines) {
    const [pair] = line.split(";");
    if (!pair) continue;
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex).trim();
    const value = pair.slice(eqIndex + 1).trim();
    cookies[name] = value;
  }

  return cookies;
}

function getSetCookieLines(setCookieHeader: string[] | string | undefined): string[] {
  if (!setCookieHeader) return [];
  return Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
}

describe("Authentication & Platform Backend Integration", () => {
  const app = createApp();

  beforeAll(() => {
    if (!process.env.DATABASE_URL?.includes("reposentinel_test")) {
      throw new Error(
        `Refusing to run destructive test cleanup against non-test database: ${process.env.DATABASE_URL}`,
      );
    }
  });

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.repository.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.repository.deleteMany();
    await prisma.user.deleteMany();
    await disconnectDatabase();
  });

  it("returns 200 and database connected status on GET /api/v1/health", async () => {
    const response = await request(app).get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("success");
    expect(response.body.data.status).toBe("ok");
    expect(response.body.data.services.database).toBe("connected");
  });

  it("registers a new user with hashed password, HTTP-only cookies, normalized email, and no secrets in response or logs", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const rawPassword = "StrongPassword123";

    const response = await request(app).post("/api/v1/auth/register").send({
      name: "Ada Lovelace",
      email: "  Ada.Lovelace@Example.COM ",
      password: rawPassword,
    });

    expect(response.status).toBe(201);
    expect(response.body.status).toBe("success");
    expect(response.body.data.user).toMatchObject({
      email: "ada.lovelace@example.com",
      name: "Ada Lovelace",
      role: "USER",
    });
    expect(response.body.data.user.passwordHash).toBeUndefined();
    expect(response.body.data.user.tokenVersion).toBeUndefined();
    expect(response.body.data.accessToken).toBeUndefined();
    expect(response.body.data.refreshToken).toBeUndefined();

    const cookieLines = getSetCookieLines(response.headers["set-cookie"]);
    const accessLine = cookieLines.find((line) => line.startsWith(`${ACCESS_TOKEN_COOKIE_NAME}=`));
    const refreshLine = cookieLines.find((line) =>
      line.startsWith(`${REFRESH_TOKEN_COOKIE_NAME}=`),
    );

    expect(accessLine).toBeDefined();
    expect(accessLine).toContain("HttpOnly");
    expect(accessLine).toContain("SameSite=Lax");
    expect(accessLine).toContain("Path=/");

    expect(refreshLine).toBeDefined();
    expect(refreshLine).toContain("HttpOnly");
    expect(refreshLine).toContain("SameSite=Lax");
    expect(refreshLine).toContain("Path=/api/v1/auth");

    const cookies = extractCookieMap(response.headers["set-cookie"]);
    const rawRefreshToken = cookies[REFRESH_TOKEN_COOKIE_NAME]!;
    const rawAccessToken = cookies[ACCESS_TOKEN_COOKIE_NAME]!;

    const dbUser = await prisma.user.findUnique({
      where: { email: "ada.lovelace@example.com" },
      include: { refreshTokens: true },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser!.passwordHash).not.toBe(rawPassword);
    expect(dbUser!.passwordHash.startsWith("$2")).toBe(true);
    expect(dbUser!.refreshTokens).toHaveLength(1);
    expect(dbUser!.refreshTokens[0]!.tokenHash).not.toBe(rawRefreshToken);
    expect(dbUser!.refreshTokens[0]!.tokenHash).toBe(hashRefreshToken(rawRefreshToken));

    const loggedOutput = infoSpy.mock.calls.flat().join(" ");
    expect(loggedOutput).not.toContain(rawPassword);
    expect(loggedOutput).not.toContain(rawAccessToken);
    expect(loggedOutput).not.toContain(rawRefreshToken);
    infoSpy.mockRestore();
  });

  it("rejects duplicate email registration regardless of casing or whitespace", async () => {
    await request(app).post("/api/v1/auth/register").send({
      name: "First User",
      email: "duplicate@example.com",
      password: "Password123",
    });

    const duplicateResponse = await request(app).post("/api/v1/auth/register").send({
      name: "Second User",
      email: "  DUPLICATE@example.com ",
      password: "Password123",
    });

    expect(duplicateResponse.status).toBe(409);
    expect(duplicateResponse.body.status).toBe("error");
    expect(duplicateResponse.body.code).toBe("EMAIL_ALREADY_EXISTS");
  });

  it("logs in a registered user and returns identical generic error for invalid password or unknown email", async () => {
    await request(app).post("/api/v1/auth/register").send({
      name: "Grace Hopper",
      email: "grace@example.com",
      password: "Password123",
    });

    const loginOk = await request(app).post("/api/v1/auth/login").send({
      email: "GRACE@example.com",
      password: "Password123",
    });

    expect(loginOk.status).toBe(200);
    expect(loginOk.body.data.user.email).toBe("grace@example.com");
    expect(loginOk.body.data.user.lastLoginAt).not.toBeNull();
    const cookies = extractCookieMap(loginOk.headers["set-cookie"]);
    expect(cookies[ACCESS_TOKEN_COOKIE_NAME]).toBeDefined();
    expect(cookies[REFRESH_TOKEN_COOKIE_NAME]).toBeDefined();

    const wrongPassword = await request(app).post("/api/v1/auth/login").send({
      email: "grace@example.com",
      password: "WrongPassword123",
    });
    const unknownEmail = await request(app).post("/api/v1/auth/login").send({
      email: "nobody@example.com",
      password: "WrongPassword123",
    });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.code).toBe("INVALID_CREDENTIALS");
    expect(unknownEmail.body.code).toBe("INVALID_CREDENTIALS");
    expect(wrongPassword.body.message).toBe("Invalid email or password");
    expect(unknownEmail.body.message).toBe("Invalid email or password");
  });

  it("protects /api/v1/auth/me when unauthenticated and returns current user when authenticated", async () => {
    const unauth = await request(app).get("/api/v1/auth/me");
    expect(unauth.status).toBe(401);
    expect(unauth.body.code).toBe("UNAUTHENTICATED");

    const tampered = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=invalid.jwt.token`]);
    expect(tampered.status).toBe(401);
    expect(tampered.body.code).toBe("INVALID_ACCESS_TOKEN");

    const reg = await request(app).post("/api/v1/auth/register").send({
      name: "Linus Torvalds",
      email: "linus@example.com",
      password: "Password123",
    });
    const cookies = extractCookieMap(reg.headers["set-cookie"]);

    const meRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=${cookies[ACCESS_TOKEN_COOKIE_NAME]}`]);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe("linus@example.com");
    expect(meRes.body.data.user.passwordHash).toBeUndefined();
  });

  it("rotates refresh tokens and revokes the entire token family if a revoked token is reused", async () => {
    const agent = request.agent(app);

    const reg = await agent.post("/api/v1/auth/register").send({
      name: "Margaret Hamilton",
      email: "margaret@example.com",
      password: "Password123",
    });
    const firstCookies = extractCookieMap(reg.headers["set-cookie"]);
    const firstRefreshToken = firstCookies[REFRESH_TOKEN_COOKIE_NAME]!;

    const refreshRes = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`${REFRESH_TOKEN_COOKIE_NAME}=${firstRefreshToken}`]);

    expect(refreshRes.status).toBe(200);
    const secondCookies = extractCookieMap(refreshRes.headers["set-cookie"]);
    const secondRefreshToken = secondCookies[REFRESH_TOKEN_COOKIE_NAME]!;
    expect(secondRefreshToken).toBeDefined();
    expect(secondRefreshToken).not.toBe(firstRefreshToken);

    const oldTokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(firstRefreshToken) },
    });
    expect(oldTokenRecord?.revokedAt).not.toBeNull();
    expect(oldTokenRecord?.replacedByTokenHash).toBe(hashRefreshToken(secondRefreshToken));

    // Reusing the old revoked refresh token must fail and revoke the whole family
    const reuseRes = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`${REFRESH_TOKEN_COOKIE_NAME}=${firstRefreshToken}`]);
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.code).toBe("REFRESH_TOKEN_REUSED");

    // The descendant token in the same family must now also be revoked
    const descendantRes = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`${REFRESH_TOKEN_COOKIE_NAME}=${secondRefreshToken}`]);
    expect(descendantRes.status).toBe(401);
    expect(descendantRes.body.code).toBe("REFRESH_TOKEN_REUSED");
  });

  it("revokes refresh token and clears cookies on logout", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      name: "Ken Thompson",
      email: "ken@example.com",
      password: "Password123",
    });
    const cookies = extractCookieMap(reg.headers["set-cookie"]);
    const refreshToken = cookies[REFRESH_TOKEN_COOKIE_NAME]!;

    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set("Cookie", [
        `${ACCESS_TOKEN_COOKIE_NAME}=${cookies[ACCESS_TOKEN_COOKIE_NAME]}`,
        `${REFRESH_TOKEN_COOKIE_NAME}=${refreshToken}`,
      ]);

    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.data.loggedOut).toBe(true);

    const clearedCookies = extractCookieMap(logoutRes.headers["set-cookie"]);
    expect(clearedCookies[ACCESS_TOKEN_COOKIE_NAME]).toBe("");
    expect(clearedCookies[REFRESH_TOKEN_COOKIE_NAME]).toBe("");

    const dbToken = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(refreshToken) },
    });
    expect(dbToken?.revokedAt).not.toBeNull();

    const refreshAfterLogout = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`${REFRESH_TOKEN_COOKIE_NAME}=${refreshToken}`]);
    expect(refreshAfterLogout.status).toBe(401);
  });

  it("changes password, invalidates old password, old access token, and old refresh tokens", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      name: "Barbara Liskov",
      email: "barbara@example.com",
      password: "OldPassword123",
    });
    const oldCookies = extractCookieMap(reg.headers["set-cookie"]);
    const oldAccess = oldCookies[ACCESS_TOKEN_COOKIE_NAME]!;
    const oldRefresh = oldCookies[REFRESH_TOKEN_COOKIE_NAME]!;

    const wrongCurrent = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=${oldAccess}`])
      .send({
        currentPassword: "WrongPassword123",
        newPassword: "NewPassword456",
        confirmPassword: "NewPassword456",
      });
    expect(wrongCurrent.status).toBe(401);

    const changeRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=${oldAccess}`])
      .send({
        currentPassword: "OldPassword123",
        newPassword: "NewPassword456",
        confirmPassword: "NewPassword456",
      });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.passwordChanged).toBe(true);

    const newCookies = extractCookieMap(changeRes.headers["set-cookie"]);
    expect(newCookies[ACCESS_TOKEN_COOKIE_NAME]).toBeDefined();
    expect(newCookies[REFRESH_TOKEN_COOKIE_NAME]).toBeDefined();

    // Old access token is rejected due to incremented tokenVersion
    const oldMeRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=${oldAccess}`]);
    expect(oldMeRes.status).toBe(401);

    // Old refresh token is revoked
    const oldRefreshRes = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`${REFRESH_TOKEN_COOKIE_NAME}=${oldRefresh}`]);
    expect(oldRefreshRes.status).toBe(401);

    // New access token works
    const newMeRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=${newCookies[ACCESS_TOKEN_COOKIE_NAME]}`]);
    expect(newMeRes.status).toBe(200);

    // Old password no longer logs in; new password logs in
    const oldLogin = await request(app).post("/api/v1/auth/login").send({
      email: "barbara@example.com",
      password: "OldPassword123",
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post("/api/v1/auth/login").send({
      email: "barbara@example.com",
      password: "NewPassword456",
    });
    expect(newLogin.status).toBe(200);
  });

  it("enforces role-based access control via requireRole middleware", async () => {
    const rbacApp = express();
    rbacApp.use(express.json());
    rbacApp.use((req, _res, next) => {
      // Delegate cookie parsing cleanly via standard header for isolated middleware check
      const cookieHeader = req.headers.cookie;
      if (cookieHeader) {
        const parsed: Record<string, string> = {};
        for (const part of cookieHeader.split(";")) {
          const [k, v] = part.trim().split("=");
          if (k && v) parsed[k] = v;
        }
        req.cookies = parsed;
      }
      next();
    });
    rbacApp.get("/admin-only", authenticate, requireRole("ADMIN"), (_req, res) => {
      res.status(200).json({ status: "success", ok: true });
    });
    rbacApp.use(errorHandler);

    const regUser = await request(app).post("/api/v1/auth/register").send({
      name: "Standard User",
      email: "user@example.com",
      password: "Password123",
    });
    const userCookies = extractCookieMap(regUser.headers["set-cookie"]);

    const forbidden = await request(rbacApp)
      .get("/admin-only")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=${userCookies[ACCESS_TOKEN_COOKIE_NAME]}`]);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.code).toBe("FORBIDDEN");

    await prisma.user.update({
      where: { email: "user@example.com" },
      data: { role: "ADMIN" },
    });
    const loginAdmin = await request(app).post("/api/v1/auth/login").send({
      email: "user@example.com",
      password: "Password123",
    });
    const adminCookies = extractCookieMap(loginAdmin.headers["set-cookie"]);

    const allowed = await request(rbacApp)
      .get("/admin-only")
      .set("Cookie", [`${ACCESS_TOKEN_COOKIE_NAME}=${adminCookies[ACCESS_TOKEN_COOKIE_NAME]}`]);
    expect(allowed.status).toBe(200);
    expect(allowed.body.ok).toBe(true);
  });

  it("sets strict CORS credentials headers for allowed CLIENT_URL and omits for disallowed origins", async () => {
    const allowedOrigin = await request(app)
      .options("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("Access-Control-Request-Method", "POST");

    expect(allowedOrigin.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(allowedOrigin.headers["access-control-allow-credentials"]).toBe("true");

    const disallowedOrigin = await request(app)
      .options("/api/v1/auth/login")
      .set("Origin", "https://evil.example.com")
      .set("Access-Control-Request-Method", "POST");

    expect(disallowedOrigin.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("rate-limits excessive login attempts with HTTP 429", async () => {
    const rateLimitedApp = createApp({
      authRateLimitOptions: { windowMs: 60_000, max: 3 },
    });

    const uniqueEmail = `ratelimit-${crypto.randomUUID()}@example.com`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await request(rateLimitedApp).post("/api/v1/auth/login").send({
        email: uniqueEmail,
        password: "Password123",
      });
      expect(res.status).toBe(401);
    }

    const blocked = await request(rateLimitedApp).post("/api/v1/auth/login").send({
      email: uniqueEmail,
      password: "Password123",
    });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
