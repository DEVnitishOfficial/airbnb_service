// Writes tokens.json (Tokens Studio / W3C design-token format) from
// assets/tokens.css, so Figma and the app read the same values.
// Run after changing tokens.css:  node Frontend/design/build-tokens.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "assets/tokens.css"), "utf8");
const root = css.slice(css.indexOf(":root {"), css.indexOf("@media"));

const vars = new Map();
for (const m of root.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) vars.set(m[1], m[2].trim());

// A semantic token that points at another token becomes a Tokens Studio alias.
const alias = (v) => v.replace(/var\(--([a-z0-9-]+)\)/g, (_, name) => `{${toPath(name).join(".")}}`);

const groups = [
  ["brand", "color"], ["accent", "color"], ["neutral", "color"],
  ["success", "color"], ["warning", "color"], ["danger", "color"], ["info", "color"],
  ["bg", "color"], ["text", "fontSizes"], ["leading", "lineHeights"], ["border", "color"],
  ["action", "color"], ["focus", "color"], ["font", "fontFamilies"], ["weight", "fontWeights"],
  ["space", "spacing"], ["radius", "borderRadius"], ["shadow", "boxShadow"],
  ["container", "sizing"], ["gutter", "spacing"], ["header", "sizing"],
  ["duration", "other"], ["ease", "other"], ["z", "other"],
];

function toPath(name) {
  const g = groups.find(([p]) => name === p || name.startsWith(p + "-"));
  if (!g) return ["other", name];
  const rest = name.slice(g[0].length + 1);
  return rest ? [g[0], rest] : [g[0]];
}

function typeOf(name, value) {
  const [prefix] = toPath(name);
  if (prefix === "text") return /^\d|rem$/.test(value) ? "fontSizes" : "color";
  return (groups.find(([p]) => p === prefix) || [, "other"])[1];
}

const out = { global: {} };
for (const [name, value] of vars) {
  const path = toPath(name);
  let node = out.global;
  for (const key of path.slice(0, -1)) node = node[key] ??= {};
  node[path.at(-1)] = { value: alias(value), type: typeOf(name, value) };
}

writeFileSync(join(here, "tokens.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`tokens.json: ${vars.size} tokens`);
