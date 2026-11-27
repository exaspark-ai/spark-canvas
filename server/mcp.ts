// Spark Canvas's MCP server on stdio. In a checkout: `npm run mcp -- --workspace /path/to/project`, or
// `node scripts/mcp.mjs --workspace …` from an MCP client; the desktop app carries it prebuilt as server/mcp.mjs.
// docs/mcp.md lists the tools and options.
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import packageJson from "../package.json" with { type: "json" };
import { createSparkCanvasMcpServer } from "./mcp/server";

// Standard output carries the protocol and nothing else; anything printed goes to standard error.
console.log = console.info = console.debug = (...values: unknown[]) => console.error(...values);

const usage = `Spark Canvas MCP server ${packageJson.version}

Usage: node scripts/mcp.mjs [--workspace <folder>] [--allow-remote-fonts] [--read-only]

  --workspace <folder>   The project whose canvases the server reads and writes (default: the current folder).
  --allow-remote-fonts   Let renders load Google Fonts (fonts.googleapis.com css2, fonts.gstatic.com).
                         Without it, rendering reaches no network.
  --read-only            Offer only the tools that change nothing on disk.
  --help, --version      Print this text or the version.

The server speaks MCP over standard input and output. See docs/mcp.md.`;

let values: { workspace?: string; "allow-remote-fonts"?: boolean; "read-only"?: boolean; help?: boolean; version?: boolean };
try {
  ({ values } = parseArgs({ options: {
    workspace: { type: "string" }, "allow-remote-fonts": { type: "boolean" }, "read-only": { type: "boolean" },
    help: { type: "boolean", short: "h" }, version: { type: "boolean" },
  } }));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n\n${usage}\n`);
  process.exit(2);
}
if (values.help) { process.stdout.write(`${usage}\n`); process.exit(0); }
if (values.version) { process.stdout.write(`${packageJson.version}\n`); process.exit(0); }

// `npm run mcp` runs in the checkout; the folder it was started from is the natural default.
const workspace = values.workspace ?? (process.env.npm_lifecycle_event === "mcp" && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd());
try {
  const server = await createSparkCanvasMcpServer({ workspace, remoteFonts: values["allow-remote-fonts"], readOnly: values["read-only"] });
  await server.connect(new StdioServerTransport());
  let stopping = false;
  const stop = () => { if (stopping) return; stopping = true; void server.close().finally(() => process.exit(0)); };
  process.stdin.on("end", stop);
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  console.error(`Spark Canvas MCP server ${packageJson.version}: workspace ${workspace}${values["read-only"] ? ", read-only" : ""}${values["allow-remote-fonts"] ? ", Google Fonts allowed" : ", no network"}.`);
} catch (error) {
  console.error(`Spark Canvas MCP server could not start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
