// The design-canvas skill, served to agents that do not have it installed: the rules for writing canvas.json and
// .dc.html artboards. The files ship next to the server, in a checkout and in the desktop app alike.
import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ToolError } from "./canvas";

// Each topic is named after its file, so the skill's links to references/<name>.md name the topic to ask for.
export const GUIDE_TOPICS = {
  skill: "SKILL.md",
  "canvas-json": "references/canvas-json.md",
  "artboard-format": "references/artboard-format.md",
  "local-workflow": "references/local-workflow.md",
  craft: "references/craft.md",
  "design-system-components": "references/design-system-components.md",
  diagrams: "references/diagrams.md",
  print: "references/print.md",
  "view-state": "references/view-state.md",
  questions: "references/questions.md",
} as const;
export type GuideTopic = keyof typeof GUIDE_TOPICS;

let found: Promise<string | undefined> | undefined;
/** `.agents/skills/design-canvas` above this module: two folders up from source, one up from the bundled server. */
function skillFolder() {
  return found ??= (async () => {
    let folder = dirname(fileURLToPath(import.meta.url));
    for (let level = 0; level < 5; level++, folder = dirname(folder)) {
      const candidate = join(folder, ".agents", "skills", "design-canvas");
      if (await stat(join(candidate, "SKILL.md")).then((info) => info.isFile(), () => false)) return candidate;
    }
    return undefined;
  })();
}

export async function readGuide(topic: GuideTopic = "skill") {
  const folder = await skillFolder();
  if (!folder) throw new ToolError("The design-canvas skill is not installed next to this server. Read .agents/skills/design-canvas/SKILL.md in the Spark Canvas repository instead.");
  const text = await readFile(join(folder, GUIDE_TOPICS[topic]), "utf8");
  const others = (Object.keys(GUIDE_TOPICS) as GuideTopic[]).filter((name) => name !== topic);
  return `${text.trimEnd()}\n\n---\nThis is the design-canvas skill's ${GUIDE_TOPICS[topic]}, served by the Spark Canvas MCP server. Where it says to edit files with your own tools, use this server's tools instead: read_artboard, create_artboard, edit_artboard, write_artboard, update_canvas and delete_artboard. Links to references/<name>.md are topics of get_canvas_guide: ${others.join(", ")}.`;
}
