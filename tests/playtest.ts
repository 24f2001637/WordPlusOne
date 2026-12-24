import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("test-results", { recursive: true });
import { launch } from "../src/server/server.ts";
import { chromium, type Page } from "playwright";
const server = await launch(0, true),
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
  });
const a = await browser.newPage({ viewport: { width: 1366, height: 768 } }),
  b = await browser.newPage({
    viewport: { width: 360, height: 640 },
    isMobile: true,
    hasTouch: true,
  });
const click = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true }).click(),
  tile = (p: Page, i: number) => p.locator('[data-x="' + i + '"]'),
  snap = async (p: Page, name: string) => {
    await p.waitForTimeout(400);
    await p.screenshot({ path: "test-results/session-" + name + ".png" });
  };
for (const p of [a, b]) p.setDefaultTimeout(4500);
try {
  await a.goto(server.url);
  await click(a, "New match");
  await a.getByLabel("Your name").fill("AlexandriaWilson");
  await a.getByLabel("Board").selectOption("10");
  await click(a, "Create match");
  await b.goto(server.url + "/?match=" + (await a.locator("code").innerText()));
  await b.getByLabel("Your name").fill("SiddharthSharma");
  await click(b, "Join match");
  await b.locator("code").waitFor();
  await click(b, "Leave match");
  await a.getByText("Waiting for an opponent…").waitFor();
  await b.getByText("New match").waitFor();
  const code = await a.locator("code").innerText();
  await b.goto(server.url + "/?match=" + code);
  await click(b, "Join match");
  await click(a, "Start match");

  await tile(a, 44).click();
  await a.keyboard.press("a");
  await click(a, "Play word");
  await b.getByRole("button", { name: "Opening meaning" }).waitFor();
  await tile(b, 45).tap();
  await click(b, "T");
  await tile(b, 44).tap();
  await tile(b, 45).tap();
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [360, 640],
  ]) {
    await b.setViewportSize({ width, height });
    await snap(b, "compact-" + width);
    if (width === 320) {
      const before = (await tile(b, 45).boundingBox())!;
      await click(b, "Zoom");
      assert((await tile(b, 45).boundingBox())!.width > before.width);
      await snap(b, "zoom");
      const action = await b
        .getByRole("button", { name: "Play word" })
        .boundingBox();
      assert(action && action.y + action.height <= height);
      await b.reload();
      await b.getByRole("button", { name: "Fit", exact: true }).waitFor();
      assert.match(await b.locator(".preview").innerText(), /AT/);
      await click(b, "Fit");
    }
    const bounds = await b.locator(".row").boundingBox();
    assert(
      bounds && bounds.y + bounds.height <= height,
      JSON.stringify(bounds),
    );
    assert(
      await b.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await click(b, "Play word");
  await click(a, "Accept");
  await tile(a, 43).click();
  await a.keyboard.press("c");
  await tile(a, 43).dragTo(tile(a, 45));
  await click(a, "Play word");
  await snap(b, "small-review");
  await click(b, "Challenge");
  await a.locator("textarea").fill("A pet that purrs. ".repeat(28));
  await click(a, "Send explanation");
  await b.locator(".answer").waitFor();
  await snap(b, "long");
  assert(
    await b
      .locator(".definitionScroll")
      .evaluate((el) => el.scrollHeight > el.clientHeight),
  );
  const judge = await b
    .getByRole("button", { name: "Incorrect" })
    .boundingBox();
  assert(judge && judge.y + judge.height <= 640);
  await click(b, "Correct");
  await snap(b, "penalty");
  await click(b, "History");
  await b.locator(".clockNotice").waitFor();
  await snap(b, "hist");
  await click(b, "Close");
  await tile(b, 42).tap();
  await click(b, "S");
  await tile(b, 42).tap();
  await tile(b, 45).tap();
  const before = await b.locator(".turn b").innerText();
  await click(b, "Settings");
  await click(b, "Leave match");
  await click(b, "Step away");
  await b.locator(".resumeMatch").waitFor();
  await snap(b, "after-leave");
  await a.getByText(/is offline/).waitFor();
  await snap(a, "away");
  await b.locator(".resumeMatch").click();
  await b.locator(".preview").waitFor();
  assert.match(await b.locator(".preview").innerText(), /SCAT/);
  assert((await b.locator(".turn b").innerText()) <= before);
  assert.equal(await tile(a, 42).innerText(), "");
  await snap(b, "return");
  await click(b, "Play word");
  await click(a, "Accept");
  await click(a, "Pass turn");
  await click(a, "Pass");
  await click(b, "Pass turn");
  await click(b, "Pass");
  await b.getByText("You won!").waitFor();
  assert.deepEqual(await b.locator(".scores b").allTextContents(), ["4", "5"]);
  await snap(b, "ended");
  await click(b, "Rematch");
  await click(a, "Accept rematch");
  await tile(b, 73).tap();
  await click(b, "I");
  await click(b, "Play word");
  await a.getByRole("button", { name: "Opening meaning" }).waitFor();
  await snap(b, "rematch");
  assert.deepEqual(await b.locator(".scores b").allTextContents(), ["0", "1"]);
  assert.equal(await tile(b, 42).innerText(), "");
  console.log(
    "Live English, compact screens, lobby rejoin, long defense, draft return, clock, 4–5 finish and rematch passed",
  );
} finally {
  await browser.close();
  server.close();
}
