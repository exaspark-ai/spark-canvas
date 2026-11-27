import { sparkDesignCanvasDependencies } from "@spark-canvas/contracts";

/** A frame's source closure is independent of its camera, geometry and selection.
 * Prototype links navigate in the parent editor; only imports and resources
 * belong in a live iframe. Portable exports collect navigation separately. */
export function createDesignPreviewDependencySelector(scan = sparkDesignCanvasDependencies) {
  let previous: { id: string; source: string; input: Record<string, string>; files: Record<string, string>; observed: Record<string, string | undefined> } | undefined;
  return (id: string, source: string, input: Record<string, string>): Record<string, string> => {
    if (previous?.id === id && previous.source === source && (previous.input === input || Object.entries(previous.observed).every(([file, value]) => (file === id ? source : input[file]) === value))) {
      previous.input = input;
      return previous.files;
    }
    const files: Record<string, string> = {}, observed: Record<string, string | undefined> = {};
    const queue = [id];
    for (let index = 0; index < queue.length; index++) {
      const file = queue[index]!;
      if (Object.prototype.hasOwnProperty.call(observed, file)) continue;
      const content = file === id ? source : input[file];
      observed[file] = content;
      if (content === undefined) continue;
      files[file] = content;
      queue.push(...scan(file, content, { includeNavigation: false }));
    }
    previous = { id, source, input, files, observed };
    return files;
  };
}
