import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["extension/generate-icons.js"],
    rules: {
      // This standalone Node utility is intentionally CommonJS so it runs
      // without changing the extension package/module format.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".stryker-tmp/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "src-tauri/resources/**",
    "src-tauri/target/**",
    // Separate nested landing repository; it has its own lint/build gates.
    "landing/**",
    // Prisma client generated — not maintained source (narrow exclusion).
    "app/generated/**",
  ]),
]);

export default eslintConfig;
