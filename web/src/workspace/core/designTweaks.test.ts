import assert from "node:assert/strict";
import test from "node:test";
import { designBoardProps, readDesignTweaks, remainingDesignBoardProps, unsavedDesignTweaks, writeDesignTweakDefaults } from "./designTweaks";

const board = (props: string, attributes = "") => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><div data-theme="{{theme}}">{{title}}</div></x-dc><script type="text/x-dc" data-dc-script${attributes} data-props='${props}'>class Component extends DCLogic {}</script></body></html>`;

test("only the supported tweak editors become tweaks, in declaration order", () => {
  const source = board('{"theme":{"editor":"enum","options":["dark","light"],"default":"dark"},"title":{"editor":"text","default":"Sam &amp; Lee&#39;s"},"legacy":{"editor":"select","options":["a"]},"onPick":{"editor":null},"$preview":{"width":390,"height":844}}');
  assert.deepEqual(readDesignTweaks(source).map(([name]) => name), ["theme", "title"]);
  assert.equal(readDesignTweaks(source)[1]![1].default, "Sam & Lee's");
});

test("boards render with declared defaults, then legacy canvas.json values, then session values", () => {
  const source = board('{"theme":{"editor":"enum","options":["dark","light"],"default":"dark"},"density":{"editor":"int","default":2},"items":{"editor":null,"default":[1]}}');
  assert.deepEqual(designBoardProps(source), { theme: "dark", density: 2, items: [1] }, "the root reads every declared default, whatever its editor");
  assert.deepEqual(designBoardProps(source, { theme: "light" }), { theme: "light", density: 2, items: [1] });
  assert.deepEqual(designBoardProps(source, { theme: "light" }, { density: 3 }), { theme: "light", density: 3, items: [1] });
  const authored = { theme: "light" };
  assert.equal(designBoardProps("<x-dc></x-dc>", authored), authored);
  assert.deepEqual(designBoardProps("<x-dc></x-dc>", authored, { theme: "dark" }), { theme: "dark" });
});

test("the root sees every declared default that is not undefined, while the panel lists only the editors it can show", () => {
  const source = board('{"a":{"editor":"text","default":"x"},"b":{"editor":null,"default":5},"c":{"editor":"colorwheel","default":[1,2]},"d":{"default":false},"e":{"editor":"int"},"f":{"editor":"enum","default":null},"g":"plain","h":[1],"$preview":{"width":800,"height":600,"default":1}}');
  assert.deepEqual(designBoardProps(source), { a: "x", b: 5, c: [1, 2], d: false, f: null });
  assert.deepEqual(readDesignTweaks(source).map(([name]) => name), ["a", "e", "f"], "only the seven editors are controls");
  assert.deepEqual(designBoardProps(source, undefined, { b: 6 }), { a: "x", b: 6, c: [1, 2], d: false, f: null });
});

test("saving defaults rewrites only the declared defaults inside data-props", () => {
  const source = board('{"theme":{"editor":"enum","options":["dark","light"],"default":"dark"},"label":{"editor":"text","default":"A > B"},"$preview":{"width":420,"height":920}}', ' title="x > y"');
  const saved = writeDesignTweakDefaults(source, { theme: "light", label: "Rock 'n' roll & co", unknown: 1 })!;
  assert.equal(saved.slice(0, saved.indexOf("data-props")), source.slice(0, source.indexOf("data-props")));
  assert.equal(saved.slice(saved.indexOf("'>class")), source.slice(source.indexOf("'>class")));
  const tweaks = Object.fromEntries(readDesignTweaks(saved));
  assert.equal(tweaks.theme!.default, "light");
  assert.equal(tweaks.label!.default, "Rock 'n' roll & co");
  assert.match(saved, /"\$preview":\{"width":420,"height":920\}/);
  assert.doesNotMatch(saved, /unknown/);
  assert.match(saved, /Rock &#39;n&#39; roll &amp; co/);
});

test("double-quoted data-props keep their quoting, and files without logic stay untouched", () => {
  const source = `<x-dc></x-dc><script type="text/x-dc" data-dc-script data-props="{&quot;on&quot;:{&quot;editor&quot;:&quot;boolean&quot;,&quot;default&quot;:false}}"></script>`;
  const saved = writeDesignTweakDefaults(source, { on: true })!;
  assert.match(saved, /data-props="\{&quot;on&quot;:\{&quot;editor&quot;:&quot;boolean&quot;,&quot;default&quot;:true\}\}"/);
  assert.equal(writeDesignTweakDefaults("<x-dc></x-dc>", { on: true }), undefined);
  assert.equal(writeDesignTweakDefaults(`<script data-props='{"on":{"editor":"boolean"}}'></script>`, { on: true }), undefined);
});

test("only declared tweaks count as unsaved, and canvas.json keeps the props no tweak declares", () => {
  const source = board('{"theme":{"editor":"enum","options":["dark","light"],"default":"dark"}}');
  assert.deepEqual(unsavedDesignTweaks(source, { theme: "light", other: 1 }, { theme: "dark" }), { theme: "dark" });
  assert.deepEqual(unsavedDesignTweaks(source), {});
  assert.deepEqual(remainingDesignBoardProps(source, { theme: "light", other: 1 }), { other: 1 });
  assert.equal(remainingDesignBoardProps(source, { theme: "light" }), undefined);
  const unrelated = { other: 1 };
  assert.equal(remainingDesignBoardProps(source, unrelated), unrelated);
});
