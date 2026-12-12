import type { PublicUser } from "@reposentinel/shared";

export interface RequestMetadata {
  userAgent?: string;
  ipAddress?: string;
}

export interface IssuedTokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface AuthSessionResult {
  user: PublicUser;
  tokens: IssuedTokenPair;
}
