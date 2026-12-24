import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { launch } from "../src/server/server.ts";
import { lookup, translate } from "../src/server/lexicon.ts";
import { mkdirSync } from "node:fs";
mkdirSync("test-results", { recursive: true });
let fail = false,
  failHindi = true;
const server = await launch(
  0,
  false,
  async (w) => (fail ? { status: "unavailable", senses: [] } : lookup(w)),
  async (...args) => {
    if (args[0] === "AN") await new Promise((r) => setTimeout(r, 4000));
    if (args[0] === "CAN" && failHindi) throw Error("offline");
    return translate(...args);
  },
  undefined,
  undefined,
  async () => "correct",
);
const browser = await chromium.launch({ channel: "chrome" });
const a = await browser.newPage({ viewport: { width: 1366, height: 768 } }),
  b = await browser.newPage({
    viewport: { width: 360, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
for (const p of [a, b]) {
  p.setDefaultTimeout(5500);
  p.on("pageerror", console.error);
}
const button = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true }),
  click = (p: Page, name: string) => button(p, name).click(),
  tile = (p: Page, x: number) => p.locator('[data-x="' + x + '"]');
const shot = async (p: Page, key: string) => {
  await p.waitForTimeout(330);
  await p.screenshot({ path: "test-results/qa-" + key + ".png" });
};
try {
  const home = await a.goto(server.url);
  assert.equal(home?.headers()["cache-control"], "no-store");
  await click(a, "New match");
  await a.getByLabel("Your name").fill("AlexandriaWilson");
  await a.getByLabel("Word meanings").selectOption("hi");
  await a.getByLabel("Board").selectOption("7");
  await a.getByLabel("Turn timer").selectOption("30");
  await click(a, "Create match");
  const link = server.url + "/?match=" + (await a.locator("code").innerText());
  const childPromise = a.waitForEvent("popup");
  await a.evaluate((url) => window.open(url, "_blank"), link);
  const child = await childPromise;
  await child.getByLabel("Your name").waitFor();
  await child.evaluate(() => {
    localStorage.player = "Other";
    localStorage.lang = "en";
  });
  await child.close();
  await b.goto(link);
  await b.getByLabel("Your name").fill("SiddharthSharma");
  await b.getByLabel("Word meanings").selectOption("hi");
  await click(b, "Join match");
  await click(a, "Start match");
  await click(a, "How to play");
  await a.getByText(/Lex judges your explanation/).waitFor();
  await click(a, "Got it");
  await a.locator(".playerName").first().click();
  await a.getByText(/AlexandriaWilson.*Online/).waitFor();
  assert(await a.getByText(/SiddharthSharma.*Online/).isVisible());
  await click(a, "Close");
  await tile(a, 24).click();
  await click(a, "A");
  await click(a, "Play word");
  await click(b, "Opening meaning");
  await b.waitForTimeout(2000);
  await shot(b, "meaning");
  assert.match(await b.locator(".reviewClock").innerText(), /paused/);
  await b.reload();
  await b.locator(".reviewClock").waitFor();
  await click(b, "Your turn · Continue");
  await tile(b, 25).tap();
  await click(b, "N");
  assert.equal(await b.locator(".board .selected").count(), 0);
  assert.equal(await button(b, "Opening meaning").count(), 0);
  await tile(b, 24).tap();
  await tile(b, 25).tap();
  await click(b, "Play word");
  await a.locator(".meaning").first().waitFor();
  await shot(a, "translation");
  assert(await a.getByText(/Loading Hindi/).isVisible());
  assert(
    await a
      .locator(".translationStatus")
      .evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <= innerHeight &&
          !el.closest(".definitionScroll"),
      ),
  );
  assert.match(await a.locator(".challengeInfo").innerText(), /Opponent \+2/);
  assert.equal(
    await button(a, "Accept").getAttribute("aria-describedby"),
    "acceptEffect",
  );
  assert(await button(a, "Challenge").isEnabled());
  await click(a, "Accept");
  await tile(a, 23).click();
  await click(a, "C");
  assert(await button(a, "Play word").isDisabled());
  await tile(a, 23).click();
  await tile(a, 25).click();
  fail = true;
  await click(a, "Play word");
  await button(a, "Retry word").waitFor();
  await shot(a, "outage");
  fail = false;
  await click(a, "Retry word");
  await b.getByText(/Hindi translation failed/).waitFor();
  assert(await button(b, "Challenge").isEnabled());
  assert(await button(b, "Accept").isEnabled());
  await shot(b, "fallback");
  await a.goto("about:blank");
  await b
    .locator(".review")
    .getByText("Opponent offline", { exact: true })
    .waitFor();
  await a.goto(server.url);
  await b
    .locator(".review")
    .getByText("Opponent offline", { exact: true })
    .waitFor({ state: "hidden" });
  assert.equal(await a.locator(".meaning").count(), 0);
  failHindi = false;
  await click(b, "Retry Hindi");
  await b.getByText(/सकना/).waitFor();
  await click(b, "Challenge");
  await a.locator("textarea").fill("A metal container");
  await click(a, "Send explanation");
  for (const p of [a, b]) {
    await p.locator(".verdict").waitFor();
    assert.deepEqual(await p.locator(".scores b").allTextContents(), [
      "4",
      "1",
    ]);
    assert.match(await p.locator(".verdict").innerText(), /Correct/);
    await p.locator(".verdict").click();
    await p
      .locator(".historyList")
      .getByText("Lex · Correct", { exact: true })
      .waitFor();
    assert.equal(await p.locator(".correction").count(), 0);
    await click(p, "Close");
  }
  await shot(b, "ruling");
  await tile(b, 23).tap();
  await tile(b, 25).tap();
  await b.getByText("CAN already used").waitFor();
  await click(b, "Undo");
  await tile(b, 26).tap();
  await click(b, "S");
  await tile(b, 23).tap();
  await tile(b, 26).tap();
  await click(b, "Play word");
  await b.getByText(/is plural/).waitFor();
  await shot(b, "plural");
  assert(await button(b, "Play word").isDisabled());
  for (const p of [b, a]) {
    await click(p, "Pass turn");
    await click(p, "Pass");
  }
  await b.getByText(/3 submitted/).waitFor();
  assert.match((await b.locator(".summary").textContent()) ?? "", /1 defended/);
  await shot(b, "summary");
  console.log(
    "7x7 timed passed, isolation, deadline, translation, dictionary retry, Lex, duplicate, plural, results",
  );
  for (const p of [a, b]) {
    await click(p, "Return home");
    await button(p, "New match").waitFor();
  }
  await click(a, "New match");
  await a.getByLabel("Your name").fill("Pat");
  await a.getByLabel("Board").selectOption("5");
  await a.getByLabel("Turn timer").selectOption("0");
  await click(a, "Create match");
  await b.goto(server.url + "/?match=" + (await a.locator("code").innerText()));
  await b.getByLabel("Your name").fill("Pat");
  await click(b, "Join match");
  await click(a, "Start match");
  await tile(a, 0).click();
  await click(a, "I");
  await click(a, "Play word");
  await a.getByText(/is reviewing the opening word/).waitFor();
  await click(b, "Your turn · Continue");
  await a.getByText(/is choosing a move/).waitFor();
  for (let i = 1; i < 25; i++) {
    const p = i % 2 ? b : a;
    await button(p, "Pass turn").waitFor();
    await tile(p, i).click();
    await click(p, "X");
    await click(p, "Place letter (0)");
    await click(p, "Place letter");
  }
  for (const p of [a, b]) {
    await p.getByText(/Board full/).waitFor();
    assert.equal(await p.locator(".board button:not(:empty)").count(), 25);
    assert.deepEqual(await p.locator(".scores b").allTextContents(), [
      "1",
      "0",
    ]);
  }
  await shot(b, "full");
  console.log("5x5 unlimited full board passed");
} catch (e) {
  for (const p of [a, b])
    console.log((await p.locator("body").innerText()).slice(-600));
  throw e;
} finally {
  await browser.close();
  server.close();
}
