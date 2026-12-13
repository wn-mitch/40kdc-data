import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { buildSha, dataPackageVersion } from "../_shared/build-stamp.js";
import { pwaPlugin } from "../_shared/pwa-config.js";

// Read this app's version straight from package.json (fs, not a JSON import, to
// stay agnostic to Node's import-assertion syntax). Exposed to the app as the
// compile-time constant `__APP_VERSION__`.
const APP_VERSION: string = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
).version;

/**
 * The 40kdc-data package's barrel re-exports schema-loader and validate, which
 * touch `node:fs`/`node:url` at module-load time. This widget never calls them,
 * but Rollup still has to resolve the imports. Stub them out for the browser
 * bundle. (Lifted from examples/mission-matrix.)
 */
function stubNodeOnlyModules(): Plugin {
  const stubbed = ["node:fs", "node:fs/promises", "node:path", "node:url"];
  return {
    name: "teams-planner:stub-node-only-modules",
    enforce: "pre",
    resolveId(id) {
      // Real polyfill: ListForge URLs are gzipped — route node:zlib's
      // gunzipSync through fflate for browser builds.
      if (id === "node:zlib") return "\0tp-stub:node:zlib";
      if (stubbed.includes(id)) return "\0tp-stub:" + id;
      // Also stub the schema-loader + validate modules from the 40kdc-data
      // package — they pull in fs/path at top level and are useless in the
      // browser. Match by name but only when reached via the package (either
      // through the workspace symlink or directly through tools/dist).
      const isPackageNodeOnly =
        (id.endsWith("/schema-loader.js") ||
          (id.endsWith("/validate.js") && !id.includes("node_modules/svelte/")) ||
          id.endsWith("/bundle-schemas.js")) &&
        (id.includes("/tools/dist/") ||
          id.includes("/@alpaca-software/40kdc-data/"));
      if (isPackageNodeOnly) return "\0tp-stub:empty";
      return null;
    },
    load(id) {
      if (id === "\0tp-stub:node:zlib") {
        return `
          import { gunzipSync as fflateGunzip } from "fflate";
          export const gunzipSync = (buf) => fflateGunzip(new Uint8Array(buf));
        `;
      }
      if (!id.startsWith("\0tp-stub:")) return null;
      // A minimal CommonJS-style stub that returns undefined for any property.
      return `
        const handler = { get: () => () => { throw new Error("Node-only module not available in browser"); } };
        export default new Proxy({}, handler);
        export const fileURLToPath = (u) => String(u);
        export const URL = globalThis.URL;
        export const dirname = (p) => p.replace(/\\/[^/]*$/, "");
        export const resolve = (...parts) => parts.join("/");
        export const join = (...parts) => parts.join("/");
        export const readFileSync = () => "";
        export const existsSync = () => false;
        export const readdirSync = () => [];
        export const statSync = () => ({ isFile: () => false, isDirectory: () => false });
        export const lstatSync = statSync;
        export const writeFileSync = () => {};
        export const mkdtempSync = () => "";
        export const mkdirSync = () => "";
        export const rmSync = () => {};
        export const tmpdir = () => "";
        export const createValidator = () => { throw new Error("createValidator is not available in the browser"); };
        export const findSchemaFiles = () => [];
        export const listSchemaIds = () => [];
        export const SCHEMAS_ROOT = "";
      `;
    },
  };
}

export default defineConfig({
  plugins: [
    stubNodeOnlyModules(),
    tailwindcss(),
    svelte(),
    // PWA bindings (shared config; see examples/_shared/pwa-config.ts).
    pwaPlugin({
      name: "Teams Planner",
      description: "40kdc team Force Disposition coverage planner — 11e",
      // The pairing cards mask these in by URL; precache them so the mat
      // renders offline at a venue.
      includeAssets: ["faction-icons/*.svg"],
    }),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    // Footer staleness stamp: bundled dataset version + build commit.
    __DATA_VERSION__: JSON.stringify(dataPackageVersion(import.meta.url)),
    __BUILD_SHA__: JSON.stringify(buildSha()),
  },
  base: process.env.TOOLLET_BASE ?? "/",
  test: {
    // The `e2e/` specs are Playwright (run via `npm run test:e2e`); keep them
    // out of vitest's default glob so `npm test` doesn't try to collect them.
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
});
