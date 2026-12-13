import crypto from "node:crypto";
import { env } from "../../config/env.js";

export function verifyGitHubWebhookSignature(params: {
  rawBody: Buffer;
  signatureHeader: string | undefined;
  secret?: string;
}): { valid: boolean; reason?: string } {
  const secret = params.secret ?? env.GITHUB_WEBHOOK_SECRET;
  if (!secret) {
    return { valid: false, reason: "Webhook secret is not configured on the server" };
  }

  const header = params.signatureHeader?.trim();
  if (!header || !header.startsWith("sha256=")) {
    return { valid: false, reason: "Missing or unsupported X-Hub-Signature-256 header" };
  }

  const providedHex = header.slice("sha256=".length);
  if (!/^[0-9a-fA-F]{64}$/.test(providedHex)) {
    return { valid: false, reason: "Malformed SHA-256 webhook signature digest" };
  }

  const expectedDigest = crypto.createHmac("sha256", secret).update(params.rawBody).digest();
  const providedDigest = Buffer.from(providedHex, "hex");

  if (expectedDigest.length !== providedDigest.length) {
    return { valid: false, reason: "Signature digest length mismatch" };
  }

  const match = crypto.timingSafeEqual(expectedDigest, providedDigest);
  return match ? { valid: true } : { valid: false, reason: "Signature mismatch" };
}
