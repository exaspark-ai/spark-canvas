// Runs Spark Canvas's MCP server from a source checkout, whatever the current folder, after `npm ci`:
//   node /path/to/spark-canvas/scripts/mcp.mjs --workspace /path/to/project
// MCP clients start it this way; `npm run mcp` does the same. The desktop app carries the server prebuilt as
// server/mcp.mjs. See docs/mcp.md.
import { fileURLToPath } from "node:url";
import { register } from "tsx/esm/api";
import { assertSecureNodeVersion } from "./check-node-version.mjs";

assertSecureNodeVersion();
register({ tsconfig: fileURLToPath(new URL("../tsconfig.json", import.meta.url)) });
await import("../server/mcp.ts");
