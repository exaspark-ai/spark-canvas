import assert from "node:assert/strict";
import test from "node:test";
import { createDesignRuntimeToolkit } from "./designRuntimeToolkit";

const toolkit = createDesignRuntimeToolkit();
const hole = (expression: string, scope: Record<string, unknown> = {}) => toolkit.evaluate(scope, expression);

test("holes read dotted paths, numeric segments, bracket indexes and $index", () => {
  const scope = { user: { name: "Ann", tags: ["a", "b"] }, list: [{ label: "One" }, { label: "Two" }], i: 1, key: "name", $index: 3, map: { k: 5 } };
  assert.equal(hole("user.name", scope), "Ann");
  assert.equal(hole("  user.tags.1  ", scope), "b");
  assert.equal(hole("list.0.label", scope), "One");
  assert.equal(hole("list[i].label", scope), "Two");
  assert.equal(hole("list[1-1]", scope), undefined, "arithmetic is not an expression");
  assert.equal(hole("user[key]", scope), "Ann");
  assert.equal(hole('map["k"]', scope), 5);
  assert.equal(hole("list[user.tags.length]", scope), undefined);
  assert.equal(hole("user.tags[list.0.label]", scope), undefined);
  assert.equal(hole("$index", scope), 3);
  assert.equal(hole("user.tags.length", scope), 2);
  assert.equal(hole("user.missing.deeper", scope), undefined);
  assert.equal(hole("nothing.at.all", scope), undefined);
});

test("holes understand the literals true, false, null, undefined, numbers and quoted strings", () => {
  assert.equal(hole("true"), true);
  assert.equal(hole("false"), false);
  assert.equal(hole("null"), null);
  assert.equal(hole("undefined", { undefined: 1 }), undefined);
  assert.equal(hole("12"), 12);
  assert.equal(hole("-3.5"), -3.5);
  assert.equal(hole("'it\\'s'"), "it's");
  assert.equal(hole('"a b"'), "a b");
  assert.equal(hole('"line\\nbreak"'), "line\nbreak");
});

test("holes understand !, the four equality operators and parentheses", () => {
  const scope = { a: 1, b: "1", on: true, off: false, name: "x" };
  assert.equal(hole("!on", scope), false);
  assert.equal(hole("!off", scope), true);
  assert.equal(hole("!!name", scope), true);
  assert.equal(hole("a == b", scope), true);
  assert.equal(hole("a === b", scope), false);
  assert.equal(hole("a != b", scope), false);
  assert.equal(hole("a !== b", scope), true);
  assert.equal(hole("name === 'x'", scope), true);
  assert.equal(hole("(name) == ('x')", scope), true);
  assert.equal(hole("!(a == 2)", scope), true);
  assert.equal(hole("!a == off", scope), true, "! binds tighter than ==");
  assert.equal(hole("a==1", scope), true);
});

test("everything else is undefined and never throws", () => {
  const scope = { a: 1, b: 2, fn: () => 3 };
  for (const expression of ["a + b", "fn()", "a ?? b", "a ? b : c", "a && b", "a || b", "a.", "a..b", "a[", "a[0", "(a", "1 +", "'open", "", "   ", "a b", "{{a}}", "a.b.c(", "a = 1", "<", "@"]) assert.equal(hole(expression, scope), undefined, expression);
  assert.equal(hole("fn", scope), scope.fn, "a function value is still a value, for event handlers");
});

test("prototype members are not reachable from a template", () => {
  const scope = { item: { name: "x" } };
  for (const expression of ["constructor", "__proto__", "item.constructor", "item.__proto__", "item.constructor.name", "item[\"__proto__\"]", "toString", "item.prototype"]) assert.equal(hole(expression, scope), undefined, expression);
  assert.equal(hole("item.hasOwnProperty") === undefined || typeof hole("item.hasOwnProperty") === "function", true);
});

test("a string has a length and characters, and nothing else", () => {
  assert.equal(hole("s.length", { s: "abc" }), 3);
  assert.equal(hole("s.1", { s: "abc" }), "b");
  assert.equal(hole("s.toUpperCase", { s: "abc" }), undefined);
});

