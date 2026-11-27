import { pathToFileURL } from "node:url";

// Native Node.js security fixes must be present in the server and bundled app.
export function assertSecureNodeVersion(version = process.versions.node) {
  const parsed = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  const minimum = { 22: [23, 4], 24: [22, 1], 26: [12, 1] };
  const floor = parsed && minimum[Number(parsed[1])];
  if (!floor || Number(parsed[2]) < floor[0] ||
      Number(parsed[2]) === floor[0] && Number(parsed[3]) < floor[1]) {
    throw new Error(`Node.js ${version} is unsupported or missing security fixes; use 22.23.4+, 24.22.1+, or 26.12.1+ within those release lines.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) assertSecureNodeVersion();
