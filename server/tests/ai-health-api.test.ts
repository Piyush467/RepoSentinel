import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, env, prisma } from "../src/config/index.js";

describe("AI Provider Health API (/api/v1/ai/health)", () => {
  const app = createApp();

  beforeAll(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
    await disconnectDatabase();
  });

  it("requires authentication and returns sanitized provider health without leaking secrets", async () => {
    const unauth = await request(app).get("/api/v1/ai/health");
    expect(unauth.status).toBe(401);

    const reg = await request(app).post("/api/v1/auth/register").send({
      name: "AI Health Tester",
      email: "ai-health-tester@example.com",
      password: "StrongPassword123",
    });
    expect(reg.status).toBe(201);
    const rawCookies = reg.headers["set-cookie"];
    const cookies = Array.isArray(rawCookies) ? rawCookies : [rawCookies!];

    const res = await request(app).get("/api/v1/ai/health").set("Cookie", cookies);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("success");
    expect(res.body.data.primaryProvider).toBe(env.AI_PRIMARY_PROVIDER);
    expect(res.body.data.fallbackProvider).toBe(env.AI_FALLBACK_PROVIDER);
    expect(Array.isArray(res.body.data.providers)).toBe(true);
    expect(res.body.data.providers).toHaveLength(2);

    const serialized = JSON.stringify(res.body);
    if (env.GEMINI_API_KEY) {
      expect(serialized).not.toContain(env.GEMINI_API_KEY);
    }
    expect(serialized).not.toContain("stack");
    expect(serialized).not.toContain("http://localhost:11434");
  });
});
