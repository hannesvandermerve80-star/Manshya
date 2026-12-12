/**
 * Where this deployment runs. On Figma Make hosting the platform injects FIGMA_* variables and supplies the database,
 * storage and admin sign-in (Figma SSO). Anywhere else (Railway, Docker, local) the app is standalone: a local SQLite
 * file, and admins sign in with email and password.
 */
export const isFigmaHosted = () => Boolean(
  process.env.FIGMA_EID ||
    process.env.FIGMA_CONTENT_API_ACCESS_KEY ||
    process.env.FIGMA_CONTENT_API_CONTENT_SYSTEM_ID ||
    process.env.FIGMA_PROJECT_ID,
)
