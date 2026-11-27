import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// A link into a Spark Canvas desktop app, current or earlier: the macOS bundle's Resources or the Windows runtime folder.
const appSkill = /(?:Resources|runtime)[\\/]app[\\/]\.agents[\\/]skills[\\/][^\\/]+$/;

// The desktop app links its bundled skills where coding agents find them at each launch, so they follow the app when it
// moves: ~/.agents/skills, and ~/.claude/skills once Claude Code is set up. A folder of the same name, or a working link
// to anything but a Spark Canvas app, stays as it is.
export function linkSkills(skills, home = homedir()) {
  const folders = [join(home, ".agents", "skills")];
  if (existsSync(join(home, ".claude"))) folders.push(join(home, ".claude", "skills"));
  const failures = [];
  for (const folder of folders) {
    for (const { name } of readdirSync(skills, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
      const link = join(folder, name), target = join(skills, name);
      try {
        const current = lstatSync(link, { throwIfNoEntry: false });
        if (current) {
          if (!current.isSymbolicLink()) continue;
          const to = resolve(folder, readlinkSync(link));
          if (to === target || existsSync(link) && !appSkill.test(to)) continue;
          unlinkSync(link);
        }
        mkdirSync(folder, { recursive: true });
        // Windows makes a junction, which needs no administrator rights; other systems ignore the type.
        symlinkSync(target, link, "junction");
      } catch (error) {
        failures.push(`${link}: ${error.message}`);
      }
    }
  }
  return failures;
}

// import.meta.main also holds on Windows paths that differ only in form from the command line's.
if (import.meta.main ?? (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)) {
  const failures = linkSkills(fileURLToPath(new URL("../.agents/skills", import.meta.url)));
  for (const failure of failures) console.error(`Spark Canvas could not link a skill: ${failure}`);
}
