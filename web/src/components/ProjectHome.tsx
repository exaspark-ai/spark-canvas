import { useEffect, useId, useReducer, useRef } from "react";
import {
  IconArrowLeft,
  IconFolderOpen,
  IconDots,
  IconGitBranch,
  IconTrash,
} from "@tabler/icons-react";
import { useLocale } from "../locale";
import { SparkMark } from "./SparkMark";
import { Identicon } from "./Identicon";

/** A folder under the home directory reads ~/…; the full path stays in the title. */
const shortPath = (path: string) => path.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=$|[\\/])/, "~");
import { jsonMutation, jsonRequest } from "../lib/spark";
import type {
  CanvasSummary,
  ProjectInspection,
  ProjectLibraryResponse,
  WorkspaceInfo,
} from "../lib/projectTypes";
import {
  canvasBindingKey,
  canvasName,
  initialProjectHome,
  locationLabel,
  projectHomeReducer,
  projectLibrary,
  type CanvasLocation,
  type CanvasProject,
} from "../workspace/core/projectLibrary";
import "./project-panels.css";

export type OpenCanvas = (
  root: string,
  canvasDirectory?: string,
) => Promise<void>;
function ago(iso: string | undefined, locale: string) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000),
    format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return Math.abs(minutes) < 60
    ? format.format(minutes, "minute")
    : Math.abs(minutes) < 1440
      ? format.format(Math.round(minutes / 60), "hour")
      : format.format(Math.round(minutes / 1440), "day");
}
const hueOf = (key: string) =>
  (Math.abs(
    [...key].reduce(
      (hash, character) => (hash * 31 + character.charCodeAt(0)) | 0,
      0,
    ),
  ) *
    137.508) %
  360;

/** The first page's boards where they sit; a canvas without boards shows its initial. */
function CanvasPreview({
  summary,
  name,
  colorKey,
}: {
  summary?: CanvasSummary;
  name: string;
  colorKey: string;
}) {
  const preview = summary?.preview;
  if (preview?.boards.length) {
    const margin = Math.round(Math.max(preview.width, preview.height) * 0.06);
    return (
      <svg
        className="project-tile-preview"
        viewBox={`${-margin} ${-margin} ${preview.width + margin * 2} ${preview.height + margin * 2}`}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        {preview.boards.map(([x, y, w, h], index) => (
          <rect
            key={index}
            x={x}
            y={y}
            width={w}
            height={h}
            rx={Math.min(6, w / 8, h / 8)}
          />
        ))}
      </svg>
    );
  }
  const hue = hueOf(colorKey);
  return (
    <span className="project-tile-preview project-tile-initial" data-hue={hue} aria-hidden="true">
      <Identicon seed={name} size={40} />
    </span>
  );
}

/** Pages and boards when the canvas has been read, otherwise when it was last opened. */
function useTileMeta() {
  const { text, locale } = useLocale();
  return (summary?: CanvasSummary, openedAt?: string) =>
    [
      summary &&
        text(
          `${summary.pages} 页 · ${summary.boards} 个画板`,
          `${summary.pages} ${summary.pages === 1 ? "page" : "pages"} · ${summary.boards} ${summary.boards === 1 ? "artboard" : "artboards"}`,
        ),
      openedAt && ago(openedAt, locale),
    ]
      .filter(Boolean)
      .join(" · ");
}

