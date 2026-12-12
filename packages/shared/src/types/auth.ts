export type UserRole = "USER" | "ADMIN";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUserPayload {
  user: PublicUser;
}

export interface LogoutPayload {
  loggedOut: boolean;
}

export interface ChangePasswordPayload {
  passwordChanged: boolean;
}
