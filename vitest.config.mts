import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts"],
    env: {
      CLERK_JWT_ISSUER_DOMAIN: "https://test.clerk.accounts.dev",
      ADMIN_EMAILS: "admin@example.com",
      N8N_SIGNING_SECRET: "test-secret",
    },
  },
});
