import { readFileSync } from "node:fs";
import { SHELL_CSS_BLOCKS, checkHtmlComments, checkShellCss } from "../deploy/cloudflare-pages/shell-contract.mjs";

const path = process.argv[2];
if (!path) throw new Error("usage: node tests/shell-gate.test.mjs <composed shell.css>");
const css = readFileSync(path, "utf8");
function passes(check) {
  let ok = true;
  check((condition) => { if (!condition) ok = false; });
  return ok;
}
if (!passes((assert) => checkShellCss(css, assert, "test")))
  throw new Error("intact shell failed");
for (const block of SHELL_CSS_BLOCKS)
  if (passes((assert) => checkShellCss(css.replace(block, `/*${block}*/`), assert, "test")))
    throw new Error("commented-out shell passed");
let count = 0;
for (const block of SHELL_CSS_BLOCKS) {
  for (const line of block.split("\n")) {
    if (!line.includes("{") || line.startsWith("@media(min-width:")) continue;
    if (passes((assert) => checkShellCss(css.replace(line, ""), assert, "test")))
      throw new Error(`deleted rule passed: ${line}`);
    count++;
  }
}
for (const html of ["<head><!-- text</head>", "<head>text --></head>", "<head>--> text <!--</head>", "<head><!-- <!-- nested --> --></head>", "<head>stray comment body</head>"]) {
  if (passes((assert) => checkHtmlComments(html, assert, "test")))
    throw new Error("unbalanced comment passed");
}
if (!passes((assert) => checkHtmlComments("<head><title>Title</title><!-- text --></head>", assert, "test")))
  throw new Error("balanced comment failed");
console.log(`ok intact shell; ${count} deleted rules and unbalanced comments rejected`);
