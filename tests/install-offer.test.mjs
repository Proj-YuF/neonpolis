// Install offer contract: the Updates page always shows
// Install app unless the installed app is running
// (standalone). No dismissal, no Not now row.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const patches = join(dirname(fileURLToPath(import.meta.url)), "..", "patches");
const install = readFileSync(
  join(patches, "0082-Web-Offer-PWA-install-in-the-web-app.patch"), "utf8");
const updates = readFileSync(
  join(patches, "0096-Web-Add-Updates-page.patch"), "utf8");

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

for (const [name, text] of [["0082", install], ["0096", updates]]) {
  assert(!text.includes("dismissInstall"), `${name} still dismisses install`);
  assert(!text.includes("metrolist-install-dismissed"),
    `${name} still records install dismissal`);
  assert(!text.includes("action_not_now"),
    `${name} still shows a Not now row`);
}
assert(install.includes("display-mode: standalone"),
  "0082 lost the standalone check");
assert(install.includes("return 3;"),
  "0082 hides the offer when no prompt is captured");
assert(updates.includes("if (installState != 0)"),
  "0096 does not gate the install row on standalone only");
assert(updates.includes("install_app_browser_hint"),
  "0096 lost the no-prompt install row text");
console.log("ok install offer always shows outside standalone, no Not now");
