import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import type {
  ChangePasswordInput,
  LoginInput,
  LogoutPayload,
  PublicUser,
  RegisterInput,
} from "@reposentinel/shared";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../utils/app-error.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import {
  generateOpaqueRefreshToken,
  getRefreshTokenExpiryDate,
  hashRefreshToken,
  signAccessToken,
} from "../../utils/tokens.js";
import type { AuthSessionResult, RequestMetadata } from "./auth.types.js";

// Precomputed valid bcrypt hash used to equalize timing when a login email does not exist.
const DUMMY_PASSWORD_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO6q8G2fM3dQ8fX0sJ4iS1p6J5E4g0F5a";

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedPublicUser = Prisma.UserGetPayload<{
  select: typeof PUBLIC_USER_SELECT;
}>;

function toPublicUser(user: SelectedPublicUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export async function registerUser(
  input: RegisterInput,
  metadata: RequestMetadata,
): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existing) {
    throw new AppError({
      message: "An account with this email already exists",
      statusCode: 409,
      code: "EMAIL_ALREADY_EXISTS",
    });
  }

  const passwordHash = await hashPassword(input.password);
  const rawRefreshToken = generateOpaqueRefreshToken();
  const refreshTokenHash = hashRefreshToken(rawRefreshToken);
  const expiresAt = getRefreshTokenExpiryDate();
  const familyId = crypto.randomUUID();

  try {
    const createdUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name: input.name.trim(),
          passwordHash,
          role: "USER",
        },
        select: {
          ...PUBLIC_USER_SELECT,
          tokenVersion: true,
        },
      });

      await tx.refreshToken.create({
        data: {
          tokenHash: refreshTokenHash,
          familyId,
          userId: user.id,
          expiresAt,
          userAgent: metadata.userAgent,
          ipAddress: metadata.ipAddress,
        },
      });

      return user;
    });

    const accessToken = signAccessToken({
      userId: createdUser.id,
      email: createdUser.email,
      role: createdUser.role,
      tokenVersion: createdUser.tokenVersion,
    });

    return {
      user: toPublicUser(createdUser),
      tokens: {
        accessToken,
        refreshToken: rawRefreshToken,
      },
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError({
        message: "An account with this email already exists",
        statusCode: 409,
        code: "EMAIL_ALREADY_EXISTS",
      });
    }
    throw error;
  }
}

export async function loginUser(
  input: LoginInput,
  metadata: RequestMetadata,
): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      ...PUBLIC_USER_SELECT,
      passwordHash: true,
      isActive: true,
      tokenVersion: true,
    },
  });

  if (!user) {
    await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
    throw new AppError({
      message: "Invalid email or password",
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
    });
  }

  const passwordValid = await verifyPassword(input.password, user.passwordHash);
  if (!passwordValid || !user.isActive) {
    throw new AppError({
      message: "Invalid email or password",
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
    });
  }

  const rawRefreshToken = generateOpaqueRefreshToken();
  const refreshTokenHash = hashRefreshToken(rawRefreshToken);
  const expiresAt = getRefreshTokenExpiryDate();
  const familyId = crypto.randomUUID();

  const updatedUser = await prisma.$transaction(async (tx) => {
    const loggedInUser = await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
      select: {
        ...PUBLIC_USER_SELECT,
        tokenVersion: true,
      },
    });

    await tx.refreshToken.create({
      data: {
        tokenHash: refreshTokenHash,
        familyId,
        userId: user.id,
        expiresAt,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
      },
    });

    return loggedInUser;
  });

  const accessToken = signAccessToken({
    userId: updatedUser.id,
    email: updatedUser.email,
    role: updatedUser.role,
    tokenVersion: updatedUser.tokenVersion,
  });

  return {
    user: toPublicUser(updatedUser),
    tokens: {
      accessToken,
      refreshToken: rawRefreshToken,
    },
  };
}

