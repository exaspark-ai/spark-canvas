import assert from "node:assert/strict";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { buildSync } from "esbuild";
import { createDesignSource, nextDesignArtboardFile } from "../design/designDocument";
import { render } from "./designRuntimeHarness";

const script = (code: string) => `<script type="text/x-dc" data-dc-script>${code}</script>`;

test("a template's scope is its props with renderVals() over them", async () => {
  const source = `<x-dc><p id="a">{{title}}</p><p id="b">{{count}}</p><p id="c">{{missing}}</p></x-dc>${script("class Component extends DCLogic { renderVals() { return { count: this.props.count + 1 }; } }")}`;
  const preview = await render(source, { "Home.dc.html": source }, { props: { title: "from props", count: 1 } });
  assert.equal(preview.text("#a"), "from props");
  assert.equal(preview.text("#b"), "2");
  assert.equal(preview.text("#c"), "");
  assert.deepEqual(preview.errors(), []);
});

test("holes read paths, indexes, literals, ! and equality; null, booleans and undefined render nothing; the rest is empty, not an error", async () => {
  const source = `<x-dc><p id="path">{{ user.name }}</p><p id="idx">{{ list.0.label }}-{{ list[i].label }}-{{ map["k"] }}</p>
<p id="lit">{{ 'quoted' }}|{{ 12 }}|{{ true }}|{{ false }}|{{ null }}|{{ undefined }}|{{ nothing }}</p>
<sc-if value="{{ !off }}"><p id="not">not off</p></sc-if><sc-if value="{{ kind == 'a' }}"><p id="eq">is a</p></sc-if><sc-if value="{{ (kind !== 'a') }}"><p id="neq">no</p></sc-if>
<sc-for list="{{ list }}" as="item"><i class="row">{{ $index }}:{{ item.label }}</i></sc-for><p id="bad">[{{ a + b }}][{{ fn() }}][{{ a ?? 1 }}]</p></x-dc>`;
  const props = { user: { name: "Ann" }, list: [{ label: "One" }, { label: "Two" }], i: 1, map: { k: "K" }, off: false, kind: "a", a: 1, b: 2 };
  const preview = await render(source, { "Home.dc.html": source }, { props });
  assert.equal(preview.text("#path"), "Ann");
  assert.equal(preview.text("#idx"), "One-Two-K");
  assert.equal(preview.text("#lit"), "quoted|12|||||");
  assert.ok(preview.document.querySelector("#not") && preview.document.querySelector("#eq"));
  assert.equal(preview.document.querySelector("#neq"), null);
  assert.deepEqual([...preview.document.querySelectorAll(".row")].map(row => row.textContent), ["0:One", "1:Two"]);
  assert.equal(preview.text("#bad"), "[][][]");
  assert.deepEqual(preview.errors(), []);
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("an import is named by name or component, gets its attributes as camelCase props, a dc-props spread and its content as children", async () => {
  const source = `<x-dc>
<dc-import id="a" name="Card" aria-label="Label" itemTitle="Camel" dc-props="{{spread}}" extra="own" onPick="{{pick}}" style="position:absolute; left:5px; color:red"><b id="inner">inside</b></dc-import>
<dc-import component="Card" id="b"></dc-import><output id="log"></output></x-dc>${script('class Component extends DCLogic { renderVals() { return { spread: { fromSpread: "S", extra: "spread" }, pick: () => { document.getElementById("log").textContent = "picked"; } }; } }')}`;
  const files = {
    "Home.dc.html": source,
    "Card.dc.html": '<x-dc><div class="card">{{ariaLabel}}|{{itemTitle}}|{{extra}}|{{fromSpread}}|<span class="kids">{{children}}</span><button onClick="{{onPick}}">pick</button></div></x-dc>',
  };
  const preview = await render(source, files);
  const cards = [...preview.document.querySelectorAll(".card")];
  assert.equal(cards.length, 2);
  assert.equal(cards[0]!.querySelector(".kids")!.textContent, "inside");
  assert.equal(preview.document.querySelector("#inner")!.textContent, "inside");
  assert.equal(cards[0]!.textContent!.replace("inside", "").replace("pick", ""), "Label|Camel|own|S|");
  assert.equal(cards[1]!.textContent!.replace("pick", ""), "||||");
  const hosts = [...preview.document.querySelectorAll(".sc-host")];
  assert.deepEqual(hosts.map(host => host.getAttribute("data-sc-name")), ["Card", "Card"]);
  assert.equal(hosts[0]!.getAttribute("style"), "position:absolute;left:5px", "an import's own style keeps only where its box sits and how big it is");
  assert.equal(hosts[1]!.getAttribute("style"), null);
  preview.click(".card button");
  assert.equal(preview.text("#log"), "picked", "a function passes through as it is");
  assert.deepEqual(preview.errors(), []);
});

test("a circular import shows an error where it happens, and the rest still renders", async () => {
  const source = '<x-dc><p id="ok">ok</p><dc-import name="B"></dc-import></x-dc>';
  const preview = await render(source, { "Home.dc.html": source, "B.dc.html": '<x-dc><dc-import name="Home"></dc-import></x-dc>' });
  assert.equal(preview.text("#ok"), "ok");
  assert.equal(preview.text(".sc-placeholder-error"), "circular import: Home → B → Home");
  assert.ok(preview.document.querySelector(".sc-host.sc-has-error"));
  assert.deepEqual(preview.errors(), ["B: circular import: Home → B → Home"]);
});

test("an import that cannot load shows a placeholder the size hint-size gives it", async () => {
  const source = '<x-dc><p id="ok">ok</p><dc-import name="Missing" hint-size="200px,80px"></dc-import><dc-import name="AlsoMissing"></dc-import></x-dc>';
  const preview = await render(source, { "Home.dc.html": source });
  assert.equal(preview.text("#ok"), "ok");
  const [sized, plain] = [...preview.document.querySelectorAll(".sc-placeholder-error")];
  assert.match(sized!.getAttribute("style")!, /width:200px;height:80px/);
  assert.match(plain!.getAttribute("style")!, /width:100%;height:60px/);
  assert.deepEqual(preview.errors(), ["Home: Imported artboard not found: Missing.dc.html", "Home: Imported artboard not found: AlsoMissing.dc.html"]);
});

test("attributes: a lone hole passes its value on, mixed text interpolates, class and for map, styles tolerate camelCase and !important", async () => {
  const source = `<x-dc><a id="mixed" data-x="a {{p}} b {{missing}} c {{flag}}" title="{{ctx.title}}" data-fn="{{fn}}">x</a>
<label id="lab" class="c1 {{cls}}" for="field">L</label><input id="field">
<div id="styled" style="fontSize: 12px; color: red !important; --accent: #123; padding: {{pad}}px"></div><div id="obj" style="{{box}}"></div></x-dc>`;
  const props = { fn: () => 1, ctx: { title: "T" }, p: "P", flag: true, cls: "c2", pad: 4, box: { fontSize: 14, opacity: 0.5, lineHeight: 1.4 } };
  const preview = await render(source, { "Home.dc.html": source }, { props });
  const mixed = preview.document.querySelector("#mixed")!;
  assert.equal(mixed.getAttribute("data-x"), "a P b  c true");
  assert.equal(mixed.getAttribute("title"), "T");
  assert.equal(mixed.hasAttribute("data-fn"), false, "a function is no attribute value");
  assert.equal(preview.document.querySelector("#lab")!.getAttribute("class"), "c1 c2");
  assert.equal(preview.document.querySelector("#lab")!.getAttribute("for"), "field");
  assert.equal(preview.document.querySelector("#styled")!.getAttribute("style"), "font-size:12px;color:red !important;--accent:#123;padding:4px");
  assert.equal(preview.document.querySelector("#obj")!.getAttribute("style"), "font-size:14px;opacity:0.5;line-height:1.4");
  assert.deepEqual(preview.errors(), []);
});

test("value and checked are always values; a literal checked is only the default", async () => {
  const source = `<x-dc><input id="v1" value="{{missing}}"><input id="v2" value="{{given}}"><input id="v3" value="literal">
<input id="c1" type="checkbox" checked><input id="c2" type="checkbox" checked="{{on}}"><input id="c3" type="checkbox" checked="{{off}}"></x-dc>`;
  const preview = await render(source, { "Home.dc.html": source }, { props: { given: "given", on: true, off: false } });
  const value = (id: string) => preview.document.querySelector(id)!.getAttribute("value");
  assert.deepEqual([value("#v1"), value("#v2"), value("#v3")], ["", "given", "literal"]);
  const checked = (id: string) => preview.document.querySelector(id)!.hasAttribute("checked");
  assert.deepEqual([checked("#c1"), checked("#c2"), checked("#c3")], [true, true, false]);
});

test("events follow React's names, and a ref takes a function or an object", async () => {
  const source = `<x-dc><output id="log"></output>
<button id="b1" onClick="{{hit}}">a</button><button id="b2" onclick="{{hit}}">b</button><button id="b3" onDoubleClick="{{hit}}">c</button><button id="b4" ondoubleclick="{{hit}}">d</button>
<input id="i1" onChange="{{hit}}"><select id="s1" onChange="{{hit}}"></select><input id="i2" onKeyDown="{{hit}}" onFocus="{{hit}}" onBlur="{{hit}}">
<div id="d1" onMouseEnter="{{hit}}" onPointerDown="{{hit}}" onTouchStart="{{hit}}" onDragStart="{{hit}}" onAnimationEnd="{{hit}}" onTransitionEnd="{{hit}}" onSubmit="{{hit}}"></div>
<span id="r1" ref="{{fnRef}}"></span><span id="r2" ref="{{objRef}}"></span></x-dc>${script(`class Component extends DCLogic {
  constructor(props) { super(props); this.objRef = { current: null }; }
  componentDidMount() { document.getElementById("log").textContent += "mounted:" + (this.objRef.current && this.objRef.current.id) + " "; }
  renderVals() { return { objRef: this.objRef, fnRef: (element) => element.setAttribute("data-ref", "fn"), hit: (event) => { document.getElementById("log").textContent += event.type + " "; } }; }
}`)}`;
  const preview = await render(source, { "Home.dc.html": source });
  for (const [selector, type] of [["#b1", "click"], ["#b2", "click"], ["#b3", "dblclick"], ["#b4", "dblclick"], ["#i1", "input"], ["#s1", "change"], ["#i2", "keydown"], ["#i2", "focusin"], ["#i2", "focusout"],
    ["#d1", "mouseenter"], ["#d1", "pointerdown"], ["#d1", "touchstart"], ["#d1", "dragstart"], ["#d1", "animationend"], ["#d1", "transitionend"], ["#d1", "submit"]] as const) preview.fire(selector, type);
  assert.equal(preview.text("#log"), "mounted:r2 click click dblclick dblclick input change keydown focusin focusout mouseenter pointerdown touchstart dragstart animationend transitionend submit ");
  assert.equal(preview.document.querySelector("#r1")!.getAttribute("data-ref"), "fn");
  assert.deepEqual(preview.errors(), []);
});

test("style-hover and every style-<pseudo> become one generated !important rule; style-before and style-after style the pseudo-elements", async () => {
  const source = `<x-dc><a id="h" style-hover="color: red; fontSize: 20px" style-focus="outline: 1px solid blue" style-before="content: 'x'" style-after="content: 'y'" style-first-child="margin:0">link</a><a id="h2" style-hover="color: red; fontSize: 20px">two</a></x-dc>`;
  const preview = await render(source, { "Home.dc.html": source });
  const sheet = preview.document.head.querySelector("style[data-spark-generated]")!.textContent!;
  const hover = /\.(spark-scp\d+):hover\{color:red !important;font-size:20px !important\}/.exec(sheet);
  assert.ok(hover, sheet);
  assert.match(sheet, /:focus\{outline:1px solid blue !important\}/);
  assert.match(sheet, /::before\{content:'x' !important\}/);
  assert.match(sheet, /::after\{content:'y' !important\}/);
  assert.match(sheet, /:first-child\{margin:0 !important\}/);
  const first = preview.document.querySelector("#h")!, second = preview.document.querySelector("#h2")!;
  assert.equal(first.getAttribute("class")!.split(" ").length, 5);
  assert.ok(first.getAttribute("class")!.split(" ").includes(hover![1]!));
  assert.equal(second.getAttribute("class"), hover![1], "the same rule is one class");
  assert.equal(first.hasAttribute("style-hover"), false);
});

test("an imported component's helmet runs in its importer once, and a stylesheet link in it is inlined from the project", async () => {
  const source = '<x-dc><helmet><style>.home{color:blue}</style></helmet><dc-import name="Card"></dc-import><dc-import name="Card"></dc-import></x-dc>';
  const preview = await render(source, {
    "Home.dc.html": source,
    "Card.dc.html": '<x-dc><helmet><style>.card{color:red}</style><link rel="stylesheet" href="card.css"></helmet><div class="card">C</div></x-dc>',
    "card.css": ".card-link{background:red}",
  });
  const styles = [...preview.document.head.querySelectorAll("style")].map(style => style.textContent);
  assert.equal(styles.filter(text => text === ".card{color:red}").length, 1, "two imports share one helmet");
  assert.equal(styles.filter(text => text === ".card-link{background:red}").length, 1, "the linked file is inlined");
  assert.ok(styles.includes(".home{color:blue}"));
  assert.equal(preview.document.head.querySelector("link"), null);
  assert.deepEqual(preview.errors(), []);
});

test("the new artboard skeleton is a fluid stage that renders", async () => {
  const skeleton = createDesignSource();
  assert.equal(skeleton, '<!doctype html>\n<html>\n<head><meta charset="utf-8"><script src="./support.js"></script></head>\n<body>\n<x-dc>\n  <helmet>\n    <style>\n      html, body { margin: 0; height: 100%; }\n      body { background: #ffffff; }\n    </style>\n  </helmet>\n  <section class="stage" style="width:100%;height:100vh"></section>\n</x-dc>\n</body>\n</html>\n');
  const preview = await render(skeleton, { "Home.dc.html": skeleton });
  assert.equal(preview.document.querySelector(".stage")!.getAttribute("style"), "width:100%;height:100vh");
  assert.ok(preview.document.head.textContent!.includes("html, body { margin: 0; height: 100%; }"));
  assert.deepEqual(preview.errors(), []);
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("a new artboard takes the first free Artboard name", () => {
  assert.equal(nextDesignArtboardFile([]), "Artboard.dc.html");
  assert.equal(nextDesignArtboardFile(["Artboard.dc.html", "Home.dc.html"]), "Artboard2.dc.html");
  assert.equal(nextDesignArtboardFile(["Artboard.dc.html", "Artboard3.dc.html"]), "Artboard2.dc.html");
  assert.equal(nextDesignArtboardFile(new Set(["Artboard.dc.html", "Artboard2.dc.html", "Artboard3.dc.html"])), "Artboard4.dc.html");
});

test("render errors are listed as `<name>: <message>` once per change, and the artboard renders what it can", async () => {
  const source = `<x-dc><p id="ok">{{title}}</p><dc-import name="Broken"></dc-import><dc-import name="Broken"></dc-import><dc-import name="Missing"></dc-import></x-dc>${script('class Component extends DCLogic { renderVals() { if (this.props.fail) throw new Error("fail " + this.props.fail); return {}; } }')}`;
  const preview = await render(source, {
    "Home.dc.html": source,
    "Broken.dc.html": `<x-dc>broken</x-dc>${script("class Component extends {")}`,
  }, { props: { title: "T", fail: "a" } });
  assert.equal(preview.text("#ok"), "T", "the template renders with its props when renderVals() throws");
  const errors = preview.errors()!;
  assert.equal(errors.length, 3);
  assert.equal(errors[0], "Home.renderVals(): fail a");
  assert.match(errors[1]!, /^Broken: /);
  assert.equal(errors[2], "Home: Imported artboard not found: Missing.dc.html");
  assert.equal(preview.errorReports().length, 1);
  // The board's own banner still gets the problem, after the ready message that would clear it.
  const kinds = preview.reports.map(message => message.type);
  assert.ok(kinds.indexOf("spark:design-ready") < kinds.indexOf("spark:design-error"));
  // An unchanged list is not posted again; a changed one is.
  preview.command({ command: "props", props: { title: "T2", fail: "a" } });
  await preview.settle();
  assert.equal(preview.text("#ok"), "T2");
  assert.equal(preview.errorReports().length, 1);
  preview.command({ command: "props", props: { title: "T2", fail: "b" } });
  await preview.settle();
  assert.equal(preview.errorReports().length, 2);
  assert.equal(preview.errors()![0], "Home.renderVals(): fail b");
  preview.command({ command: "props", props: { title: "T3" } });
  await preview.settle();
  assert.equal(preview.errors()!.every(message => !message.startsWith("Home.renderVals")), true);
});

test("render errors are capped at ten messages of at most 300 characters", async () => {
  const imports = Array.from({ length: 14 }, (_, index) => `<dc-import name="Gone${index}"></dc-import>`).join("");
  const source = `<x-dc>${imports}</x-dc>`;
  const many = await render(source, { "Home.dc.html": source });
  assert.equal(many.errors()!.length, 10);
  const long = `<x-dc><p>x</p></x-dc>${script(`class Component extends DCLogic { renderVals() { throw new Error("${"y".repeat(500)}"); } }`)}`;
  const preview = await render(long, { "Home.dc.html": long });
  assert.equal(preview.errors()![0]!.length, 300);
  assert.ok(preview.errors()![0]!.endsWith("…"));
});

test("a script that does not evaluate leaves the template rendering with its props", async () => {
  const source = `<x-dc><p id="t">{{title}}</p></x-dc>${script("class Component extends {")}`;
  const preview = await render(source, { "Home.dc.html": source }, { props: { title: "still here" } });
  assert.equal(preview.text("#t"), "still here");
  assert.match(preview.errors()![0]!, /^Home: /);
});

test("a board without a template reports why instead of rendering nothing", async () => {
  const preview = await render("<p>no template</p>", { "Home.dc.html": "<p>no template</p>" });
  assert.deepEqual(preview.errors(), ["Home: The artboard has no x-dc template: Home.dc.html"]);
  assert.ok(preview.reports.some(message => message.type === "spark:design-error"));
});

test("whitespace-only text between elements without a space is dropped", async () => {
  const source = "<x-dc><div id=\"row\"><span>a</span>\n<span>b</span> <span>c</span></div></x-dc>";
  const preview = await render(source, { "Home.dc.html": source });
  assert.equal(preview.text("#row"), "ab c");
});

test("the runtime helpers stay self-contained once the production build minifies them", async () => {
  const bundle = buildSync({ entryPoints: [new URL("../design/designRuntime.ts", import.meta.url).pathname], bundle: true, minify: true, write: false, format: "iife", globalName: "PreviewRuntime", target: "es2022" });
  const module = createContext({});
  runInContext(bundle.outputFiles[0]!.text, module);
  const source = '<x-dc><p id="a">{{ list[i].name }}</p><sc-if value="{{ !off }}"><b id="b">on</b></sc-if><button style-hover="color: red" onClick="{{hit}}" style="fontSize: 12px">go</button></x-dc>';
  const preview = await render(source, { "Home.dc.html": source }, { props: { list: [{ name: "x" }, { name: "y" }], i: 1, off: false, hit: () => undefined }, createHtml: (module.PreviewRuntime as { createDesignFrameHtml: typeof import("../design/designRuntime").createDesignFrameHtml }).createDesignFrameHtml });
  assert.equal(preview.text("#a"), "y");
  assert.ok(preview.document.querySelector("#b"));
  assert.equal(preview.document.querySelector("button")!.getAttribute("style"), "font-size:12px");
  assert.deepEqual(preview.errors(), []);
});

test("components a design system mounts follow the same template rules", async () => {
  const mock = `window.React = { createElement: (type, props, ...children) => ({ $$typeof: "mock", type, props: props || {}, children }) };
const build = (node) => {
  if (node === null || node === undefined || node === false) return [];
  if (Array.isArray(node)) return node.flatMap(build);
  if (typeof node === "string" || typeof node === "number") return [document.createTextNode(String(node))];
  if (typeof node.type === "function") return build(node.type({ ...node.props, children: node.children }));
  const element = document.createElement(node.type);
  for (const [name, value] of Object.entries(node.props)) {
    if (name === "key") continue;
    if (name === "ref") { if (typeof value === "function") value(element); continue; }
    if (name === "style" && value) element.setAttribute("style", Object.entries(value).map(([key, item]) => key.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase()) + ":" + item).join(";"));
    else if (name === "className") element.setAttribute("class", value);
    else if (/^on[A-Z]/.test(name)) element.addEventListener(name === "onDoubleClick" ? "dblclick" : name.slice(2).toLowerCase(), value);
    else if (typeof value !== "object" && typeof value !== "function") element.setAttribute(name, String(value));
  }
  for (const child of node.children.flat(Infinity)) for (const item of build(child)) element.appendChild(item);
  return [element];
};
window.ReactDOM = { createRoot: (host) => ({ render: (tree) => host.replaceChildren(...build(tree)), unmount() {} }) };
window.Lib = { Box: (props) => React.createElement("section", { className: "box", "data-title": props.itemTitle, "aria-label": props["aria-label"] }, props.children) };`;
  const source = `<script>${mock}</script><x-dc><output id="log"></output><x-import component-from-global-scope="Lib.Box" aria-label="x" itemTitle="T">
<p id="t" style="fontSize: 12px; color: red !important" style-hover="color: blue" onClick="{{hit}}" onDoubleClick="{{hit}}" class="a {{cls}}">{{ a }}|{{ ok }}|{{ list }}|{{ none }}</p>
<dc-import name="Card" label="L" style="width:50%; color:red"></dc-import><dc-import name="Missing" hint-size="10px,20px"></dc-import>
</x-import></x-dc>${script('class Component extends DCLogic { renderVals() { return { a: 1, ok: true, list: ["x", "y"], cls: "c2", hit: (event) => { document.getElementById("log").textContent += event.type + " "; } }; } }')}`;
  const preview = await render(source, { "Home.dc.html": source, "Card.dc.html": '<x-dc><i id="card">{{label}}</i></x-dc>' });
  const box = preview.document.querySelector("section.box")!;
  assert.equal(box.getAttribute("data-title"), "T");
  assert.equal(box.getAttribute("aria-label"), "x");
  const paragraph = preview.document.querySelector("#t")!;
  assert.equal(paragraph.textContent, "1||xy|");
  assert.deepEqual(paragraph.getAttribute("class")!.split(" ").slice(0, 2), ["a", "c2"]);
  assert.match(paragraph.getAttribute("class")!, /spark-scp1/);
  assert.match(paragraph.getAttribute("style")!, /font-size:12px/);
  // React cannot carry !important, so a ref sets it afterwards (linkedom, unlike a browser, does not print the priority).
  assert.match(paragraph.getAttribute("style")!, /color:red/);
  preview.fire("#t", "click"); preview.fire("#t", "dblclick");
  assert.equal(preview.text("#log"), "click dblclick ");
  assert.equal(preview.text("#card"), "L");
  const host = preview.document.querySelector(".sc-host:not(.sc-has-error)")!;
  assert.equal(host.getAttribute("style"), "width:50%");
  assert.match(preview.document.querySelector(".sc-has-error .sc-placeholder-error")!.getAttribute("style")!, /width:10px;height:20px/);
  assert.deepEqual(preview.errors(), ["Home: Imported artboard not found: Missing.dc.html"]);
});
