import { normalizeSystemTokens } from "./design-system";
export function designSystemStarter(name: string) {
  const tokens = normalizeSystemTokens({
    name,
    version: 1,
    color: {
      themes: [
        { id: "light", name: "Light" },
        { id: "dark", name: "Dark" },
      ],
      tokens: [
        {
          name: "surface",
          group: "Surface",
          value: { light: "#ffffff", dark: "#171717" },
          notes: "Page and card background.",
        },
        {
          name: "ink",
          group: "Text",
          value: { light: "#171717", dark: "#eeeeeb" },
        },
        {
          name: "muted",
          group: "Text",
          value: { light: "#6b6b6b", dark: "#a5a5a0" },
        },
        {
          name: "line",
          group: "Surface",
          value: { light: "#e5e5e5", dark: "#353535" },
        },
        {
          name: "fill",
          group: "Surface",
          value: { light: "#f2f2f2", dark: "#242424" },
        },
        {
          name: "accent",
          group: "Action",
          value: { light: "#2f6fe4", dark: "#75a4f9" },
        },
        {
          name: "danger",
          group: "Action",
          value: { light: "#b3261e", dark: "#ee8b82" },
        },
      ],
    },
    type: {
      families: {
        sans: "system-ui, sans-serif",
        mono: "ui-monospace, monospace",
      },
      groups: [
        {
          name: "Interface",
          family: "sans",
          styles: [
            {
              name: "heading",
              fontSize: 28,
              fontWeight: 600,
              lineHeight: 1.35,
            },
            { name: "body", fontSize: 15, fontWeight: 400, lineHeight: 1.5 },
            { name: "label", fontSize: 13, fontWeight: 500, lineHeight: 1.35 },
          ],
        },
        {
          name: "Code",
          family: "mono",
          styles: [
            { name: "code", fontSize: 12, fontWeight: 400, lineHeight: 1.5 },
          ],
        },
      ],
    },
    space: {
      tokens: [
        { name: "space-small", value: 8 },
        { name: "space-medium", value: 16 },
        { name: "space-large", value: 24 },
      ],
    },
    radius: {
      tokens: [
        { name: "radius-control", value: 8 },
        { name: "radius-card", value: 12 },
        { name: "radius-sheet", value: 24 },
      ],
    },
    shadow: {
      tokens: [
        {
          name: "shadow-overlay",
          value: "0 8px 32px rgb(0 0 0 / 16%)",
          notes: "Only for floating content.",
        },
      ],
    },
    size: { tokens: [{ name: "size-button", value: "44px" }] },
    layout: {
      tokens: [
        { name: "width-content", value: "640px" },
        { name: "bp-compact", value: "640px" },
      ],
    },
    leading: {
      tokens: [
        { name: "leading-tight", value: 1.35 },
        { name: "leading-normal", value: 1.5 },
        { name: "leading-relaxed", value: 1.75 },
      ],
    },
  });
  return [
    { path: "tokens.json", content: JSON.stringify(tokens, null, 2) },
    {
      path: "README.md",
      content: `# ${name}\n\nA reusable foundation for pages and interactive prototypes.\n\n## Principles\n\nUse semantic tokens for color, typography and spacing. Keep controls accessible, write concise labels, and preserve visible focus.\n\n## Components\n\nLoad tokens.css before components/bundle.css. Named components expose a props contract and usage notes.\n`,
    },
    {
      path: "components/bundle.css",
      content:
        "body { margin: 0; background: var(--surface); color: var(--ink); font-family: var(--font-sans); }\n.spark-button { min-height: var(--size-button); padding: 0 var(--space-medium); border: 1px solid var(--line); border-radius: var(--radius-control); background: var(--ink); color: var(--surface); font: inherit; cursor: pointer; }\n.spark-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }\n.spark-button:disabled { opacity: .4; cursor: default; }",
    },
    {
      path: "components/Button/Button.jsx",
      content:
        "import React from 'react';\nexport function Button({ children, disabled = false, onClick }) { return <button className=\"spark-button\" disabled={disabled} onClick={onClick}>{children}</button>; }\n",
    },
    {
      path: "components/Button/Button.d.ts",
      content:
        "import type { ReactNode } from 'react';\nexport interface ButtonProps { children: ReactNode; disabled?: boolean; onClick?: () => void; }\nexport declare function Button(props: ButtonProps): ReactNode;\n",
    },
    {
      path: "components/Button/Button.prompt.md",
      content:
        "Use Button for a primary action. Supply a short verb as its label. Keep disabled actions visibly disabled; preserve focus and keyboard activation.\n",
    },
    {
      path: "components/Button/preview.html",
      content:
        '<!doctype html>\n<!-- @dsCard group="Components" name="Button" viewport="640x240" -->\n<html><head><meta charset="utf-8"><link rel="stylesheet" href="../../tokens.css"><link rel="stylesheet" href="../bundle.css"></head><body><div id="preview-root" style="padding:32px;display:flex;gap:16px;align-items:center"><button class="spark-button" onclick="this.textContent=\'Done\'">Continue</button><button class="spark-button" disabled>Unavailable</button></div><script src="../bundle.js"></script><script>if(window.SparkDesignSystem){const Button=window.SparkDesignSystem.Button;ReactDOM.createRoot(document.getElementById("preview-root")).render(React.createElement(React.Fragment,null,React.createElement(Button,{onClick:event=>event.currentTarget.textContent="Done"},"Continue"),React.createElement(Button,{disabled:true},"Unavailable")));}</script><template data-spark-canvas><x-dc><div style="padding:32px;display:flex;gap:16px;align-items:center"><x-import component-from-global-scope="SparkDesignSystem.Button" on-click="{{activate}}">Continue</x-import><x-import component-from-global-scope="SparkDesignSystem.Button" disabled="{{yes}}">Unavailable</x-import></div></x-dc><script type="text/x-dc" data-dc-script>class Component extends DCLogic { renderVals() { return { yes:true, activate:event=>{event.currentTarget.textContent="Done";} }; } }</script></template></body></html>',
    },
  ];
}
