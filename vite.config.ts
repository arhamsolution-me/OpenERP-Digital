import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
  define: {
    __ERP_TEST__: JSON.stringify(
      mode === "test" && process.env.NTH_TEST === "1",
    ),
  },
  plugins: [
    react(),
    {
      name: "isolated-contract-tests",
      async configureServer(server) {
        if (mode === "test" && process.env.NTH_TEST === "1") {
          const { testApi } = await import("./scripts/test-api");
          server.middlewares.use("/__test-api", testApi);
        }
      },
    },
  ],
  server: {
    headers: {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "X-Frame-Options": "DENY",
    },
    host: "127.0.0.1",
    fs: {
      deny: [
        ".env",
        ".env.*",
        "**/.local/**",
        "**/scripts/**",
        "**/*.log",
        "**/supabase/**",
        "**/*.ps1",
        "**/*.dump",
        "**/.git/**",
        "*.{crt,pem}",
      ],
    },
  },
}));
