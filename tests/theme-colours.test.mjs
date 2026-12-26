import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { renderSchema } from "../dist/index.js";

test("the unknown-component notice themes its text together with its background", () => {
  const html = renderToStaticMarkup(createElement("div", null, renderSchema({ type: "Nope" })));
  // A theme that sets a dark --fancy-surface must be able to set the text too:
  // fixed dark text on a themed dark background cannot be read.
  assert.match(html, /background:var\(--fancy-surface,#fff7ed\)/);
  assert.match(html, /[^-]color:var\(--fancy-text,#9a3412\)/);
  assert.match(html, /border:1px dashed var\(--fancy-border,#f97316\)/);
});

test("the active thumbnail ring follows the theme accent, indigo when none is set", () => {
  const source = readFileSync(new URL("../src/react-fancy.tsx", import.meta.url), "utf8");
  assert.ok(source.includes("ring-[color:var(--fancy-accent,var(--color-indigo-500))]"));
  assert.ok(source.includes("dark:ring-[color:var(--fancy-accent-dark,var(--color-indigo-500))]"));
  assert.ok(!source.includes("ring-indigo-500 "));
});
