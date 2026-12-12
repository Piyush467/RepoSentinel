import type { PublicUser } from "@reposentinel/shared";

export interface AuthenticatedUser extends PublicUser {
  isActive: boolean;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
