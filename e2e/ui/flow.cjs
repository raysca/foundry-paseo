// Drives the Shout scenario through Foundry's screens in Paseo's web app, against the e2e daemon with
// the scripted harness. Usage: node e2e/ui/flow.cjs <web-ui-url> <screenshot-dir>
const { chromium } = require("playwright");
const URL = process.argv[2] || "http://127.0.0.1:6790/";
const OUT = process.argv[3] || "/tmp/foundry-ui";
require("fs").mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  let n = 0;
  const shot = async (name) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
  const main = () => p.locator("body");
  const see = async (text, timeout = 120000) => {
    // Paseo keeps earlier screens mounted but hidden, so only visible text counts.
    await main().getByText(text, { exact: false }).locator("visible=true").first().waitFor({ timeout });
  };
  const press = async (text, exact = true) => {
    const el = p.getByRole("button", { name: text, exact }).locator("visible=true").first();
    await el.waitFor({ timeout: 120000 });
    // A button drawn while the screen's last action is still settling is disabled (aria-disabled) and
    // ignores a press: wait until it takes one.
    for (let i = 0; i < 240 && (await el.getAttribute("aria-disabled")) === "true"; i++) await p.waitForTimeout(250);
    await el.click();
  };
  const step = async (name, fn) => {
    log(name);
    try {
      await fn();
    } catch (e) {
      await shot(`FAILED-${name.replace(/\W+/g, "-")}`);
      console.log((await main().innerText()).slice(0, 3000));
      throw e;
    }
  };

  await step("open Foundry from the sidebar", async () => {
    await p.goto(URL, { waitUntil: "networkidle" });
    // Paseo's first-run welcome sheet, on a fresh daemon home.
    const skip = p.getByText("Skip setup");
    await skip.waitFor({ timeout: 8000 }).then(() => skip.click(), () => {});
    await p.waitForTimeout(500);
    await p.getByText("Foundry", { exact: true }).first().click();
    // The e2e daemon already has Foundry's agent profiles, so Foundry skips the welcome and lists
    // the Paseo projects.
    await see("Projects");
    await see("Not used yet");
    await shot("projects");
    // The same list at phone width: one card per row.
    const size = p.viewportSize();
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(800); await shot("projects-phone");
    await p.setViewportSize(size); await see("Not used yet");
  });

  await step("start using the Paseo project with Foundry from its card", async () => {
    await press("Start using Foundry here", false);
    // The first time a repo is used, Foundry says what it will do there and waits for a yes.
    await see("Nothing is pushed until you ship a feature");
    await shot("project-notice");
    await press("Yes, start here");
    await see("New feature");
    await see("Nothing is being built here yet");
    await shot("home");
  });

  await step("create a feature", async () => {
    await press("New feature");
    await p.getByPlaceholder("Shout mode", { exact: false }).fill("Shout mode\nLet the CLI shout its input.");
    await press("Create feature");
    await see("The project manager has 1 question");
    await shot("clarify");
  });

  await step("answer Clarify with the recommendation", async () => {
    await press("Send answers");
    await see("Approve the spec");
    await shot("spec");
  });

  await step("comment on a line of the spec", async () => {
    await press("More document actions");
    await press("Comment on lines");
    await main().getByText("## Goal", { exact: true }).locator("visible=true").first().click();
    await p.getByPlaceholder(/Comment on line/).locator("visible=true").first().fill("Say who shouts: the CLI.");
    await press("Save comment");
    await see("not sent yet");
    await shot("spec-comment");
    await press("Back to the doc");
  });

  await step("approve the spec", async () => {
    await press("Approve the spec");
    await see("Approve the plan");
  });

  await step("approve the plan", async () => {
    await press("Approve the plan");
    await see("Approve the task list");
    await shot("tasks");
  });

  await step("approve the task list", async () => {
    await press("Approve the task list");
    await see("Build", 30000);
  });

  for (const key of ["REP-1", "REP-2"]) {
    await step(`review and accept ${key}`, async () => {
      // Back to the feature, then into the task once it waits on review.
      await p.getByText(key, { exact: true }).locator("visible=true").first().click();
      if (key === "REP-2") {
        // The scripted builder asks whether -s works too; the answer resumes its session.
        await see("The builder has a question", 240000);
        await shot("question");
        await p.getByPlaceholder("Your answer").locator("visible=true").first().fill("yes, -s too");
        await press("Answer");
      }
      await see("Your review", 240000);
      await see("Changes against");
      await see("where it forked from");
      await shot(`review-${key}`);
      await press("Accept");
      await see("Done", 60000);
      await p.getByText("Shout mode", { exact: true }).locator("visible=true").first().click();
    });
  }

  await step("Verify fails a check; ship with the gap", async () => {
    // "Ship with the gap" or "the gaps", by how many Verify found.
    await see("Ship with the gap", 240000);
    await shot("verify");
    await press(/^Ship with the gaps?$/, false);
    // It asks first (BUGS UI6).
    await press("Yes, ship with the gaps");
    await press(/^Prepare the ship/, false);
    await see("Ready to merge into");
  });

  await step("ship, confirming the merge into the checked-out main", async () => {
    await press(/^Ship [0-9a-f]{7}$/, false);
    await see("Merge there anyway");
    await shot("ship-confirm");
    await press("Merge there anyway");
    await see("Shipped", 60000);
    await shot("shipped");
  });

  await step("the project home with work in it", async () => {
    await p.getByText("Foundry", { exact: true }).first().click();
    // The project's card on Foundry's home: its progress bar is on no other card.
    await p.getByRole("img", { name: /\d+ done, \d+ in progress/ }).locator("visible=true").first().click();
    await see("Quick tasks");
    await shot("home-work");
    // Project settings sit behind the gear.
    await press("Project settings");
    await see("Ship features by");
    await shot("home-settings");
    await press("Hide project settings");
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(800); await shot("home-work-phone");
    await p.setViewportSize({ width: 1400, height: 1000 }); await p.waitForTimeout(500);
  });

  await step("ask the project manager", async () => {
    await press("Ask the project manager");
    await p.getByPlaceholder("Ask about progress", { exact: false }).fill("Where are we?");
    await press("Send");
    await see("Project manager ·", 120000);
    await shot("pm");
  });

  if (errors.length) {
    console.log("page errors:\n" + errors.join("\n"));
    process.exit(1);
  }
  log("UI flow passed");
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