export function ProjectHome({
  current,
  onOpen,
  showCopies = false,
}: {
  current?: WorkspaceInfo;
  onOpen: OpenCanvas;
  /** Settings › Advanced: list each folder a canvas is in (agents' worktrees too). Off, a canvas is one tile. */
  showCopies?: boolean;
}) {
  const { text } = useLocale();
  const meta = useTileMeta();
  const prefix = useId(),
    sequence = useRef(0),
    mounted = useRef(true),
    pathInput = useRef<HTMLInputElement>(null);
  const [state, dispatch] = useReducer(projectHomeReducer, initialProjectHome);
  const library = projectLibrary(state.projects ?? [], state.locations);
  const busy = !!state.pending,
    detail = !!state.inspection || state.pending?.kind === "inspect";
  const existing =
    state.inspection?.canvases.filter((canvas) => canvas.exists) ?? [];
  const canvases = existing.length
    ? existing
    : (state.inspection?.canvases ?? []);
  const sameRequest = (id: number) =>
    mounted.current && sequence.current === id;
  useEffect(() => {
    if (state.advanced && !detail) pathInput.current?.focus();
  }, [state.advanced, detail]);
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController(),
      id = ++sequence.current;
    dispatch({ type: "begin", id, kind: "load" });
    void jsonRequest<ProjectLibraryResponse>("/api/projects/library", {
      signal: controller.signal,
    })
      .then((result) => {
        if (sameRequest(id)) dispatch({ type: "listed", id, library: result });
      })
      .catch((error) => {
        if (!controller.signal.aborted && sameRequest(id))
          dispatch({ type: "failed", id, error: String(error) });
      });
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, []);
  async function open(root: string, directory?: string) {
    const id = ++sequence.current;
    dispatch({ type: "directory", directory: directory ?? "design" });
    dispatch({
      type: "opening",
      key: canvasBindingKey({ root, canvasDirectory: directory ?? "design" }),
    });
    dispatch({ type: "begin", id, kind: "open" });
    try {
      await onOpen(root, directory);
      if (sameRequest(id)) dispatch({ type: "finished", id });
    } catch (error) {
      if (sameRequest(id))
        dispatch({ type: "failed", id, error: String(error) });
    }
  }
  async function inspect(root: string, directory?: string, autoOpen = false) {
    const id = ++sequence.current;
    dispatch({ type: "begin", id, kind: "inspect" });
    try {
      const inspection = await jsonMutation<ProjectInspection>(
        "/api/projects/inspect",
        "POST",
        { root },
      );
      if (!sameRequest(id)) return;
      dispatch({ type: "inspected", id, inspection, directory });
      const available = inspection.canvases.filter((canvas) => canvas.exists);
      // A chosen canvas folder opens as that canvas, not as an empty one inside it.
      if (autoOpen && inspection.selected)
        await open(inspection.root, inspection.selected);
      else if (
        autoOpen &&
        (available.length === 1 ||
          (!available.length && !inspection.projects?.length))
      )
        await open(inspection.root, available[0]?.directory ?? "design");
    } catch (error) {
      if (sameRequest(id))
        dispatch({ type: "failed", id, error: String(error) });
    }
  }
  async function choose() {
    const id = ++sequence.current;
    dispatch({ type: "begin", id, kind: "choose" });
    try {
      const result = await jsonMutation<{ root?: string }>(
        "/api/projects/choose",
        "POST",
        {},
        { timeoutMs: 10 * 60_000 },
      );
      if (!sameRequest(id)) return;
      dispatch({ type: "finished", id });
      if (result.root) {
        dispatch({ type: "home" });
        await inspect(result.root, undefined, true);
      }
    } catch (error) {
      if (sameRequest(id))
        dispatch({ type: "failed", id, error: String(error) });
    }
  }
  async function forget(bindings: WorkspaceInfo[]) {
    const id = ++sequence.current;
    dispatch({ type: "begin", id, kind: "forget" });
    try {
      const result = await jsonMutation<ProjectLibraryResponse>(
        "/api/projects/forget",
        "POST",
        {
          bindings: bindings.map(({ root, canvasDirectory }) => ({
            root,
            canvasDirectory,
          })),
        },
      );
      if (sameRequest(id)) dispatch({ type: "listed", id, library: result });
    } catch (error) {
      if (sameRequest(id))
        dispatch({ type: "failed", id, error: String(error) });
    }
  }
  function home() {
    ++sequence.current;
    dispatch({ type: "home" });
  }
  const remove = (label: string, bindings: WorkspaceInfo[]) => (
    <details className="project-more" onKeyDown={(event) => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector<HTMLElement>("summary")?.focus(); } }}>
      <summary aria-label={text(`「${label}」的更多操作`, `More for ${label}`)} title={text("更多", "More")}><IconDots size={16} /></summary>
      <div className="project-more-menu" role="menu">
        <button
          type="button"
          role="menuitem"
          className="project-remove"
          disabled={busy}
          aria-label={text(
            `从列表移除「${label}」`,
            `Remove ${label} from the list`,
          )}
          onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); void forget(bindings); }}
        >
          <IconTrash size={16} aria-hidden="true" />
          {text("从列表移除", "Remove from the list")}
        </button>
      </div>
    </details>
  );
  const isCurrent = (location: Pick<CanvasLocation, "root" | "canvasDirectory">) =>
    location.root === current?.root &&
    location.canvasDirectory === current?.canvasDirectory;
  const openingHere = (location: Pick<CanvasLocation, "root" | "canvasDirectory">) =>
    state.pending?.kind === "open" && state.opening === canvasBindingKey(location);
  const tile = (input: {
    key: string;
    name: string;
    directory: string;
    summary?: CanvasSummary;
    openedAt?: string;
    current: boolean;
    opening: boolean;
    onOpen: () => void;
    location?: CanvasProject;
  }) => (
    <article
      className="project-tile"
      key={input.key}
      aria-current={input.current ? "true" : undefined}
    >
      <button
        type="button"
        className="project-tile-open"
        disabled={busy}
        onClick={input.onOpen}
        aria-label={text(`打开「${input.name}」`, `Open ${input.name}`)}
      >
        <CanvasPreview
          summary={input.summary}
          name={input.name}
          colorKey={input.key}
        />
        <span className="project-tile-body" title={input.directory}>
          <strong>{input.name}</strong>
          <small className="project-tile-meta" aria-live="polite">
            {input.opening
              ? text("正在打开…", "Opening…")
              : meta(input.summary, input.openedAt)}
          </small>
        </span>
      </button>
      {input.location && showCopies && input.location.locations.length > 1 && locations(input.location)}
    </article>
  );
  /** Where a project opens: a label for one place, a short menu for several. */
  const locations = (project: CanvasProject) => {
    const label = locationLabel(project.primary);
    return (
      <details
        className="project-tile-locations"
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.currentTarget.open = false;
          event.currentTarget.querySelector<HTMLElement>("summary")?.focus();
        }}
      >
        <summary
          className="project-tile-location"
          aria-label={text(
            `「${project.name}」打开位置：${label}，共 ${project.locations.length} 个`,
            `${project.name} opens in ${label}, one of ${project.locations.length} places`,
          )}
          title={project.primary.root}
        >
          <IconDots size={16} aria-hidden="true" />
        </summary>
        <div className="project-tile-location-menu" role="group">
          {project.locations.map((location, index) => (
            <button
              type="button"
              key={location.root}
              disabled={busy}
              aria-current={index === 0 ? "true" : undefined}
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                void open(location.root, location.canvasDirectory);
              }}
            >
              <IconGitBranch size={15} aria-hidden="true" />
              <span>
                <strong>{locationLabel(location)}</strong>
                <code>{shortPath(location.root)}</code>
              </span>
            </button>
          ))}
        </div>
      </details>
    );
  };
  const projectTile = (project: CanvasProject) =>
    tile({
      key: project.key,
      name: project.name,
      directory: project.canvasDirectory,
      summary: project.primary.summary,
      openedAt: project.primary.openedAt,
      current: project.locations.some(isCurrent),
      opening: project.locations.some(openingHere),
      onOpen: () =>
        void open(project.primary.root, project.primary.canvasDirectory),
      location: project,
    });
  const openFolder = () => {
    if (/Mac|Windows/.test(navigator.userAgent)) void choose();
    else {
      home();
      dispatch({ type: "advanced", value: true });
    }
  };
  // Nothing opened yet: one line and one button, in place of the list.
  const empty = !detail && !state.error && !!state.projects && !state.advanced && !library.sections.length && !library.temporary.length && !library.unavailable.length;
  return (
    <div className="project-home">
      <div className="project-home-inner">
        {empty ? (
          <div className="project-home-empty">
            <SparkMark size={44} />
            <h2>{text("打开一个文件夹，开始设计", "Open a folder to start designing")}</h2>
            <button type="button" className="project-button project-button-primary" disabled={busy} onClick={openFolder}>
              <IconFolderOpen size={17} />
              {state.pending?.kind === "choose" ? text("等待选择…", "Waiting for a folder…") : text("打开文件夹…", "Open folder…")}
            </button>
          </div>
        ) : (
        <header className="project-home-top">
          <div>
            {detail && (
              <button
                type="button"
                className="project-back"
                disabled={
                  state.pending?.kind === "open" ||
                  state.pending?.kind === "forget" ||
                  state.pending?.kind === "choose"
                }
                onClick={home}
              >
                <IconArrowLeft size={15} />
                {text("所有项目", "All projects")}
              </button>
            )}
            <h1>
              {detail
                ? (state.inspection?.name ?? text("正在打开…", "Opening…"))
                : text("项目", "Projects")}
            </h1>
            <p className="project-description">
              {detail
                ? text("选择画布，继续设计。", "Choose a canvas to continue.")
                : text(
                    "每个画布是一个项目，点开继续设计。",
                    "Each canvas is a project. Open one to keep designing.",
                  )}
            </p>
          </div>
          <button
            type="button"
            className="project-button project-button-primary"
            disabled={busy}
            onClick={openFolder}
          >
            <IconFolderOpen size={16} />
            {state.pending?.kind === "choose"
              ? text("等待选择…", "Waiting for a folder…")
              : text("打开文件夹…", "Open folder…")}
          </button>
        </header>
        )}
        {state.error && (
          <div role="alert" className="project-error">
            {state.error}
            {!state.projects && (
              <button
                className="project-button"
                onClick={() => window.location.reload()}
              >
                {text("重新加载", "Reload")}
              </button>
            )}
          </div>
        )}
        {detail ? (
          <>
            {state.pending?.kind === "inspect" && (
              <p role="status">{text("正在查找画布…", "Finding canvases…")}</p>
            )}
            {state.inspection && (
              <>
                {!!state.inspection.projects?.length && !existing.length && (
                  <div className="project-canvas-list">
                    {state.inspection.projects.map((project) => (
                      <button
                        type="button"
                        key={project.root}
                        disabled={busy}
                        onClick={() =>
                          void inspect(project.root, undefined, true)
                        }
                      >
                        <IconFolderOpen size={20} />
                        <span>
                          <strong>{project.name}</strong>
                          <small>{text("打开项目", "Open project")}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="project-tiles">
                  {canvases.map((canvas) => {
                    const location = {
                      root: state.inspection!.root,
                      canvasDirectory: canvas.directory,
                    };
                    return tile({
                      key: canvasBindingKey(location),
                      name: canvasName(canvas, text("画布", "Canvas")),
                      directory: canvas.exists
                        ? canvas.directory
                        : text("新画布", "New canvas"),
                      summary: canvas.summary,
                      current: isCurrent(location),
                      opening: openingHere(location),
                      onOpen: () =>
                        void open(state.inspection!.root, canvas.directory),
                    });
                  })}
                </div>
                <details
                  className="project-disclosure"
                  open={state.advanced}
                  onToggle={(event) => {
                    if (event.currentTarget.open !== state.advanced)
                      dispatch({
                        type: "advanced",
                        value: event.currentTarget.open,
                      });
                  }}
                >
                  <summary>{text("高级选项", "Advanced options")}</summary>
                  <label
                    className="project-field"
                    htmlFor={`${prefix}-directory`}
                  >
                    {text("画布目录", "Canvas directory")}
                  </label>
                  <div className="project-input-row">
                    <input
                      id={`${prefix}-directory`}
                      type="text"
                      value={state.directory}
                      disabled={busy}
                      onChange={(event) =>
                        dispatch({
                          type: "directory",
                          directory: event.target.value,
                        })
                      }
                    />
                    <button
                      className="project-button"
                      disabled={busy || !state.directory.trim()}
                      onClick={() =>
                        void open(
                          state.inspection!.root,
                          state.directory.trim(),
                        )
                      }
                    >
                      {text("打开", "Open")}
                    </button>
                  </div>
                  <div className="project-save-path">
                    <span>{text("保存位置", "Save location")}</span>
                    <code>
                      {state.inspection.root}/{state.directory}
                    </code>
                  </div>
                </details>
              </>
            )}
          </>
        ) : (
          <>
            {state.pending?.kind === "load" && !state.projects && (
              <p role="status">{text("正在读取项目…", "Loading projects…")}</p>
            )}
            {library.sections.map((section) => (
              <section
                className="project-group"
                key={section.key}
                aria-labelledby={`${prefix}-${section.key}`}
              >
                <header className="project-group-head">
                  <Identicon seed={section.owner} size={22} />
                  <h2 id={`${prefix}-${section.key}`}>{section.owner}</h2>
                  <code title={section.path}>{shortPath(section.path)}</code>
                  {section.projects[0]?.primary.repository?.branch && (
                    <span className="project-branch"><IconGitBranch size={12} stroke={2} aria-hidden="true" />{section.projects[0].primary.repository.branch}</span>
                  )}
                  {!!section.bindings.length &&
                    remove(section.owner, section.bindings)}
                </header>
                <div className="project-tiles">
                  {section.projects.map(projectTile)}
                </div>
              </section>
            ))}
            {state.projects && !library.sections.length && !empty && (
              <p className="project-description">
                {text(
                  "打开一个文件夹，开始设计。",
                  "Open a folder to start designing.",
                )}
              </p>
            )}
            {showCopies && !!library.temporary.length && (
              <details className="project-disclosure">
                <summary>
                  <span>{text("临时位置", "Temporary locations")}</span>
                  <span className="project-count">{library.temporary.length}</span>
                </summary>
                <p className="project-description">
                  {text(
                    "Agent 的工作副本和临时预览，不进项目列表。",
                    "Agents' worktrees and temporary previews, kept out of the project list.",
                  )}
                </p>
                <div className="project-location-list">
                  {library.temporary.map((project) => (
                    <div className="project-location-row" key={project.key}>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void open(
                            project.primary.root,
                            project.primary.canvasDirectory,
                          )
                        }
                      >
                        <strong>{project.name}</strong>
                        <code>
                          {shortPath(project.primary.root)}/
                          {project.primary.canvasDirectory}
                        </code>
                      </button>
                      {remove(
                        project.name,
                        project.locations.flatMap((location) =>
                          location.binding ? [location.binding] : [],
                        ),
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}
            {!!library.unavailable.length && (
              <details className="project-disclosure">
                <summary>
                  <span>{text("找不到文件夹的记录", "Unavailable locations")}</span>
                  <span className="project-count">{library.unavailable.length}</span>
                </summary>
                <div className="project-location-list">
                  {library.unavailable.map((binding) => (
                    <div
                      className="project-location-row"
                      key={canvasBindingKey(binding)}
                    >
                      <div>
                        <strong>{binding.name}</strong>
                        <code>
                          {binding.root}/{binding.canvasDirectory}
                        </code>
                      </div>
                      {remove(binding.name, [binding])}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
        {!detail && (
          <details
            className="project-disclosure"
            open={state.advanced}
            onToggle={(event) => {
              if (event.currentTarget.open !== state.advanced)
                dispatch({ type: "advanced", value: event.currentTarget.open });
            }}
          >
            <summary>{text("从路径打开", "Open from a path")}</summary>
            <form
              className="project-input-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (state.root.trim() && !busy)
                  void inspect(state.root.trim(), undefined, true);
              }}
            >
              <input
                ref={pathInput}
                aria-label={text("项目目录", "Project folder")}
                type="text"
                value={state.root}
                disabled={busy}
                placeholder={text("文件夹的完整路径", "Full folder path")}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) =>
                  dispatch({ type: "path", root: event.target.value })
                }
              />
              <button
                className="project-button"
                disabled={busy || !state.root.trim()}
              >
                {text("打开", "Open")}
              </button>
            </form>
          </details>
        )}
      </div>
    </div>
  );
}
