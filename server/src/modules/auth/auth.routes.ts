import { Router } from "express";
import {
  authenticate,
  createAuthRateLimiter,
  validateBody,
  type AuthRateLimitOptions,
} from "../../middleware/index.js";
import {
  changePasswordHandler,
  loginHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  registerHandler,
} from "./auth.controller.js";
import { changePasswordSchema, loginSchema, registerSchema } from "./auth.validation.js";

export function createAuthRouter(rateLimitOptions?: AuthRateLimitOptions): Router {
  const router = Router();
  const authLimiter = createAuthRateLimiter(rateLimitOptions);

  router.post("/register", authLimiter, validateBody(registerSchema), registerHandler);
  router.post("/login", authLimiter, validateBody(loginSchema), loginHandler);
  router.post("/refresh", refreshHandler);
  router.post("/logout", logoutHandler);
  router.get("/me", authenticate, meHandler);
  router.post(
    "/change-password",
    authenticate,
    validateBody(changePasswordSchema),
    changePasswordHandler,
  );

  return router;
}
