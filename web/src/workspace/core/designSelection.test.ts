import assert from "node:assert/strict";
import test from "node:test";
import {
  designElementResizePatch, designCssValue, designGridTrackCount, designGridTracksPatch, designLayoutPatch,
  designSelectionScreenBounds, designSizeMode, designSizePatch, designToolbarPosition,
  getDesignElementCapabilities, type DesignElementSelection,
} from "./designSelection";
import { decodeDesignFrameMessage } from "../design/designRuntime";

function element(patch: Partial<DesignElementSelection> = {}): DesignElementSelection {
  return { boardId: "Login.dc.html", nodeId: "login-field", tagName: "p", text: "jeverson@example.com", styles: {}, editable: true, ...patch };
}

test("a card grid exposes layout controls without treating descendant labels as editable text", () => {
  const grid = getDesignElementCapabilities(element({ tagName: "div", text: "Review my portfolio Explain a coin or token Check a wallet for risks", hasText: false, textEditable: false, childCount: 4, styles: { display: "grid", "grid-template-columns": "165px 165px", gap: "12px" } }));
  assert.equal(grid.kind, "container");
  assert.equal(grid.grid, true);
  assert.equal(grid.layout, true);
  assert.equal(grid.stack, false);
  assert.equal(grid.text, false, "a 2×2 button matrix must not receive font controls merely because cards contain text");
  assert.equal(grid.fill, true);

  const heading = getDesignElementCapabilities(element({ tagName: "h1", childCount: 0, hasText: true, styles: { display: "block" } }));
  assert.equal(heading.text, true);
  assert.equal(heading.layout, false, "the heading itself is not a stack of its descendant glyphs");
});

test("input and button selections combine typography with appearance while only containers expose layout", () => {
  const input = getDesignElementCapabilities(element({ tagName: "input", text: "", styles: { display: "inline-block", "background-color": "rgb(255, 255, 255)" } }));
  assert.equal(input.kind, "input");
  assert.equal(input.text, true, "empty inputs still need font settings");
  assert.equal(input.fill, true);
  assert.equal(input.border, true);
  assert.equal(input.radius, true);
  assert.equal(input.layout, false);

  const button = getDesignElementCapabilities(element({ tagName: "BUTTON", childCount: 2, styles: { display: "inline-flex" } }));
  assert.equal(button.kind, "button");
  assert.equal(button.text, true);
  assert.equal(button.stack, true, "a button with an icon and label can arrange its children");
  assert.equal(button.grid, false);
  assert.equal(button.border, true);
});

test("images and vectors get their own controls instead of inherited text or Stack fields", () => {
  const image = getDesignElementCapabilities(element({ tagName: "img", hasText: true, styles: { display: "block" } }));
  assert.equal(image.kind, "image");
  assert.equal(image.image, true);
  assert.equal(image.text, false);
  assert.equal(image.layout, false);
  assert.equal(image.radius, true);

  const ellipse = getDesignElementCapabilities(element({ tagName: "ellipse", styles: { fill: "#ef4444", stroke: "#171717" } }));
  assert.equal(ellipse.kind, "shape");
  assert.equal(ellipse.fill, true);
  assert.equal(ellipse.stroke, true);
  assert.equal(ellipse.border, false, "SVG strokes must not be patched through CSS box border controls");
  assert.equal(ellipse.radius, false, "an ellipse has no corner-radius control");
  assert.equal(ellipse.text, false);

  const line = getDesignElementCapabilities(element({ tagName: "line" }));
  assert.equal(line.kind, "line");
  assert.equal(line.stroke, true);
  assert.equal(line.fill, false);
  assert.equal(line.radius, false);
});

test("imported and read-only elements do not offer edits that cannot be written to their source", () => {
  for (const tagName of ["x-import", "dc-import"]) {
    const component = getDesignElementCapabilities(element({ tagName, hasText: true, childCount: 8, styles: { display: "grid" } }));
    assert.equal(component.kind, "component");
    assert.equal(component.text, false);
    assert.equal(component.layout, false);
    assert.equal(component.fill, false);
    assert.equal(component.border, false);
    assert.equal(component.radius, false);
  }
  assert.equal(getDesignElementCapabilities(element({ editable: false })).editable, false);
});

