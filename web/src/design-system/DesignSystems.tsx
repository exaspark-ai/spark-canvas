import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  IconBook,
  IconPalette,
  IconTypography,
  IconArrowsHorizontal,
  IconBorderRadius,
  IconLayersIntersect,
  IconLayout,
  IconBox,
  IconPhoto,
  IconFolder,
  IconSearch,
  IconPlus,
  IconX,
  IconNote,
  IconTrash,
  IconDownload,
  IconUpload,
  IconMessagePlus,
  IconChevronRight,
  IconArrowLeft,
  IconCheck,
  IconLoader2,
  IconCode,
} from "@tabler/icons-react";
import {
  compileSystemCss,
  designSystemStarter,
  isSparkSystemFile,
  isSparkSystemTextFile,
  normalizeSystemTokens,
  systemRecord,
  systemSectionTokens,
  type SparkSystemDocument,
  type SparkSystemSection,
  type SparkSystemToken,
  type SparkSystemTokens,
} from "@spark-canvas/contracts";
import { jsonMutation, jsonRequest, canvasFetch, SPARK_API } from "../lib/spark";
import { designUpdates } from "../lib/designUpdates";
import {
  downloadDesignFile,
  designFilesZip,
} from "../workspace/design/designEditorExports";
import { useLocale } from "../locale";
import "./design-systems.css";
const sections = [
  { id: "overview", label: "Overview", zh: "概览", icon: IconBook },
  { id: "color", label: "Colors", zh: "颜色", icon: IconPalette },
  { id: "type", label: "Typography", zh: "字体", icon: IconTypography },
  { id: "space", label: "Spacing", zh: "间距", icon: IconArrowsHorizontal },
  { id: "radius", label: "Corner radius", zh: "圆角", icon: IconBorderRadius },
  { id: "shadow", label: "Shadows", zh: "阴影", icon: IconLayersIntersect },
  { id: "size", label: "Size", zh: "尺寸", icon: IconLayout },
  { id: "layout", label: "Layout", zh: "布局", icon: IconLayout },
  { id: "leading", label: "Leading", zh: "行高", icon: IconArrowsHorizontal },
  { id: "components", label: "Components", zh: "组件", icon: IconBox },
  { id: "assets", label: "Assets", zh: "素材", icon: IconPhoto },
  { id: "files", label: "Files", zh: "文件", icon: IconFolder },
] as const;
type Section = (typeof sections)[number]["id"];
type Upload = { path: string; content: string; encoding?: "base64" | "utf8" };
function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.showModal();
    ref.current
      ?.querySelector<HTMLInputElement>("input[autofocus], input")
      ?.focus();
    return () => {
      ref.current?.close();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <dialog
      className="ds-dialog"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close dialog" onClick={onClose}>
          <IconX size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function Readme({ source }: { source: string }) {
  return (
    <div className="ds-readme">
      {source.split("\n").map((line, index) =>
        /^# /.test(line) ? (
          <h2 key={index}>{line.slice(2)}</h2>
        ) : /^## /.test(line) ? (
          <h3 key={index}>{line.slice(3)}</h3>
        ) : /^### /.test(line) ? (
          <h4 key={index}>{line.slice(4)}</h4>
        ) : /^[-*] /.test(line) ? (
          <p className="ds-bullet" key={index}>
            • {line.slice(2)}
          </p>
        ) : line.trim() ? (
          <p key={index}>{line}</p>
        ) : (
          <div className="ds-readme-gap" key={index} />
        ),
      )}
    </div>
  );
}
function ComponentPreview({
  url,
  title,
  width,
  height,
}: {
  url: string;
  title: string;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [available, setAvailable] = useState(width),
    [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) =>
      setAvailable(entries[0].contentRect.width),
    );
    observer.observe(element);
    const visibility = new IntersectionObserver(
      (entries) => setNearViewport(entries[0].isIntersecting),
      { rootMargin: "400px" },
    );
    visibility.observe(element);
    return () => {
      observer.disconnect();
      visibility.disconnect();
    };
  }, []);
  const scale = Math.min(1, available / Math.max(1, width));
  return (
    <div
      className="ds-component-viewport"
      ref={ref}
      style={{ height: Math.min(600, height) * scale }}
    >
      {nearViewport && (
        <iframe
          loading="lazy"
          sandbox="allow-scripts"
          title={title}
          src={url}
          style={{
            width,
            height: Math.min(600, height),
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        />
      )}
    </div>
  );
}
export function DesignSystems({
  projectId,
  visible,
  onCanvas,
  onChat,
  onDirtyChange,
  chatMode,
}: {
  projectId: string;
  visible: boolean;
  onCanvas: (file?: string) => void;
  onChat: (prompt: string) => Promise<unknown>;
  /** Whether tokens, the README or a file hold edits not yet saved, so closing the canvas can wait for them. */
  onDirtyChange?: (dirty: boolean) => void;
  chatMode: boolean;
}) {
  const { text } = useLocale();
  const [fontFamilies, setFontFamilies] = useState<Record<string, string>>({});
  const base = `${SPARK_API}/api/projects/${projectId}/design-systems`;
  const [library, setLibrary] = useState<
      { id: string; name: string; files: number; warning?: string }[]
    >([]),
    [document, setDocument] = useState<SparkSystemDocument>(),
    [draft, setDraft] = useState<SparkSystemDocument>(),
    [section, setSection] = useState<Section>("overview"),
    [search, setSearch] = useState(""),
    [theme, setTheme] = useState("light"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [note, setNote] = useState(""),
    [creating, setCreating] = useState(false),
    [name, setName] = useState(""),
    [slug, setSlug] = useState(""),
    [modal, setModal] = useState<
      "token" | "group" | "theme" | "family" | "asset" | null
    >(null),
    [newName, setNewName] = useState(""),
    [newValue, setNewValue] = useState(""),
    [file, setFile] = useState(""),
    [fileSource, setFileSource] = useState(""),
    [fileOriginal, setFileOriginal] = useState(""),
    [sourceMode, setSourceMode] = useState(false),
    [readmeEdit, setReadmeEdit] = useState(false),
    [sidebar, setSidebar] = useState(true),
    [folder, setFolder] = useState(""),
    [removed, setRemoved] = useState<{
      recovery: string;
      path: string;
      id: string;
    }>();
  const importRef = useRef<HTMLInputElement>(null),
    uploadRef = useRef<HTMLInputElement>(null);
  const dirty =
    !!draft &&
    !!document &&
    (JSON.stringify(draft.tokens) !== JSON.stringify(document.tokens) ||
      draft.readme !== document.readme);
  const fileDirty = fileSource !== fileOriginal;
  const latest = useRef({ document, dirty, fileDirty, busy });
  latest.current = { document, dirty, fileDirty, busy };
  const unsaved = dirty || fileDirty;
  useEffect(() => {
    if (!onDirtyChange) return;
    onDirtyChange(unsaved);
    return () => onDirtyChange(false);
  }, [unsaved, onDirtyChange]);
  useEffect(() => {
    if (!visible) return;
    let active = true,
      checking = false;
    const check = async () => {
      const snapshot = latest.current;
      if (
        checking ||
        snapshot.dirty ||
        snapshot.fileDirty ||
        snapshot.busy ||
        !snapshot.document
      )
        return;
      checking = true;
      try {
        const doc = await jsonRequest<SparkSystemDocument>(
          `${base}/${snapshot.document.id}`,
        );
        const current = latest.current;
        if (
          active &&
          !current.dirty &&
          !current.fileDirty &&
          !current.busy &&
          current.document?.id === doc.id &&
          current.document.revision === snapshot.document.revision &&
          doc.revision !== current.document.revision
        )
          accept(doc);
      } catch {
        /* Keep the last valid document while an external editor is writing. */
      } finally {
        checking = false;
      }
    };
    void check();
    const unsubscribe = designUpdates.subscribe((update) => {
      if (update.changed) void check();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [visible, base]);
  async function refresh() {
    const values = await jsonRequest<typeof library>(base);
    setLibrary(values);
    return values;
  }
  useEffect(() => {
    if (!draft || !visible) return;
    setFontFamilies({});
    let active = true;
    const loaded: FontFace[] = [];
    const names: Record<string, string> = {};
    for (const font of draft.files.filter((f) => f.kind === "font")) {
      const key = font.path
          .split("/")
          .at(-1)!
          .replace(/\.[^.]+$/, "")
          .replace(/[^a-zA-Z0-9]/g, "")
          .toLowerCase(),
        family = `SparkDs_${draft.id}_${key}`;
      names[key] = family;
      const face = new FontFace(
        family,
        `url("${base}/${draft.id}/resource/${font.path.split("/").map(encodeURIComponent).join("/")}")`,
        { weight: "100 900" },
      );
      void face
        .load()
        .then((value) => {
          if (active) {
            window.document.fonts.add(value);
            loaded.push(value);
            setFontFamilies({ ...names });
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      for (const face of loaded) window.document.fonts.delete(face);
    };
  }, [draft?.id, document?.revision, visible, base]);
  function previewFamily(value: string | undefined) {
    if (!value) return value;
    return value
      .split(",")
      .map(
        (family) =>
          fontFamilies[family.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()] ??
          family,
      )
      .join(",");
  }
  useEffect(() => {
    if (!visible) return;
    let active = true;
    void refresh()
      .then(async (values) => {
        if (!document && values[0]) {
          const doc = await jsonRequest<SparkSystemDocument>(
            `${base}/${values[0].id}`,
          );
          if (active) {
            setDocument(doc);
            setDraft(doc);
            setTheme(doc.tokens.color.themes[0]?.id ?? "light");
          }
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [visible, base]);
  useEffect(() => {
    if (!draft || !file) return;
    if (!isSparkSystemTextFile(file)) {
      setFileSource("");
      setFileOriginal("");
      return;
    }
    let active = true;
    void canvasFetch(resource(file) + "?raw=1")
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not read the file.");
        return res.text();
      })
      .then((value) => {
        if (active) {
          setFileSource(value);
          setFileOriginal(value);
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [file, document?.revision]);
  useEffect(() => {
    if (!dirty && !fileDirty) return;
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty, fileDirty]);
  function resource(path: string) {
    return `${base}/${draft?.id}/resource/${path.split("/").map(encodeURIComponent).join("/")}`;
  }
  function accept(doc: SparkSystemDocument) {
    setDocument(doc);
    setDraft(doc);
    setError("");
    void refresh();
  }
  async function run<T>(operation: () => Promise<T>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      return await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function save(): Promise<boolean> {
    if (!draft || !document) return false;
    const snapshot = draft;
    const files: Upload[] = [
      {
        path: "tokens.json",
        content:
          fileDirty && file === "tokens.json"
            ? JSON.stringify(
                normalizeSystemTokens(JSON.parse(fileSource)),
                null,
                2,
              )
            : JSON.stringify(snapshot.tokens, null, 2),
      },
      {
        path: "README.md",
        content:
          fileDirty && file === "README.md" ? fileSource : snapshot.readme,
      },
    ];
    if (
      fileDirty &&
      isSparkSystemTextFile(file) &&
      !["tokens.json", "README.md"].includes(file)
    )
      files.push({ path: file, content: fileSource });
    const doc = await jsonMutation<SparkSystemDocument>(
      `${base}/${draft.id}`,
      "PUT",
      { expectedRevision: document.revision, files },
    );
    accept(doc);
    setFileOriginal(fileSource);
    setStatus(text("已保存", "Saved"));
    return true;
  }
  async function open(id: string) {
    await run(async () => {
      if (dirty || fileDirty) await save();
      const doc = await jsonRequest<SparkSystemDocument>(`${base}/${id}`);
      accept(doc);
      setTheme(doc.tokens.color.themes[0]?.id ?? "light");
      setFile("");
      setSection("overview");
    });
  }
  function updateTokens(fn: (tokens: SparkSystemTokens) => void) {
    setDraft((previous) => {
      if (!previous) return previous;
      const next = structuredClone(previous);
      fn(next.tokens);
      return next;
    });
    setStatus("");
  }
  function editToken(token: SparkSystemToken, patch: Partial<SparkSystemToken>) {
    updateTokens((tokens) => {
      const target = systemSectionTokens(
        tokens,
        section as SparkSystemSection,
      ).find((t) => t.name === token.name);
      if (target) Object.assign(target, patch);
    });
  }
  function removeToken(token: SparkSystemToken) {
    updateTokens((tokens) => {
      if (section === "type")
        for (const group of tokens.type.groups)
          group.styles = group.styles.filter((t) => t.name !== token.name);
      else
        tokens[section as Exclude<SparkSystemSection, "type">].tokens = tokens[
          section as Exclude<SparkSystemSection, "type">
        ].tokens.filter((t) => t.name !== token.name);
    });
  }
  function addToken() {
    const tokenName = newName.trim();
    if (
      modal === "token" || modal === "theme" || modal === "family"
        ? !/^[A-Za-z_][\w-]*$/.test(tokenName)
        : !tokenName || tokenName.length > 100
    ) {
      setError(
        text(
          "名称只能包含字母、数字、下划线和短横线",
          "Use a CSS identifier for the name.",
        ),
      );
      return;
    }
    if (!draft) return;
    if (
      modal === "theme" &&
      draft.tokens.color.themes.some((t) => t.id === tokenName)
    ) {
      setError("Theme already exists.");
      return;
    }
    if (
      modal === "token" &&
      Object.keys(draft.tokens).some(
        (section) =>
          [
            "color",
            "type",
            "space",
            "radius",
            "shadow",
            "size",
            "layout",
            "leading",
          ].includes(section) &&
          systemSectionTokens(draft.tokens, section as SparkSystemSection).some(
            (t) => t.name === tokenName,
          ),
      )
    ) {
      setError("Token already exists.");
      return;
    }
    updateTokens((tokens) => {
      if (modal === "theme") {
        tokens.color.themes.push({
          id: tokenName,
          name: newValue.trim() || tokenName,
        });
        for (const token of tokens.color.tokens)
          token.value = {
            ...(systemRecord(token.value)
              ? token.value
              : { [theme]: String(token.value ?? "") }),
            [tokenName]: String(
              systemRecord(token.value)
                ? (token.value[theme] ?? "")
                : (token.value ?? ""),
            ),
          };
        setTheme(tokenName);
      } else if (modal === "family")
        tokens.type.families[tokenName] =
          newValue.trim() || "system-ui, sans-serif";
      else if (modal === "group") {
        if (section === "type")
          tokens.type.groups.push({
            name: tokenName,
            family: Object.keys(tokens.type.families)[0],
            styles: [],
          });
        else
          tokens[section as Exclude<SparkSystemSection, "type">].tokens.push({
            name: `${tokenName}-token`,
            group: tokenName,
            value: section === "color" ? { [theme]: "#808080" } : 0,
          });
      } else if (section === "type") {
        if (!tokens.type.groups.length)
          tokens.type.groups.push({
            name: "Interface",
            family: Object.keys(tokens.type.families)[0],
            styles: [],
          });
        tokens.type.groups[0].styles.push({
          name: tokenName,
          fontSize: Number(newValue) || 16,
          fontWeight: 400,
          lineHeight: 1.5,
        });
      } else {
        const value =
          section === "color"
            ? { [theme]: newValue.trim() || "#808080" }
            : ["space", "radius", "leading"].includes(section)
              ? Number(newValue) || 0
              : newValue.trim() || "0px";
        tokens[section as Exclude<SparkSystemSection, "type">].tokens.push({
          name: tokenName,
          value,
        });
      }
    });
    setModal(null);
    setNewName("");
    setNewValue("");
  }
  async function create() {
    await run(async () => {
      const id = slug.trim();
      if (!/^[a-z][a-z0-9-]{0,63}$/.test(id))
        throw new Error(
          text(
            "文件夹名使用小写字母、数字和短横线",
            "Use lowercase letters, numbers and hyphens for the folder.",
          ),
        );
      const doc = await jsonMutation<SparkSystemDocument>(`${base}/${id}`, "PUT", {
        expectedRevision: null,
        files: designSystemStarter(name.trim() || id),
        compile: true,
      });
      accept(doc);
      setTheme("light");
      setCreating(false);
      setSection("overview");
    });
  }
  async function selectedFiles(
    event: ChangeEvent<HTMLInputElement>,
    importing: boolean,
  ) {
    const items = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!items.length) return;
    await run(async () => {
      if (dirty || fileDirty) await save();
      let id = draft?.id;
      const files: Upload[] = [];
      let size = 0;
      const firstRoot = (items[0].webkitRelativePath || items[0].name).split(
        "/",
      )[0];
      for (const item of items) {
        let path = importing
          ? (item.webkitRelativePath || item.name)
              .split("/")
              .slice(item.webkitRelativePath ? 1 : 0)
              .join("/")
          : folder
            ? `${folder}/${item.name}`
            : `assets/${item.name}`;
        if (!isSparkSystemFile(path)) throw new Error(`Unsupported file: ${path}`);
        size += item.size;
        if (size > 12 * 1024 * 1024)
          throw new Error("Import at most 12 MiB at a time.");
        if (isSparkSystemTextFile(path))
          files.push({ path, content: await item.text() });
        else {
          const bytes = new Uint8Array(await item.arrayBuffer());
          let binary = "";
          for (let offset = 0; offset < bytes.length; offset += 8192)
            binary += String.fromCharCode(
              ...bytes.subarray(offset, offset + 8192),
            );
          files.push({ path, content: btoa(binary), encoding: "base64" });
        }
      }
      if (importing) {
        const token = files.find((f) => f.path === "tokens.json");
        if (!token)
          throw new Error("Select the folder containing tokens.json.");
        const tokens = normalizeSystemTokens(JSON.parse(token.content));
        id = firstRoot
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "-")
          .replace(/^-+/, "")
          .slice(0, 64);
        if (!/^[a-z]/.test(id)) id = `system-${Date.now()}`;
        if (library.some((s) => s.id === id))
          id = `${id.slice(0, 45)}-${Date.now()}`;
        setTheme(tokens.color.themes[0]?.id ?? "light");
      }
      if (!id) throw new Error("Create a design system first.");
      const doc = await jsonMutation<SparkSystemDocument>(`${base}/${id}`, "PUT", {
        expectedRevision: importing ? null : document?.revision,
        files,
      });
      accept(doc);
      setStatus(text("已导入", "Imported"));
    });
  }
  async function exportSystem() {
    await run(async () => {
      if (dirty || fileDirty) await save();
      const current = await jsonRequest<SparkSystemDocument>(
          `${base}/${draft!.id}`,
        ),
        files: Record<string, Uint8Array<ArrayBuffer>> = {};
      for (const f of current.files) {
        const response = await canvasFetch(
          `${base}/${current.id}/resource/${f.path.split("/").map(encodeURIComponent).join("/")}?raw=1`,
        );
        if (!response.ok) throw new Error(`Could not export ${f.path}`);
        files[`${current.id}/${f.path}`] = new Uint8Array(
          await response.arrayBuffer(),
        );
      }
      downloadDesignFile(`${current.id}.zip`, designFilesZip(files));
      setStatus(
        text("已导出完整设计系统", "Exported the complete design system"),
      );
    });
  }
  async function apply(starter?: string) {
    await run(async () => {
      if (dirty || fileDirty) await save();
      const canvas = await jsonRequest<{ revision: string }>(
        `/api/projects/${projectId}/design/canvas`,
      );
      const result = await jsonMutation<{ boardFile?: string }>(
        `${base}/${draft!.id}/bind`,
        "POST",
        {
          expectedRevision: canvas.revision,
          starter,
        },
      );
      setStatus(text("已应用到画布", "Applied to canvas"));
      if (starter) onCanvas(result.boardFile);
    });
  }
  function newModal(kind: typeof modal) {
    setNewName("");
    setNewValue("");
    setModal(kind);
    setError("");
  }
  const currentSection = sections.find((s) => s.id === section)!;
  const matches = (name: string, notes = "") =>
    `${name} ${notes}`.toLowerCase().includes(search.toLowerCase());
  const typeGroups = draft?.tokens.type.groups ?? [];
  const categoryTokens =
    draft && !["overview", "assets", "files", "components"].includes(section)
      ? systemSectionTokens(draft.tokens, section as SparkSystemSection)
      : [];
  const groups =
    section === "type"
      ? typeGroups.map((g) => ({
          name: g.name,
          tokens: g.styles,
          family: g.family,
        }))
      : Array.from(
          new Set(categoryTokens.map((t) => t.group ?? currentSection.label)),
        ).map((name) => ({
          name,
          tokens: categoryTokens.filter(
            (t) => (t.group ?? currentSection.label) === name,
          ),
          family: undefined,
        }));
  const fileInfo = draft?.files.find((f) => f.path === file),
    folderFiles = (draft?.files ?? []).filter(
      (f) =>
        f.path.startsWith(folder ? `${folder}/` : "") &&
        !f.path.slice(folder ? folder.length + 1 : 0).includes("/") &&
        matches(f.path),
    );
  const folders = Array.from(
    new Set(
      (draft?.files ?? [])
        .filter((f) => f.path.startsWith(folder ? `${folder}/` : ""))
        .map((f) => f.path.slice(folder ? folder.length + 1 : 0))
        .filter((p) => p.includes("/"))
        .map((p) => p.split("/")[0]),
    ),
  ).filter((f) => matches(f));
  return (
    <section
      className={`ds-workbench ${sidebar ? "" : "ds-sidebar-hidden"}`}
      aria-label={text("设计系统工作台", "Design system workbench")}
      style={{ display: visible ? undefined : "none" }}
    >
      <header className="ds-toolbar">
        <button
          className="ds-menu"
          onClick={() => setSidebar(!sidebar)}
          aria-label={text("切换导航", "Toggle sections")}
        >
          <IconLayout size={18} />
        </button>
        <select
          aria-label={text("设计系统", "Design system")}
          value={document?.id ?? ""}
          onChange={(e) => void open(e.target.value)}
          disabled={busy}
        >
          <option value="" disabled>
            {text("选择设计系统", "Select a design system")}
          </option>
          {library.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button
          aria-label={text("新建", "New")}
          title={text("新建设计系统", "New design system")}
          onClick={() => {
            setName("");
            setSlug("");
            setCreating(true);
          }}
          disabled={busy}
        >
          <IconPlus size={16} />
          <span>{text("新建", "New")}</span>
        </button>
        <button
          aria-label={text("导入", "Import")}
          title={text("导入设计系统文件夹", "Import a design system folder")}
          onClick={() => importRef.current?.click()}
          disabled={busy}
        >
          <IconUpload size={16} />
          <span>{text("导入", "Import")}</span>
        </button>
        <div className="ds-toolbar-end">
          {draft && (
            <>
              <button
                aria-label={text("应用", "Apply")}
                onClick={() => void apply()}
                disabled={busy}
                title={text(
                  "让画布使用这套 Token 和组件",
                  "Use these tokens and components on the canvas",
                )}
              >
                <IconCheck size={16} />
                <span>{text("应用", "Apply")}</span>
              </button>
              <button
                aria-label={text("导出设计系统", "Export design system")}
                onClick={() => void exportSystem()}
                disabled={busy}
              >
                <IconDownload size={17} />
              </button>
              <button
                aria-label={chatMode ? "Chat" : "Copy context"}
                onClick={() =>
                  void run(async () => {
                    if (dirty || fileDirty) await save();
                    await onChat(
                      `Use the design-system skill.\nDesign system: design/ds/${draft.id}/\nSection: ${currentSection.label}\n${file ? `Selected file: ${file}\n` : ""}Read README.md, tokens.json, component props and usage notes before editing. Preserve current user edits.\n\nRequested change: `,
                    );
                    setStatus(
                      chatMode
                        ? text("已打开对话输入框", "Opened the chat composer")
                        : text("上下文已复制", "Context copied"),
                    );
                  })
                }
                disabled={busy}
              >
                <IconMessagePlus size={17} />
              </button>
              <button
                className="ds-primary"
                onClick={() => void run(save)}
                disabled={busy || (!dirty && !fileDirty)}
              >
                {busy ? (
                  <IconLoader2 className="spark-loading-icon" size={16} />
                ) : null}
                {text("保存", "Save")}
                {dirty || fileDirty ? " •" : ""}
              </button>
            </>
          )}
        </div>
      </header>
      <input
        ref={importRef}
        className="ds-hidden"
        type="file"
        multiple
        {...({ webkitdirectory: "" } as Record<string, string>)}
        onChange={(e) => void selectedFiles(e, true)}
      />
      <input
        ref={uploadRef}
        className="ds-hidden"
        type="file"
        multiple
        accept=".html,.css,.js,.mjs,.jsx,.tsx,.ts,.json,.md,.txt,.svg,.png,.jpg,.jpeg,.webp,.gif,.avif,.woff,.woff2,.ttf,.otf"
        onChange={(e) => void selectedFiles(e, false)}
      />
      <aside className="ds-sidebar">
        <label className="ds-search">
          <IconSearch size={16} />
          <input
            type="search"
            placeholder={text("搜索", "Search")}
            aria-label={text("搜索设计系统", "Search design system")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <nav aria-label={text("分类", "Sections")}>
          {sections.map((s) => (
            <button
              key={s.id}
              aria-current={section === s.id ? "page" : undefined}
              onClick={() => {
                setSection(s.id);
                setNote("");
                setSidebar(true);
              }}
            >
              <s.icon size={18} />
              <span>{text(s.zh, s.label)}</span>
              {s.id === "files" && <small>{draft?.files.length ?? 0}</small>}
            </button>
          ))}
        </nav>
        <footer>
          {draft ? (
            <>
              <span>{draft.name}</span>
              <small>
                {draft.files.length} {text("个文件", "files")} ·{" "}
                {(
                  draft.files.reduce((sum, f) => sum + f.size, 0) / 1024
                ).toFixed(0)}{" "}
                KB
              </small>
            </>
          ) : (
            text("本地设计系统库", "Local design system library")
          )}
        </footer>
      </aside>
      <main
        className="ds-main"
        aria-busy={busy}
        {...(busy ? { inert: "" } : {})}
      >
        {(error || status) && (
          <div
            className={`ds-notice ${error ? "ds-error" : ""}`}
            role={error ? "alert" : "status"}
          >
            <span>{error || status}</span>
            {error && draft && (
              <>
                <button
                  onClick={() =>
                    downloadDesignFile(
                      `${draft.id}-draft.json`,
                      JSON.stringify(
                        {
                          tokens: draft.tokens,
                          readme: draft.readme,
                          ...(fileDirty ? { file, source: fileSource } : {}),
                        },
                        null,
                        2,
                      ),
                      "application/json",
                    )
                  }
                >
                  {text("下载草稿", "Download draft")}
                </button>
                <button
                  onClick={() =>
                    void run(async () => {
                      accept(
                        await jsonRequest<SparkSystemDocument>(
                          `${base}/${draft.id}`,
                        ),
                      );
                      setFile("");
                      setFileSource("");
                      setFileOriginal("");
                    })
                  }
                >
                  {text("加载最新版本", "Load latest")}
                </button>
              </>
            )}
            <button
              aria-label={text("关闭提示", "Dismiss notice")}
              onClick={() => {
                setError("");
                setStatus("");
              }}
            >
              <IconX size={16} />
            </button>
          </div>
        )}
        {removed && (
          <div className="ds-notice">
            <span>
              {text(
                "文件已移出设计系统",
                "File removed from the design system",
              )}
            </span>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const current = await jsonRequest<SparkSystemDocument>(
                    `${base}/${removed.id}`,
                  );
                  const restored = await jsonMutation<SparkSystemDocument>(
                    `${base}/${removed.id}/restore`,
                    "POST",
                    { expectedRevision: current.revision, ...removed },
                  );
                  accept(restored);
                  setRemoved(undefined);
                  setStatus(text("已恢复文件", "File restored"));
                })
              }
            >
              {text("撤销移除", "Undo removal")}
            </button>
          </div>
        )}
        {!draft ? (
          <div className="ds-empty">
            <IconBox size={36} />
            <h1>{text("你的设计系统库", "Your design system library")}</h1>
            <p>
              {text(
                "管理颜色、字体、组件和素材，让画布上的设计使用同一套规范。",
                "Manage tokens, components and assets for consistent designs on the canvas.",
              )}
            </p>
            <div>
              <button className="ds-primary" onClick={() => setCreating(true)}>
                <IconPlus size={17} />
                {text("新建设计系统", "New design system")}
              </button>
              <button onClick={() => importRef.current?.click()}>
                <IconUpload size={17} />
                {text("导入文件夹", "Import folder")}
              </button>
            </div>
            {library.map((item) => (
              <button key={item.id} onClick={() => void open(item.id)}>
                {item.name}
                {item.warning && <small>{item.warning}</small>}
              </button>
            ))}
          </div>
        ) : (
          <>
            {section === "overview" ? (
              <article className="ds-overview">
                <div
                  className="ds-cover"
                  style={{
                    background: theme === "dark" ? "#20201f" : "#fafaf8",
                  }}
                >
                  <span>{text("设计系统", "Design system")}</span>
                  <h1>{draft.name}</h1>
                  <div className="ds-cover-swatches">
                    {draft.tokens.color.tokens.slice(0, 6).map((t) => (
                      <i
                        key={t.name}
                        title={t.name}
                        style={{
                          background: String(
                            systemRecord(t.value) ? t.value[theme] : t.value,
                          ),
                        }}
                      />
                    ))}
                  </div>
                </div>
                <div className="ds-overview-body">
                  <div className="ds-inline-header">
                    <label>
                      {text("系统名称", "System name")}
                      <input
                        aria-label={text("系统名称", "System name")}
                        value={draft.tokens.name}
                        onChange={(e) => {
                          const name = e.target.value;
                          setDraft({
                            ...draft,
                            name,
                            tokens: { ...draft.tokens, name },
                          });
                        }}
                      />
                    </label>
                    <button onClick={() => setReadmeEdit(!readmeEdit)}>
                      <IconCode size={16} />
                      {readmeEdit
                        ? text("预览", "Preview")
                        : text("编辑说明", "Edit overview")}
                    </button>
                  </div>
                  {readmeEdit ? (
                    <textarea
                      className="ds-readme-editor"
                      aria-label="README"
                      value={draft.readme}
                      onChange={(e) =>
                        setDraft({ ...draft, readme: e.target.value })
                      }
                    />
                  ) : (
                    <Readme source={draft.readme} />
                  )}
                  <div className="ds-summary">
                    {sections.slice(1, 9).map((s) => (
                      <button key={s.id} onClick={() => setSection(s.id)}>
                        <s.icon size={18} />
                        <strong>
                          {
                            systemSectionTokens(
                              draft.tokens,
                              s.id as SparkSystemSection,
                            ).length
                          }
                        </strong>
                        <span>{text(s.zh, s.label)}</span>
                      </button>
                    ))}
                  </div>
                  {draft.warnings.length > 0 && (
                    <div className="ds-warnings">
                      <h3>{text("需要检查", "Needs attention")}</h3>
                      {draft.warnings.map((w) => (
                        <p key={w}>{w}</p>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ) : [
                "color",
                "type",
                "space",
                "radius",
                "shadow",
                "size",
                "layout",
                "leading",
              ].includes(section) ? (
              <div className="ds-token-page">
                <header className="ds-section-header">
                  <h1>{text(currentSection.zh, currentSection.label)}</h1>
                  <div>
                    {section === "color" && (
                      <select
                        aria-label={text("Token 主题", "Token theme")}
                        value={theme}
                        onChange={(e) => setTheme(e.target.value)}
                      >
                        {draft.tokens.color.themes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {(section === "color" || section === "type") && (
                      <button onClick={() => newModal("group")}>
                        <IconPlus size={16} />
                        {text("添加分组", "Add group")}
                      </button>
                    )}
                    <button onClick={() => newModal("token")}>
                      <IconPlus size={16} />
                      {text("添加", "Add")}
                    </button>
                  </div>
                </header>
                {section === "color" && (
                  <div className="ds-meta-row">
                    <button onClick={() => newModal("theme")}>
                      <IconPlus size={14} />
                      {text("添加主题", "Add theme")}
                    </button>
                    <span>
                      {text(
                        "颜色可使用 {token-name} 引用",
                        "Colors can reference {token-name}",
                      )}
                    </span>
                    {draft.tokens.color.themes.length > 1 && (
                      <button
                        onClick={() => {
                          const remaining = draft.tokens.color.themes.filter(
                            (t) => t.id !== theme,
                          );
                          updateTokens((tokens) => {
                            tokens.color.themes = remaining;
                            for (const token of tokens.color.tokens)
                              if (systemRecord(token.value)) {
                                const next = { ...token.value };
                                delete next[theme];
                                token.value = next as Record<string, string>;
                              }
                          });
                          setTheme(remaining[0].id);
                        }}
                      >
                        {text("移除当前主题", "Remove theme")}
                      </button>
                    )}
                  </div>
                )}
                {section === "type" && (
                  <div className="ds-families">
                    <div className="ds-inline-header">
                      <h3>{text("字体家族", "Font families")}</h3>
                      <div>
                        <button onClick={() => newModal("family")}>
                          <IconPlus size={15} />
                          {text("添加字体", "Add family")}
                        </button>
                        <button
                          onClick={() => {
                            setFolder("fonts");
                            uploadRef.current?.click();
                          }}
                        >
                          <IconUpload size={15} />
                          {text("上传字体", "Upload font")}
                        </button>
                      </div>
                    </div>
                    {Object.entries(draft.tokens.type.families).map(
                      ([key, value]) => (
                        <label key={key}>
                          <code>{key}</code>
                          <input
                            aria-label={`${key} font family`}
                            value={value}
                            onChange={(e) =>
                              updateTokens((t) => {
                                t.type.families[key] = e.target.value;
                              })
                            }
                          />
                        </label>
                      ),
                    )}
                  </div>
                )}
                {groups.map((group) => (
                  <section className="ds-token-group" key={group.name}>
                    <header>
                      <input
                        className="ds-group-name"
                        aria-label={`${group.name} group name`}
                        defaultValue={group.name}
                        onBlur={(e) => {
                          const name = e.target.value.trim();
                          if (!name || name === group.name) return;
                          updateTokens((tokens) => {
                            if (section === "type") {
                              const target = tokens.type.groups.find(
                                (g) => g.name === group.name,
                              );
                              if (target) target.name = name;
                            } else
                              for (const token of tokens[
                                section as Exclude<SparkSystemSection, "type">
                              ].tokens)
                                if (
                                  (token.group ?? currentSection.label) ===
                                  group.name
                                )
                                  token.group = name;
                          });
                        }}
                      />
                      {section === "type" && (
                        <select
                          aria-label={`${group.name} family`}
                          value={group.family ?? ""}
                          onChange={(e) =>
                            updateTokens((t) => {
                              const g = t.type.groups.find(
                                (v) => v.name === group.name,
                              );
                              if (g) g.family = e.target.value;
                            })
                          }
                        >
                          {Object.keys(draft.tokens.type.families).map((f) => (
                            <option key={f}>{f}</option>
                          ))}
                        </select>
                      )}
                      <button
                        aria-label={`Remove group ${group.name}`}
                        onClick={() =>
                          updateTokens((tokens) => {
                            if (section === "type")
                              tokens.type.groups = tokens.type.groups.filter(
                                (g) => g.name !== group.name,
                              );
                            else
                              tokens[
                                section as Exclude<SparkSystemSection, "type">
                              ].tokens = tokens[
                                section as Exclude<SparkSystemSection, "type">
                              ].tokens.filter(
                                (t) =>
                                  (t.group ?? currentSection.label) !==
                                  group.name,
                              );
                          })
                        }
                      >
                        <IconTrash size={15} />
                      </button>
                    </header>
                    <div className="ds-table-heading">
                      <span>{text("名称", "Name")}</span>
                      <span>
                        {section === "type"
                          ? text("预览及样式", "Preview and style")
                          : text("值", "Value")}
                      </span>
                      <span />
                    </div>
                    {group.tokens
                      .filter((t) => matches(t.name, String(t.notes ?? "")))
                      .map((token) => {
                        const value = systemRecord(token.value)
                          ? (token.value[theme] ?? "")
                          : (token.value ?? "");
                        return (
                          <div className="ds-token-entry" key={token.name}>
                            <div className="ds-token-row">
                              <input
                                className="ds-token-name"
                                aria-label={`${token.name} name`}
                                defaultValue={token.name}
                                onBlur={(e) => {
                                  if (e.target.value !== token.name)
                                    editToken(token, { name: e.target.value });
                                }}
                              />
                              {section === "type" ? (
                                <div className="ds-type-value">
                                  <span
                                    className="ds-type-sample"
                                    style={{
                                      fontSize: Math.min(
                                        Number(token.fontSize) || 16,
                                        56,
                                      ),
                                      fontFamily: previewFamily(
                                        draft.tokens.type.families[
                                          String(token.family ?? group.family)
                                        ],
                                      ),
                                      fontWeight:
                                        Number(token.fontWeight) || 400,
                                    }}
                                  >
                                    The quick brown fox · 中文字样
                                  </span>
                                  <div>
                                    {[
                                      "fontSize",
                                      "fontWeight",
                                      "lineHeight",
                                      "letterSpacing",
                                    ].map((field) => (
                                      <label key={field}>
                                        {
                                          (
                                            {
                                              fontSize: text("字号", "Size"),
                                              fontWeight: text(
                                                "字重",
                                                "Weight",
                                              ),
                                              lineHeight: text(
                                                "行高",
                                                "Leading",
                                              ),
                                              letterSpacing: text(
                                                "字距",
                                                "Tracking",
                                              ),
                                            } as Record<string, string>
                                          )[field]
                                        }
                                        <input
                                          type="number"
                                          step={
                                            field === "lineHeight" ||
                                            field === "letterSpacing"
                                              ? "0.05"
                                              : "1"
                                          }
                                          aria-label={`${token.name} ${field}`}
                                          value={String(token[field] ?? "")}
                                          onChange={(e) =>
                                            editToken(token, {
                                              [field]:
                                                e.target.value === ""
                                                  ? undefined
                                                  : Number(e.target.value),
                                            })
                                          }
                                        />
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              ) : (
                                <div className="ds-value">
                                  {section === "color" && (
                                    <label
                                      className="ds-color-swatch"
                                      style={{ background: String(value) }}
                                    >
                                      <input
                                        type="color"
                                        aria-label={`${token.name} picker`}
                                        value={
                                          /^#[a-f\d]{6}$/i.test(String(value))
                                            ? String(value)
                                            : "#808080"
                                        }
                                        onChange={(e) =>
                                          editToken(token, {
                                            value: {
                                              ...(systemRecord(token.value)
                                                ? token.value
                                                : {}),
                                              [theme]: e.target.value,
                                            },
                                          })
                                        }
                                      />
                                    </label>
                                  )}
                                  {section === "shadow" && (
                                    <i
                                      className="ds-shadow-preview"
                                      style={{ boxShadow: String(value) }}
                                    />
                                  )}
                                  <input
                                    aria-label={`${token.name} value`}
                                    value={String(value)}
                                    type={
                                      ["space", "radius", "leading"].includes(
                                        section,
                                      )
                                        ? "number"
                                        : "text"
                                    }
                                    step={
                                      section === "leading" ? "0.05" : undefined
                                    }
                                    onChange={(e) =>
                                      editToken(token, {
                                        value:
                                          section === "color"
                                            ? {
                                                ...(systemRecord(token.value)
                                                  ? token.value
                                                  : {}),
                                                [theme]: e.target.value,
                                              }
                                            : [
                                                  "space",
                                                  "radius",
                                                  "leading",
                                                ].includes(section)
                                              ? e.target.value === ""
                                                ? ""
                                                : Number(e.target.value)
                                              : e.target.value,
                                      })
                                    }
                                  />
                                  {["space", "radius"].includes(section) && (
                                    <small>px</small>
                                  )}
                                </div>
                              )}
                              <div className="ds-row-actions">
                                <button
                                  className={token.notes ? "ds-has-note" : ""}
                                  aria-label={`Usage notes: ${token.name}`}
                                  aria-expanded={note === token.name}
                                  onClick={() =>
                                    setNote(
                                      note === token.name ? "" : token.name,
                                    )
                                  }
                                >
                                  <IconNote size={16} />
                                </button>
                                <button
                                  aria-label={`Remove ${token.name}`}
                                  onClick={() => removeToken(token)}
                                >
                                  <IconTrash size={15} />
                                </button>
                              </div>
                            </div>
                            {note === token.name && (
                              <label className="ds-usage-notes">
                                {text("使用备注", "Usage notes")}
                                <textarea
                                  autoFocus
                                  aria-label={`Notes for ${token.name}`}
                                  value={String(token.notes ?? "")}
                                  onChange={(e) =>
                                    editToken(token, { notes: e.target.value })
                                  }
                                />
                              </label>
                            )}
                          </div>
                        );
                      })}
                    {!group.tokens.length && (
                      <p className="ds-inline-empty">
                        {text(
                          "还没有 Token，点击添加开始。",
                          "No tokens yet. Add one to get started.",
                        )}
                      </p>
                    )}
                  </section>
                ))}
                {!groups.length && (
                  <p className="ds-inline-empty">
                    {text(
                      "这个分类还没有 Token。",
                      "No tokens in this category yet.",
                    )}
                  </p>
                )}
              </div>
            ) : section === "components" ? (
              <div className="ds-component-page">
                <header className="ds-section-header">
                  <h1>{text("组件", "Components")}</h1>
                  <div>
                    <select
                      aria-label="Preview theme"
                      value={theme}
                      onChange={(e) => setTheme(e.target.value)}
                    >
                      {draft.tokens.color.themes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          if (dirty || fileDirty) await save();
                          const current = await jsonRequest<SparkSystemDocument>(
                            `${base}/${draft.id}`,
                          );
                          accept(
                            await jsonMutation<SparkSystemDocument>(
                              `${base}/${draft.id}/compile`,
                              "POST",
                              { expectedRevision: current.revision },
                            ),
                          );
                          setStatus(text("组件已编译", "Components compiled"));
                        })
                      }
                    >
                      <IconCode size={16} />
                      {text("编译", "Compile")}
                    </button>
                  </div>
                </header>
                {draft.components
                  .filter((c) => matches(c.name, c.notes))
                  .map((c) => (
                    <article className="ds-component" key={c.preview}>
                      <header>
                        <div>
                          <h2>{c.name}</h2>
                          <code>{c.preview}</code>
                        </div>
                        <button
                          onClick={() => void apply(c.preview)}
                          disabled={busy}
                        >
                          <IconPlus size={16} />
                          {text("放到画布", "Use on canvas")}
                        </button>
                      </header>
                      {visible && (
                        <ComponentPreview
                          key={`${c.preview}:${document?.revision}:${theme}`}
                          title={`${c.name} preview`}
                          url={`${resource(c.preview)}?theme=${encodeURIComponent(theme)}`}
                          width={c.width}
                          height={c.height}
                        />
                      )}
                      <footer>
                        <span>
                          {c.notes ||
                            text(
                              "添加组件的 .prompt.md 文件，记录用法和限制。",
                              "Add a component .prompt.md file for usage and constraints.",
                            )}
                        </span>
                        <button
                          onClick={() => {
                            setFile(c.preview);
                            setSection("files");
                            setSourceMode(true);
                          }}
                        >
                          {text("查看源码", "View source")}
                          <IconChevronRight size={15} />
                        </button>
                      </footer>
                    </article>
                  ))}
                {!draft.components.length && (
                  <p className="ds-inline-empty">
                    {text(
                      "将组件源码和 preview.html 放进 components/ 文件夹。",
                      "Add component source and preview.html files under components/.",
                    )}
                  </p>
                )}
              </div>
            ) : section === "assets" ? (
              <div className="ds-assets-page">
                <header className="ds-section-header">
                  <h1>{text("素材", "Assets")}</h1>
                  <div>
                    <button onClick={() => newModal("asset")}>
                      <IconPlus size={16} />
                      {text("新建素材集", "New set")}
                    </button>
                    <button
                      onClick={() => {
                        setFolder("assets");
                        uploadRef.current?.click();
                      }}
                    >
                      <IconUpload size={16} />
                      {text("上传文件", "Upload files")}
                    </button>
                  </div>
                </header>
                {Array.from(
                  new Set(
                    draft.files
                      .filter((f) => f.kind === "image" || f.kind === "font")
                      .map(
                        (f) =>
                          f.path.split("/").slice(0, -1).join("/") || "assets",
                      ),
                  ),
                ).map((set) => (
                  <section className="ds-asset-set" key={set}>
                    <header>
                      <h2>{set}</h2>
                      <button
                        aria-label={`Upload to ${set}`}
                        onClick={() => {
                          setFolder(set);
                          uploadRef.current?.click();
                        }}
                      >
                        <IconPlus size={16} />
                      </button>
                    </header>
                    <div className="ds-asset-grid">
                      {draft.files
                        .filter(
                          (f) =>
                            (f.kind === "image" || f.kind === "font") &&
                            f.path.split("/").slice(0, -1).join("/") === set &&
                            matches(f.path),
                        )
                        .map((f) => (
                          <button
                            key={f.path}
                            onClick={() => {
                              setFile(f.path);
                              setSection("files");
                              setSourceMode(false);
                            }}
                          >
                            {f.kind === "image" ? (
                              <img
                                loading="lazy"
                                src={`${resource(f.path)}?raw=1`}
                                alt={f.path}
                              />
                            ) : (
                              <div className="ds-font-tile">Aa</div>
                            )}
                            <span>{f.path.split("/").at(-1)}</span>
                            <small>{(f.size / 1024).toFixed(1)} KB</small>
                          </button>
                        ))}
                    </div>
                  </section>
                ))}
                {!draft.files.some(
                  (f) => f.kind === "image" || f.kind === "font",
                ) && (
                  <div className="ds-inline-empty">
                    {text(
                      "上传品牌标识、图片或字体。素材保存在当前工作区。",
                      "Upload logos, images or fonts. Resources stay in this workspace.",
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div
                className={`ds-files-page ${file ? "ds-file-selected" : ""}`}
              >
                <div className="ds-file-list">
                  <header className="ds-files-header">
                    <h1>{text("文件", "Files")}</h1>
                    <button
                      onClick={() => uploadRef.current?.click()}
                      aria-label={text("上传文件", "Upload files")}
                    >
                      <IconUpload size={16} />
                    </button>
                  </header>
                  <div className="ds-breadcrumb">
                    <button onClick={() => setFolder("")}>{draft.name}</button>
                    {folder && (
                      <>
                        <IconChevronRight size={13} />
                        <button
                          onClick={() =>
                            setFolder(folder.split("/").slice(0, -1).join("/"))
                          }
                        >
                          <IconArrowLeft size={13} />
                          {folder}
                        </button>
                      </>
                    )}
                  </div>
                  {folders.length > 0 && (
                    <div className="ds-file-section-title">
                      {text("文件夹", "Folders")}
                    </div>
                  )}
                  {folders.map((f) => (
                    <button
                      className="ds-file-row"
                      key={f}
                      onClick={() => {
                        setFolder(folder ? `${folder}/${f}` : f);
                        setFile("");
                      }}
                    >
                      <IconChevronRight size={13} />
                      <IconFolder size={31} />
                      <span>
                        <strong>{f}</strong>
                        <small>
                          {text("文件夹", "Folder")} ·{" "}
                          {
                            draft.files.filter((v) =>
                              v.path.startsWith(
                                folder ? `${folder}/${f}/` : `${f}/`,
                              ),
                            ).length
                          }{" "}
                          {text("个文件", "files")}
                        </small>
                      </span>
                    </button>
                  ))}
                  <div className="ds-file-section-title">
                    {text("文件", "Documents")}
                  </div>
                  {folderFiles.map((f) => (
                    <button
                      className={`ds-file-row ${file === f.path ? "ds-active-file" : ""}`}
                      key={f.path}
                      onClick={() => {
                        if (fileDirty) {
                          setError(
                            text(
                              "先保存当前文件的修改，再选择其他文件。",
                              "Save the current file before selecting another.",
                            ),
                          );
                          return;
                        }
                        setFile(f.path);
                        setSourceMode(false);
                      }}
                    >
                      {f.kind === "image" ? (
                        <IconPhoto size={31} />
                      ) : f.kind === "source" ? (
                        <IconCode size={31} />
                      ) : (
                        <IconBook size={31} />
                      )}
                      <span>
                        <strong>{f.path.split("/").at(-1)}</strong>
                        <small>
                          {f.kind}{" "}
                          {f.path === "tokens.json"
                            ? ` · ${text("显示在颜色等分类中", "Shown in token sections")}`
                            : ""}
                        </small>
                      </span>
                      <small>{(f.size / 1024).toFixed(1)} KB</small>
                    </button>
                  ))}
                  {!folders.length && !folderFiles.length && (
                    <p className="ds-inline-empty">
                      {text("没有匹配的文件", "No matching files")}
                    </p>
                  )}
                </div>
                {file && fileInfo && (
                  <aside className="ds-file-detail">
                    <header>
                      <span>{file.split("/").at(-1)}</span>
                      <button
                        aria-label={text("关闭文件详情", "Close file details")}
                        onClick={() => {
                          if (!fileDirty) setFile("");
                          else
                            setError(
                              text("请先保存文件", "Save the file first."),
                            );
                        }}
                      >
                        <IconX size={17} />
                      </button>
                    </header>
                    <div className="ds-file-preview">
                      {fileInfo.kind === "image" && !sourceMode ? (
                        <img src={`${resource(file)}?raw=1`} alt={file} />
                      ) : file.endsWith(".html") && !sourceMode ? (
                        visible && (
                          <iframe
                            sandbox="allow-scripts"
                            title="File preview"
                            src={`${resource(file)}?theme=${theme}`}
                          />
                        )
                      ) : isSparkSystemTextFile(file) ? (
                        sourceMode ? (
                          <textarea
                            aria-label="File source"
                            spellCheck={false}
                            value={fileSource}
                            onChange={(e) => setFileSource(e.target.value)}
                          />
                        ) : (
                          <pre>{fileSource}</pre>
                        )
                      ) : (
                        <div className="ds-font-tile">Aa</div>
                      )}
                    </div>
                    <div className="ds-file-metadata">
                      <h2>{file.split("/").at(-1)}</h2>
                      <p>
                        {(fileInfo.size / 1024).toFixed(1)} KB · {fileInfo.kind}
                      </p>
                      <button
                        onClick={() =>
                          void run(async () => {
                            const res = await canvasFetch(`${resource(file)}?raw=1`);
                            if (!res.ok) throw new Error("Download failed.");
                            downloadDesignFile(
                              file.split("/").at(-1)!,
                              await res.blob(),
                            );
                          })
                        }
                      >
                        <IconDownload size={16} />
                        {text("下载", "Download")}
                      </button>
                      {isSparkSystemTextFile(file) && (
                        <button onClick={() => setSourceMode(!sourceMode)}>
                          <IconCode size={16} />
                          {sourceMode
                            ? text("预览", "Preview")
                            : text("编辑源码", "Edit source")}
                        </button>
                      )}
                      {file === "tokens.json" && (
                        <button onClick={() => setSection("color")}>
                          {text("前往颜色", "Go to Colors")}
                          <IconChevronRight size={15} />
                        </button>
                      )}
                      {!["tokens.json", "tokens.css"].includes(file) && (
                        <button
                          onClick={() =>
                            void run(async () => {
                              if (dirty || fileDirty) await save();
                              const result = await jsonMutation<{
                                document: SparkSystemDocument;
                                recovery: string;
                                path: string;
                              }>(`${base}/${draft.id}/remove`, "POST", {
                                expectedRevision: (
                                  await jsonRequest<SparkSystemDocument>(
                                    `${base}/${draft.id}`,
                                  )
                                ).revision,
                                paths: [file],
                              });
                              accept(result.document);
                              setRemoved({
                                id: draft.id,
                                recovery: result.recovery,
                                path: result.path,
                              });
                              setFile("");
                            })
                          }
                        >
                          <IconTrash size={15} />
                          {text("移除文件", "Remove file")}
                        </button>
                      )}
                    </div>
                  </aside>
                )}
              </div>
            )}
          </>
        )}
      </main>
      {creating && (
        <Dialog
          title={text("新建设计系统", "New design system")}
          onClose={() => setCreating(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label>
              {text("名称", "Name")}
              <input
                autoFocus
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (
                    !slug ||
                    slug === name.toLowerCase().replace(/[^a-z0-9-]/g, "-")
                  )
                    setSlug(
                      e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
                    );
                }}
              />
            </label>
            <label>
              {text("文件夹名", "Folder name")}
              <input
                required
                pattern="[a-z][a-z0-9-]{0,63}"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              />
              <small>design/ds/{slug || "my-system"}/</small>
            </label>
            <p>
              {text(
                "包含一套可编辑的基础 Token 和按钮组件。",
                "Includes editable foundation tokens and a button component.",
              )}
            </p>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button type="button" onClick={() => setCreating(false)}>
                {text("取消", "Cancel")}
              </button>
              <button className="ds-primary" disabled={busy} type="submit">
                {text("创建", "Create")}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
      {modal && (
        <Dialog
          title={
            modal === "theme"
              ? text("添加主题", "Add theme")
              : modal === "family"
                ? text("添加字体家族", "Add font family")
                : modal === "group"
                  ? text("添加分组", "Add group")
                  : modal === "asset"
                    ? text("新建素材集", "New asset set")
                    : text("添加 Token", "Add token")
          }
          onClose={() => setModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (modal === "asset") {
                setFolder(`assets/${newName.replace(/[^\w-]/g, "-")}`);
                setModal(null);
                uploadRef.current?.click();
              } else
                try {
                  addToken();
                } catch (e) {
                  setError(String(e));
                }
            }}
          >
            <label>
              {text("名称", "Name")}
              <input
                required
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            {modal !== "group" && modal !== "asset" && (
              <label>
                {modal === "theme"
                  ? text("显示名称", "Display name")
                  : text("值", "Value")}
                <input
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder={
                    section === "color"
                      ? "#808080"
                      : section === "type"
                        ? "16"
                        : ""
                  }
                />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <footer>
              <button type="button" onClick={() => setModal(null)}>
                {text("取消", "Cancel")}
              </button>
              <button className="ds-primary" type="submit">
                {modal === "asset"
                  ? text("选择文件", "Choose files")
                  : text("添加", "Add")}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </section>
  );
}
