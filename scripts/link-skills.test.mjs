import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { linkSkills } from "./link-skills.mjs";

function app(root, name) {
  const skills = join(root, name, "Contents", "Resources", "app", ".agents", "skills");
  for (const skill of ["design-canvas", "design-system"]) {
    mkdirSync(join(skills, skill), { recursive: true });
    writeFileSync(join(skills, skill, "SKILL.md"), `---\nname: ${skill}\n---\n`);
  }
  writeFileSync(join(skills, ".DS_Store"), "");
  return skills;
}

test("the desktop app links its skills for Codex, and for Claude Code once it is set up", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "spark-skills-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const skills = app(root, "Spark Canvas.app"), home = join(root, "home");
  mkdirSync(home);
  assert.deepEqual(linkSkills(skills, home), []);
  assert.equal(readlinkSync(join(home, ".agents/skills/design-canvas")), join(skills, "design-canvas"));
  assert.equal(readlinkSync(join(home, ".agents/skills/design-system")), join(skills, "design-system"));
  assert.throws(() => readlinkSync(join(home, ".agents/skills/.DS_Store")), { code: "ENOENT" });
  assert.throws(() => readlinkSync(join(home, ".claude/skills/design-canvas")), { code: "ENOENT" });
  mkdirSync(join(home, ".claude"));
  assert.deepEqual(linkSkills(skills, home), []);
  assert.equal(readlinkSync(join(home, ".claude/skills/design-canvas")), join(skills, "design-canvas"));
});

test("a moved or replaced app takes over its links, and other skills of the same name stay", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "spark-skills-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const earlier = app(root, "Earlier/Spark Canvas.app"), skills = app(root, "Spark Canvas.app"), home = join(root, "home");
  const folder = join(home, ".agents/skills"), checkout = join(root, "checkout/.agents/skills/design-canvas");
  mkdirSync(checkout, { recursive: true });
  mkdirSync(folder, { recursive: true });
  symlinkSync(join(earlier, "design-system"), join(folder, "design-system"));
  assert.deepEqual(linkSkills(skills, home), []);
  assert.equal(readlinkSync(join(folder, "design-system")), join(skills, "design-system"));

  rmSync(join(folder, "design-canvas"));
  symlinkSync(checkout, join(folder, "design-canvas"));
  rmSync(join(folder, "design-system"));
  mkdirSync(join(folder, "design-system"));
  assert.deepEqual(linkSkills(skills, home), []);
  assert.equal(readlinkSync(join(folder, "design-canvas")), checkout);
  assert.throws(() => readlinkSync(join(folder, "design-system")), { code: "EINVAL" });

  rmSync(checkout, { recursive: true });
  assert.deepEqual(linkSkills(skills, home), []);
  assert.equal(readlinkSync(join(folder, "design-canvas")), join(skills, "design-canvas"));
});