export async function refreshUserSession(
  rawRefreshToken: string | undefined,
  metadata: RequestMetadata,
): Promise<AuthSessionResult> {
  if (!rawRefreshToken || rawRefreshToken.trim() === "") {
    throw new AppError({
      message: "Refresh token is required",
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  }

  const incomingHash = hashRefreshToken(rawRefreshToken);
  const existingToken = await prisma.refreshToken.findUnique({
    where: { tokenHash: incomingHash },
    include: {
      user: {
        select: {
          ...PUBLIC_USER_SELECT,
          isActive: true,
          tokenVersion: true,
        },
      },
    },
  });

  if (!existingToken) {
    throw new AppError({
      message: "Invalid refresh token",
      statusCode: 401,
      code: "INVALID_REFRESH_TOKEN",
    });
  }

  if (existingToken.revokedAt !== null) {
    // Token reuse indicates potential theft; revoke all active tokens in this token family.
    await prisma.refreshToken.updateMany({
      where: {
        familyId: existingToken.familyId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    throw new AppError({
      message: "Refresh token has already been used or revoked",
      statusCode: 401,
      code: "REFRESH_TOKEN_REUSED",
    });
  }

  const now = new Date();
  if (existingToken.expiresAt <= now) {
    await prisma.refreshToken.updateMany({
      where: { id: existingToken.id, revokedAt: null },
      data: { revokedAt: now },
    });

    throw new AppError({
      message: "Refresh token has expired",
      statusCode: 401,
      code: "REFRESH_TOKEN_EXPIRED",
    });
  }

  if (!existingToken.user.isActive) {
    throw new AppError({
      message: "Account is inactive",
      statusCode: 401,
      code: "SESSION_INVALID",
    });
  }

  const nextRawRefreshToken = generateOpaqueRefreshToken();
  const nextRefreshTokenHash = hashRefreshToken(nextRawRefreshToken);
  const nextExpiresAt = getRefreshTokenExpiryDate();

  await prisma.$transaction(async (tx) => {
    const revoked = await tx.refreshToken.updateMany({
      where: {
        id: existingToken.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        replacedByTokenHash: nextRefreshTokenHash,
      },
    });

    if (revoked.count !== 1) {
      await tx.refreshToken.updateMany({
        where: {
          familyId: existingToken.familyId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      throw new AppError({
        message: "Refresh token has already been used or revoked",
        statusCode: 401,
        code: "REFRESH_TOKEN_REUSED",
      });
    }

    await tx.refreshToken.create({
      data: {
        tokenHash: nextRefreshTokenHash,
        familyId: existingToken.familyId,
        userId: existingToken.user.id,
        expiresAt: nextExpiresAt,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
      },
    });
  });

  const accessToken = signAccessToken({
    userId: existingToken.user.id,
    email: existingToken.user.email,
    role: existingToken.user.role,
    tokenVersion: existingToken.user.tokenVersion,
  });

  return {
    user: toPublicUser(existingToken.user),
    tokens: {
      accessToken,
      refreshToken: nextRawRefreshToken,
    },
  };
}

export async function logoutUserSession(
  rawRefreshToken: string | undefined,
): Promise<LogoutPayload> {
  if (rawRefreshToken && rawRefreshToken.trim() !== "") {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    await prisma.refreshToken.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }

  return { loggedOut: true };
}

export async function getAuthenticatedUserProfile(userId: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: PUBLIC_USER_SELECT,
  });

  if (!user) {
    throw new AppError({
      message: "User not found",
      statusCode: 404,
      code: "USER_NOT_FOUND",
    });
  }

  return toPublicUser(user);
}

export async function changeUserPassword(
  userId: string,
  input: ChangePasswordInput,
  metadata: RequestMetadata,
): Promise<AuthSessionResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      passwordHash: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive) {
    throw new AppError({
      message: "Session is no longer valid",
      statusCode: 401,
      code: "SESSION_INVALID",
    });
  }

  const currentValid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!currentValid) {
    throw new AppError({
      message: "Current password is incorrect",
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
    });
  }

  const newPasswordHash = await hashPassword(input.newPassword);
  const rawRefreshToken = generateOpaqueRefreshToken();
  const refreshTokenHash = hashRefreshToken(rawRefreshToken);
  const expiresAt = getRefreshTokenExpiryDate();
  const familyId = crypto.randomUUID();
  const now = new Date();

  const updatedUser = await prisma.$transaction(async (tx) => {
    const nextUser = await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newPasswordHash,
        passwordChangedAt: now,
        tokenVersion: { increment: 1 },
      },
      select: {
        ...PUBLIC_USER_SELECT,
        tokenVersion: true,
      },
    });

    await tx.refreshToken.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    await tx.refreshToken.create({
      data: {
        tokenHash: refreshTokenHash,
        familyId,
        userId: user.id,
        expiresAt,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
      },
    });

    return nextUser;
  });

  const accessToken = signAccessToken({
    userId: updatedUser.id,
    email: updatedUser.email,
    role: updatedUser.role,
    tokenVersion: updatedUser.tokenVersion,
  });

  return {
    user: toPublicUser(updatedUser),
    tokens: {
      accessToken,
      refreshToken: rawRefreshToken,
    },
  };
}
