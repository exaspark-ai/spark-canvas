import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
const root=fileURLToPath(new URL("../../../..",import.meta.url));
// The desktop app carries the CLI prebuilt; a checkout runs its source after `npm ci`.
const cli=join(root,"scripts/design-system.mjs");
const command=existsSync(cli)?[cli]:[join(root,"node_modules/tsx/dist/cli.mjs"),"--tsconfig",join(root,"tsconfig.json"),join(root,"scripts/design-system.ts")];
const result=spawnSync(process.execPath,[...command,...process.argv.slice(2)],{stdio:"inherit"});
if(result.error)console.error(result.error.message);
process.exit(result.status??1);
