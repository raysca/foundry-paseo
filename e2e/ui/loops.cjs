// The loop designer in Paseo's web app: the Loops library, a project loop on the canvas, editing it (a
// step's property, a step added, the YAML, a step removed), publishing v2 with one waiting task moved (after
// confirming a commit in the checkout of base), and a new loop from the library. Usage:
// node e2e/ui/loops.cjs <web-ui-url> <screenshot-dir>
const { chromium } = require("playwright");
const URL = process.argv[2] || "http://127.0.0.1:6790/";
const OUT = process.argv[3] || "/tmp/foundry-ui";
require("fs").mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = []; p.on("pageerror", (e) => errors.push(String(e)));
  let n = 0;
  const shot = async (name) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
  const see = (t, timeout = 60000) => p.locator("body").getByText(t, { exact: false }).locator("visible=true").first().waitFor({ timeout });
  const press = async (t, exact = true) => { const el = p.getByRole("button", { name: t, exact }).locator("visible=true").first(); await el.waitFor({ timeout: 60000 }); await el.click(); };
  try {
    await p.goto(URL, { waitUntil: "networkidle" });
    const skip = p.getByText("Skip setup"); await skip.waitFor({ timeout: 8000 }).then(() => skip.click(), () => {});
    await p.waitForTimeout(500);
    await p.getByText("Foundry", { exact: true }).first().click();
    await p.waitForTimeout(2000);
    await p.getByText("Shout", { exact: false }).locator("visible=true").first().click();
    await press("Project settings");
    await press("Manage loops");
    await see("duplicate one to make your own");
    await shot("library");
    // Project loops come first: "careful" is the only one. Its card opens it.
    await p.getByText("careful", { exact: true }).locator("visible=true").first().click();
    await see("History");
    await shot("loop-page");
    await press("Edit");
    await see("Draft saved");
    await shot("editor");
    // The same draft at phone width: the step list and Publish at the bottom.
    await p.setViewportSize({ width: 390, height: 844 }); await see("Editing careful"); await shot("editor-phone");
    await p.setViewportSize({ width: 1400, height: 1000 }); await see("Add a step");
    // select review, change max reworks to 3
    await p.getByRole("button", { name: "Step 3: review" }).locator("visible=true").first().click();
    const mr = p.getByPlaceholder("default").locator("visible=true").last();
    await mr.fill("3");
    await see("Unsaved changes", 5000).catch(() => {});
    await see("Draft saved");
    // add a page check after review then remove it via list
    await press("Add a Page check step");
    await see("pages"); await see("Draft saved");
    await shot("editor-added-page");
    await p.getByText("YAML", { exact: true }).locator("visible=true").first().click();
    await see("max_reworks: 3"); await shot("editor-yaml");
    await p.getByText("Canvas", { exact: true }).locator("visible=true").first().click();
    // remove the page step from the step list
    await press("Remove pages");
    // Removing a step asks first (BUGS UI6).
    await press("Yes, remove it");
    await see("Draft saved");
    await press("Publish");
    await see("Publish careful");
    await p.getByPlaceholder("Two reworks before it comes to me").fill("three reworks");
    await p.getByRole("checkbox", { name: "SHT-1" }).locator("visible=true").first().click();
    await shot("publish-dialog");
    await press("Publish v2 and move 1");
    await see("Commit there"); await shot("confirm-checkout");
    await press("Commit there");
    await see("Published careful v2"); await shot("published");
    await press("Done");
    await see("History (2)"); await shot("after-publish");
    // new loop from the library
    await p.getByText("Loops", { exact: true }).locator("visible=true").first().click();
    await press("New loop");
    await p.getByRole("button", { name: "Create draft" }).locator("visible=true").first().waitFor();
    const nameField = p.locator("input").locator("visible=true").last();
    await nameField.fill("strict");
    await press("Create draft");
    await see("draft · new loop");
    await shot("new-loop-editor");
    await press("Publish");
    await press("Publish v1");
    await see("Commit there"); await press("Commit there");
    await see("Published strict v1"); await press("Done");
    // One version has no History card: the version line says it was published.
    await see("0 tasks on this version"); await shot("strict-published");
  } catch (e) {
    console.log("FAILED", e.message);
    await shot("failed");
    console.log((await p.locator("body").innerText()).slice(0, 3000));
    await b.close();
    process.exit(1);
  }
  await b.close();
  if (errors.length) (console.log("page errors:", errors), process.exit(1));
  console.log("loop designer screens passed");
})();