test("holes in text render nothing for null, undefined, booleans and functions; attributes keep booleans", () => {
  for (const value of [null, undefined, true, false, () => 1]) assert.equal(toolkit.textOf(value), "");
  assert.equal(toolkit.textOf(0), "0");
  assert.equal(toolkit.textOf("x"), "x");
  assert.equal(toolkit.attributeOf(undefined), "");
  assert.equal(toolkit.attributeOf(null), "");
  assert.equal(toolkit.attributeOf(false), "false");
  assert.equal(toolkit.attributeOf(7), "7");
});

test("a style string tolerates camelCase names, !important and custom properties", () => {
  assert.deepEqual(toolkit.parseStyle("color: red; fontSize: 12px !important; --Brand-Color: #123; WebkitTransform: none; msTransform: none; cssFloat: left"), [
    { name: "color", value: "red", important: false },
    { name: "font-size", value: "12px", important: true },
    { name: "--Brand-Color", value: "#123", important: false },
    { name: "-webkit-transform", value: "none", important: false },
    { name: "-ms-transform", value: "none", important: false },
    { name: "float", value: "left", important: false },
  ]);
  assert.deepEqual(toolkit.parseStyle("background: url(data:image/png;base64,AAA) no-repeat ; content: 'a;b'; broken; : x; y:").map((item) => item.name), ["background", "content"]);
  assert.deepEqual(toolkit.parseStyle("width:10px ! important"), [{ name: "width", value: "10px", important: true }]);
});

test("a style object gets pixels for numbers except on unitless properties", () => {
  assert.deepEqual(toolkit.styleDeclarations({ fontSize: 14, opacity: 0.5, zIndex: 3, lineHeight: 1.4, margin: 0, color: "red", flexGrow: 1, "--x": 4, skip: null, fn: () => 1 }).map((item) => `${item.name}:${item.value}`),
    ["font-size:14px", "opacity:0.5", "z-index:3", "line-height:1.4", "margin:0", "color:red", "flex-grow:1", "--x:4"]);
});

test("event attributes map to the DOM events their React names stand for", () => {
  const type = (attribute: string, tag = "div") => toolkit.eventType(attribute, tag);
  for (const [attribute, expected] of [["onClick", "click"], ["onclick", "click"], ["onSubmit", "submit"], ["onKeyDown", "keydown"], ["onKeyUp", "keyup"], ["onKeyPress", "keypress"], ["onMouseEnter", "mouseenter"], ["onmouseleave", "mouseleave"],
    ["onMouseDown", "mousedown"], ["onMouseMove", "mousemove"], ["onPointerDown", "pointerdown"], ["onPointerCancel", "pointercancel"], ["ontouchstart", "touchstart"], ["onDragStart", "dragstart"], ["ondragover", "dragover"],
    ["onAnimationEnd", "animationend"], ["onTransitionEnd", "transitionend"], ["ondoubleclick", "dblclick"], ["onDoubleClick", "dblclick"], ["onContextMenu", "contextmenu"], ["onFocus", "focusin"], ["onBlur", "focusout"], ["oncustomthing", "customthing"]] as const) assert.equal(type(attribute), expected, attribute);
  assert.equal(type("onChange", "input"), "input");
  assert.equal(type("onChange", "textarea"), "input");
  assert.equal(type("onChange", "select"), "change");
  assert.equal(type("onChange"), "change");
});

test("an import's own style keeps only its box", () => {
  assert.deepEqual(toolkit.hostStyle("position: absolute; left: 10px; top:0; width: 50%; height: 40px; z-index: 2; transform: scale(2); color: red; margin: 4px; inset: 0").map((item) => item.name),
    ["position", "left", "top", "width", "height", "z-index", "transform", "inset"]);
});

test("render errors are deduplicated, capped at ten and cut at 300 characters", () => {
  const long = "x".repeat(400);
  const list = toolkit.normalizeErrors(["a", "a", "b", long, ...Array.from({ length: 20 }, (_, index) => `e${index}`)]);
  assert.equal(list.length, 10);
  assert.deepEqual(list.slice(0, 2), ["a", "b"]);
  assert.equal(list[2]!.length, 300);
  assert.ok(list[2]!.endsWith("…"));
  assert.deepEqual(toolkit.normalizeErrors(["y".repeat(300)]), ["y".repeat(300)]);
});

test("kebab-case attributes become the props an imported component reads", () => {
  assert.equal(toolkit.camel("aria-label"), "ariaLabel");
  assert.equal(toolkit.camel("item-data-id"), "itemDataId");
  assert.equal(toolkit.camel("plain"), "plain");
});