test("the inspector shows authored CSS units without confusing a measured pixel width for an authored fixed width", () => {
  const node = element({ styles: { width: "342px", height: "54px", "font-size": "16px" }, authoredStyles: { width: "100%", height: "auto", "font-size": "1rem" } });
  assert.equal(designCssValue(node, "font-size"), "1rem");
  assert.equal(designCssValue(node, "missing"), "");
  assert.equal(designSizeMode(node, "width"), "fill");
  assert.equal(designSizeMode(node, "height"), "hug");
  assert.equal(designSizeMode(element({ styles: { width: "342px" } }), "width"), "hug");
  assert.equal(designSizeMode(element({ authoredStyles: { width: "24rem" }, styles: { width: "384px" } }), "width"), "fixed");
});

test("switching sizing modes freezes the measured dimension and resets to the correct authored declaration", () => {
  const responsive = element({ authoredStyles: { width: "100%", height: "auto" }, styles: { width: "342px", height: "54px" }, rect: { x: 20, y: 70, width: 342.2, height: 53.6 } });
  assert.deepEqual(designSizePatch(responsive, "width", "fixed"), { width: "342px" });
  assert.deepEqual(designSizePatch(responsive, "height", "fixed"), { height: "54px" });
  assert.deepEqual(designSizePatch(responsive, "width", "fill"), { width: "100%" });
  assert.deepEqual(designSizePatch(responsive, "width", "hug"), { width: null });
  const transformed = element({ authoredStyles: { width: "200px" }, rect: { x: 0, y: 0, width: 400, height: 100 } });
  assert.deepEqual(designSizePatch(transformed, "width", "fixed"), { width: "200px" }, "an existing pixel width must not absorb the element's visual transform");
});

test("switching between Stack and Grid removes incompatible layout declarations without overwriting unrelated styling", () => {
  const original = element({ styles: { display: "flex", "flex-direction": "column", "background-color": "red" }, authoredStyles: { "grid-template-columns": "2fr 1fr" } });
  const grid = designLayoutPatch(original, "grid");
  assert.equal(grid.display, "grid");
  assert.equal(grid["grid-template-columns"], "2fr 1fr");
  assert.equal(grid["flex-direction"], null);
  assert.equal(grid["flex-wrap"], null);
  assert.equal("background-color" in grid, false);

  const stack = designLayoutPatch(original, "stack");
  assert.equal(stack.display, "flex");
  assert.equal(stack["flex-direction"], "column");
  assert.equal(stack["grid-template-columns"], null);
  assert.equal(stack["grid-template-rows"], null);
  assert.equal(original.styles["background-color"], "red", "patch construction does not mutate the selection");
});

test("grid track counts honor nested sizing functions and named lines rather than splitting on every space", () => {
  assert.equal(designGridTrackCount("165px 165px"), 2);
  assert.equal(designGridTrackCount("repeat(2, minmax(0, 1fr))"), 2);
  assert.equal(designGridTrackCount("[outer] repeat(2, [start] minmax(8rem, 1fr) [middle] 2fr) [end] 40px"), 5);
  assert.equal(designGridTrackCount("minmax(min-content, max-content) fit-content(calc(40vw - 12px))"), 2);
  assert.equal(designGridTrackCount("[start]100px[center]200px[end]"), 2, "named-line brackets themselves delimit tracks without requiring spaces");
  assert.equal(designGridTrackCount("repeat(auto-fit, minmax(100px, 1fr))"), undefined, "auto-fit is dynamic, not a misleading one-column count");
  assert.equal(designGridTrackCount("subgrid [start] [end]"), undefined);
  assert.equal(designGridTrackCount("var(--columns)"), undefined);
  assert.deepEqual(designGridTracksPatch("columns", 2), { "grid-template-columns": "repeat(2, minmax(0, 1fr))" });
  assert.deepEqual(designGridTracksPatch("rows", 2), { "grid-template-rows": "repeat(2, minmax(0, 1fr))" });
});

test("selection bounds combine board position, camera movement and board-center rotation", () => {
  const local = { x: 20, y: 10, width: 40, height: 20 };
  const camera = { x: 10, y: -20, scale: 2 };
  const board = { x: 100, y: 200, w: 200, h: 100 };
  assert.deepEqual(designSelectionScreenBounds(local, board, camera), { x: 250, y: 400, width: 80, height: 40 });
  const rotated = designSelectionScreenBounds(local, { ...board, rotation: 90 }, camera);
  for (const [axis, expected] of Object.entries({ x: 450, y: 320, width: 40, height: 80 })) assert.ok(Math.abs(rotated[axis as keyof typeof rotated] - expected) < 1e-8, `${axis} rotates around the board center before camera projection`);
});

