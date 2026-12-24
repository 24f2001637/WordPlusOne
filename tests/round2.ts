import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { launch } from "../src/server/server.ts";
import { openStore } from "../src/server/storage.ts";
import { mkdirSync, mkdtempSync } from "node:fs";
mkdirSync("test-results", { recursive: true });
const path = mkdtempSync("test-results/chrome-restart-") + "/game.sqlite";
const boot = (port: number) =>
  launch(
    port,
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    async () => "example_only",
    openStore(path),
  );
let server = await boot(0);
const browser = await chromium.launch({ channel: "chrome" });
const desktop = await browser.newContext(),
  mobile = await browser.newContext({
    viewport: { width: 360, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
const a = await desktop.newPage();
let b = await mobile.newPage();
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const click = (p: Page, name: string) => button(p, name).click();
const tile = (p: Page, i: number) => p.locator('[data-x="' + i + '"]');
async function play(
  p: Page,
  i: number,
  l: string,
  start?: number,
  end?: number,
) {
  await tile(p, i).click();
  await p.keyboard.press(l);
  if (start !== undefined) {
    await tile(p, start).click();
    await tile(p, end!).click();
  }
  await click(p, "Play word");
}
try {
  desktop.setDefaultTimeout(6000);
  mobile.setDefaultTimeout(6000);
  await a.goto(server.url);
  const credential = (await desktop.cookies()).find(
    (c) => c.name === "wp1-local",
  );
  assert(credential?.httpOnly);
  assert(!(await a.evaluate(() => document.cookie)).includes("wp1-local"));
  await a.evaluate(() => (localStorage.player = "1234567890123456789"));
  await a.reload();
  await click(a, "New match");
  const name = a.getByLabel("Your name");
  assert.equal((await name.inputValue()).length, 16);
  await name.fill("1234567890123456789");
  assert.equal((await name.inputValue()).length, 16);
  await a.getByText("16/16").waitFor();
  await name.fill("   ");
  await click(a, "Create match");
  await a.getByText(/visible character/).waitFor();
  await name.fill("Mira");
  await a.getByLabel("Board").selectOption("5");
  await a.getByLabel("Turn timer").selectOption("60");
  await click(a, "Create match");
  const code = await a.locator("code").innerText(),
    link = server.url + "/?match=" + code;
  async function join(p: Page) {
    await p.goto(link);
    await p.getByLabel("Your name").fill("Rishi");
    await click(p, "Join match");
  }
  await join(b);
  await click(a, "Start match");
  await play(a, 12, "a");
  await click(b, "Opening meaning");
  await a
    .getByText(/Timer paused/)
    .first()
    .waitFor();
  console.log("opening", await a.locator(".controls").innerText());
  assert.match(
    await a.locator(".controls").innerText(),
    /reviewing the opening word/i,
  );
  await click(b, "Your turn · Continue");
  await play(b, 13, "t", 12, 13);
  await click(a, "Challenge");
  await b.locator("textarea").waitFor();
  async function recover() {
    await b.close();
    const port = Number(new URL(server.url).port);
    server.close();
    server = await boot(port);
    await a.reload();
    await a.getByText(/You challenged AT/).waitFor();
    b = await mobile.newPage();
    await b.goto(server.url);
    await b.locator(".resumeMatch").first().click();
    await tile(b, 13).waitFor();
    assert.equal(await tile(b, 13).innerText(), "T");
  }
  await recover();
  await b.locator("textarea").waitFor();
  await b.locator("textarea").fill("An elephant is a large mammal.");
  await click(b, "Send explanation");
  const reason = await a.locator(".correction").innerText();
  console.log("ruling", reason);
  assert.match(reason, /did not describe a meaning of AT/);
  await play(a, 11, "c", 11, 13);
  await click(b, "Accept");
  await play(b, 14, "s", 11, 14);
  const error = await b.getByRole("alert").first().innerText();
  console.log("plural", error);
  assert(!/\bCAT\b/.test(error));
  for (const p of [b, a]) {
    await click(p, "Pass turn");
    await click(p, "Pass");
  }
  await a.locator(".recapNav").waitFor();
  console.log("own definitions", await a.locator(".recap .meaning").count());
  assert((await a.locator(".recap .meaning").count()) > 0);
  await click(b, "History");
  assert.equal(await b.locator(".historyDefinition").count(), 3);
  await b.getByText("Meaning of AT", { exact: true }).click();
  await b.locator(".historyDefinition[open] .meaning").first().waitFor();
  assert(
    await b
      .locator("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await b.screenshot({ path: "test-results/round2-history.png" });
  await click(b, "Close");
  const alreadyOpen = await mobile.newPage();
  await alreadyOpen.goto(link);
  await alreadyOpen.getByLabel("Your name").waitFor();
  await b.close();
  b = await mobile.newPage();
  {
    const stranger = await browser.newPage();
    await join(stranger);
    await stranger.getByText(/match is full/).waitFor({ timeout: 5000 });
    await b.goto(link);
    await b.locator(".resumeMatch").first().waitFor();
    await alreadyOpen.getByLabel("Your name").fill("Rishi");
    await click(alreadyOpen, "Join match");
    await alreadyOpen.locator(".recapNav").waitFor();
    await alreadyOpen.close();
    await b.locator(".resumeMatch").first().click();
    await b.locator(".recapNav").waitFor();
    await click(a, "Rematch");
    await click(b, "Accept rematch");
    await b.getByText("Your turn", { exact: true }).waitFor();
    assert.equal(await b.locator(".board button:not(:empty)").count(), 0);
    await b.waitForTimeout(1300);
    const timer = await b.getByRole("timer").innerText();
    await b.close();
    b = await mobile.newPage();
    await b.goto(link);
    await b.locator(".resumeMatch").first().waitFor();
    await b.screenshot({ path: "test-results/round2-resume.png" });
    await b.getByLabel("Your name").fill("Rishi");
    await click(b, "Join match");
    await b.getByText("Your turn", { exact: true }).waitFor();
    assert((await b.getByRole("timer").innerText()) <= timer);
    assert.deepEqual(await b.locator(".scores b").allTextContents(), [
      "0",
      "0",
    ]);
    console.log(
      "Tab recovery, matching name, history, identity isolation, rematch and timed resume passed",
    );
  }
} finally {
  await browser.close();
  server.close();
}
