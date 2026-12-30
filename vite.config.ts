import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const basePath = process.env.VITE_BASE_PATH || "/";
const contactCfg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "src/config/public-contact.json"), "utf8")
) as { corrections_email: string; allowed_corrections_emails?: string[] };
const allowedEmails = new Set(
  (contactCfg.allowed_corrections_emails || [contactCfg.corrections_email]).map((e) => e.toLowerCase())
);
const requestedEmail = (process.env.VITE_CORRECTIONS_EMAIL || process.env.LOGALAB_CORRECTIONS_EMAIL || "")
  .trim()
  .toLowerCase();
const activeCorrectionsEmail = requestedEmail || contactCfg.corrections_email.toLowerCase();
if (!allowedEmails.has(activeCorrectionsEmail)) {
  throw new Error(`Unapproved VITE_CORRECTIONS_EMAIL configured: ${activeCorrectionsEmail}`);
}

export default defineConfig({
  base: basePath.endsWith("/") ? basePath : `${basePath}/`,
  plugins: [react()],
  define: {
    __LOGALAB_CORRECTIONS_EMAIL__: JSON.stringify(activeCorrectionsEmail),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2020",
    assetsInlineLimit: 4096,
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
});