test("floating controls stay screen-sized and reachable at the edges of a 400px canvas pane", () => {
  const viewport = { width: 400, height: 700 }, size = { width: 300, height: 48 };
  const nearRight = designToolbarPosition({ x: 365, y: 300, width: 30, height: 25 }, viewport, size);
  assert.equal(nearRight.x, 88, "the strip's right edge leaves a 12px gutter");
  assert.equal(nearRight.y, 236);
  const nearTop = designToolbarPosition({ x: 3, y: 30, width: 20, height: 60 }, viewport, size);
  assert.equal(nearTop.x, 12);
  assert.equal(nearTop.y, 106, "when there is no room above, controls appear below the selected object");
  const offscreen = designToolbarPosition({ x: -900, y: 800, width: 30, height: 20 }, viewport, size);
  assert.equal(offscreen.x, 12);
  assert.ok(offscreen.y >= 66 && offscreen.y + size.height <= viewport.height - 12);
  const zoomed = designToolbarPosition({ x: 20, y: 250, width: 200, height: 160 }, viewport, size);
  assert.equal(zoomed.y, 186, "selected element scale never scales the toolbar height or its 16px gap");
});

test("new selection metadata is accepted only from the matching frame and rejects malformed style or semantic payloads", () => {
  const frame = {} as Window;
  const data = { type: "spark:design-select", channel: "frame-c", boardId: "Login.dc.html", editToken: "private-edit", nodeId: "login-field", tagName: "div", styles: { width: "342px", display: "grid" }, authoredStyles: { width: "100%" }, parentStyles: { display: "flex" }, childCount: 4, hasText: false, isRoot: false };
  const decode = (patch: Record<string, unknown> = {}, source = frame) => decodeDesignFrameMessage({ source, data: { ...data, ...patch } } as unknown as MessageEvent, frame, "frame-c", "Login.dc.html", "private-edit");
  assert.equal(decode()?.authoredStyles?.width, "100%");
  assert.equal(decode({}, {} as Window), undefined);
  assert.equal(decode({ editToken: "guest-token" }), undefined);
  for (const patch of [
    { authoredStyles: ["display", "grid"] }, { authoredStyles: { width: 342 } }, { parentStyles: { display: { value: "grid" } } },
    { childCount: "4" }, { childCount: Infinity }, { hasText: "false" }, { isRoot: 1 },
  ]) assert.equal(decode(patch), undefined, JSON.stringify(patch));
});

test("stylesheet sizing keeps fixed and fill modes and can explicitly return to content sizing", () => {
  const node=element({styles:{width:"240px"},sizingStyles:{width:"240px",height:"auto"},authoredStyles:{}});
  assert.equal(designSizeMode(node,"width"),"fixed");
  assert.equal(designSizeMode(node,"height"),"hug");
  assert.deepEqual(designSizePatch(node,"width","hug"),{width:"auto"});
  assert.equal(designSizeMode({...node,sizingStyles:{width:"100%"}},"width"),"fill");
});

test("resizing preserves bottom/right anchors without over-constraining the box",()=>{
  const node=element({styles:{position:"absolute",right:"24px",bottom:"16px"},authoredStyles:{right:"24px",bottom:"16px"},rect:{x:50,y:60,width:100,height:80}});
  assert.deepEqual(designElementResizePatch(node,"se",{dx:20,dy:10}),{width:"120px",height:"90px","box-sizing":"border-box",left:"auto",top:"auto",right:"4px",bottom:"6px"});
  assert.deepEqual(designElementResizePatch(node,"nw",{dx:20,dy:10}),{width:"80px",height:"70px","box-sizing":"border-box",left:"auto",top:"auto",right:"24px",bottom:"16px"});
});
test("flow resizing keeps layout positioning and supports aspect lock",()=>{
  const node=element({styles:{position:"static"},rect:{x:0,y:0,width:100,height:80}});
  assert.deepEqual(designElementResizePatch(node,"se",{dx:50,dy:99},true),{width:"150px",height:"120px","box-sizing":"border-box"});
});
