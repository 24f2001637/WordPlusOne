import { ten } from "./ten.ts";
import { chromium, type Page } from "playwright";
import { launch } from "../src/server/server.ts";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const server = await launch();
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
mkdirSync("test-results", { recursive: true });
const a = await browser.newPage({ viewport: { width: 1280, height: 850 } });
const phone = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
const b = await phone.newPage({
  viewport: { width: 360, height: 800 },
  hasTouch: true,
  isMobile: true,
});
for (const p of [a, b]) {
  p.setDefaultTimeout(4000);
  p.on("pageerror", console.error);
}
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
const tile = (p: Page, x: number) => p.locator('[data-x="' + x + '"]');
const shot = (p: Page, key: string) =>
  p.screenshot({ path: "test-results/" + key + ".png", fullPage: true });
async function pass(p: Page) {
  await click(p, "Pass turn");
  await click(p, "Pass");
}
try {
  await a.goto(server.url);
  await a.getByRole("button", { name: "New match" }).waitFor();
  assert.equal(
    await a.locator("header .title").getAttribute("aria-label"),
    await a.title(),
  );
  await click(a, "Settings");
  await a.getByText("Demo dictionary · Limited word list").waitFor();
  await click(a, "Close");
  await a.waitForTimeout(350);
  await shot(a, "home");
  await b.goto(server.url);
  await b.getByRole("button", { name: "New match" }).waitFor();
  await b.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [768, 1024],
    [1366, 768],
    [1920, 1080],
  ]) {
    await b.setViewportSize({ width, height });
    await b.waitForTimeout(280);
    const lines = await b
      .locator(".homeScreen article > p")
      .evaluate((el) =>
        Math.round(
          el.getBoundingClientRect().height /
            parseFloat(getComputedStyle(el).lineHeight),
        ),
      );
    assert.equal(lines, 2, "Two-line introduction at " + width);
    const button = await b
      .getByRole("button", { name: "Join match" })
      .boundingBox();
    console.log("Home", width, button);
    await shot(b, "home-" + width);
    assert(button && button.y + button.height <= height);
    assert(
      await b.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await b.setViewportSize({ width: 360, height: 800 });
  await click(b, "Practice a turn");
  for (const name of ["Empty square", "T", "A", "End at T", "Play word"])
    await b
      .locator(".practice")
      .getByRole("button", { name, exact: true })
      .tap();
  await b.getByText(/AT \+2/).waitFor();
  await shot(b, "practice");
  await click(b, "Back to menu");
  await click(b, "How to play");
  for (const name of ["Empty square", "T", "A", "End at T", "Play word"])
    await b
      .locator(".practice")
      .getByRole("button", { name, exact: true })
      .tap();
  await b.getByText(/AT \+2 · One point per letter/).waitFor();
  await b.locator(".sample button").nth(1).tap();
  await b.locator(".sample button").nth(3).tap();
  await b.getByText("ART +3", { exact: true }).waitFor();
  await shot(b, "tutorial");
  await click(b, "Got it");
  await click(b, "New match");
  await b.waitForTimeout(350);
  await shot(b, "setup-phone");
  await click(b, "Back");
  await click(a, "Settings");
  await a.getByLabel("Sound effects").check();
  await a.waitForTimeout(350);
  await shot(a, "settings");
  await click(a, "Close");
  await click(a, "New match");
  await a.getByLabel("Your name").fill("Mira");
  assert.deepEqual(
    await a.getByLabel("Who goes first?").locator("option").allTextContents(),
    ["You", "Opponent", "Coin toss"],
  );
  await a.waitForTimeout(350);
  await shot(a, "create");
  await a.getByLabel("Board").selectOption("5");
  await a.getByLabel("Turn timer").selectOption("0");
  await click(a, "Create match");
  const code = await a.locator("code").innerText();
  // Drop just the transport, leaving Socket.IO and the game client running.
  await b.addInitScript(() => {
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        window.addEventListener("test-drop", () => this.close(), {
          once: true,
        });
      }
    };
  });
  await b.goto(server.url + "/?match=" + code);
  await b.getByLabel("Your name").fill("Rishi");
  await b.getByLabel("Word meanings").selectOption("hi");
  await click(b, "Join match");
  await a.waitForTimeout(350);
  await shot(a, "lobby");
  await b.getByText("Waiting for Mira to start the match…").waitFor();
  await shot(b, "lobby-phone");
  await click(a, "Start match");
  await tile(a, 0).focus();
  await a.keyboard.press("ArrowRight");
  await a.keyboard.press("Enter");
  await a.keyboard.press("i");
  assert.equal(await tile(a, 1).innerText(), "I");
  assert.equal(await tile(a, 0).innerText(), "");
  assert.equal(await a.locator('.board button[tabindex="0"]').count(), 1);
  await a.keyboard.press("Escape");
  await tile(a, 11).click();
  await a.keyboard.press("a");
  await click(a, "Play word");
  await b.getByText(/एक/).waitFor();
  await click(b, "Your turn · Continue");
  assert.equal(await b.locator(".stepHint").innerText(), "Tap to add a letter");
  await tile(b, 12).tap();
  await b.keyboard.press("z");
  assert.equal(await b.locator(".stepHint").innerText(), "Swipe to claim");
  assert.equal(await b.locator(".board .selected").count(), 0);
  assert(await b.getByRole("button", { name: "Play word" }).isDisabled());
  await b.keyboard.press("ArrowLeft");
  await b.keyboard.press("Enter");
  await b.keyboard.press("ArrowRight");
  await b.keyboard.press("Enter");
  await b.keyboard.press("Enter");
  await b.getByText(/Unknown word/).waitFor();
  assert.equal(await tile(b, 12).innerText(), "Z");
  await b.keyboard.press("t");
  assert.match(await b.locator(".preview").innerText(), /AT/);
  await click(b, "N");
  assert.match(await b.locator(".preview").innerText(), /AN/);
  await b.keyboard.press("Escape");
  await tile(b, 12).tap();
  await b.getByRole("button", { name: "T", exact: true }).tap();
  await tile(b, 12).tap();
  await tile(b, 11).tap();
  await b.getByText("Read left to right or top to bottom").waitFor();
  assert(await b.getByRole("button", { name: "Play word" }).isDisabled());
  await tile(b, 11).tap();
  await tile(b, 12).tap();
  await b.evaluate(() => window.dispatchEvent(new Event("test-drop")));
  await b.getByText(/Reconnecting/).waitFor();
  await b
    .getByText(/Reconnecting/)
    .waitFor({ state: "hidden", timeout: 10000 });
  assert.match(await b.locator(".preview").innerText(), /AT/);
  await b.reload();
  assert.match(await b.locator(".preview").innerText(), /AT/);
  assert.equal(await tile(a, 12).innerText(), "");
  await shot(b, "phone");
  await click(b, "Play word");
  await a.getByText(/In a particular place/).waitFor();
  assert.equal(await a.locator(".board .selected").count(), 2);
  await click(a, "Accept");
  await a.locator(".board .latest").waitFor();
  assert.equal(await a.locator(".board .selected").count(), 0);
  await tile(a, 11).click();
  await tile(a, 12).click();
  await a.getByText("AT already used").waitFor();
  assert(await a.getByRole("button", { name: "Play word" }).isDisabled());
  await tile(a, 10).click();
  await click(a, "C");
  await click(a, "Place letter (0)");
  await click(a, "Place letter");
  await tile(b, 10).getByText("C").waitFor();
  await tile(b, 10).dragTo(tile(b, 12));
  await click(b, "Play word");
  await a.reload();
  await click(a, "Accept");
  await tile(a, 6).click();
  await click(a, "R");
  await click(a, "Undo");
  await shot(a, "desktop");
  await pass(a);
  await pass(b);
  await a.getByText("Rishi wins!").waitFor();
  assert.equal(await a.locator(".victory").count(), 0);
  await b.locator(".victory").waitFor({ state: "attached" });
  assert.deepEqual(await a.locator(".scores b").allTextContents(), ["1", "5"]);
  await a.waitForTimeout(300);
  await shot(a, "results");
  assert.equal(
    await a
      .locator(".recapNav strong")
      .innerText()
      .then((t) => t.slice(0, 3)),
    "CAT",
  );
  assert.equal(await a.locator(".board .selected").count(), 3);
  await click(a, "Next word");
  assert.equal(await a.locator(".board .selected").count(), 2);
  await click(a, "Previous word");
  await shot(b, "results-phone");
  await click(b, "Hide board");
  assert(await b.locator(".board").isHidden());
  await click(b, "Show board");
  assert(await b.locator(".board").isVisible());
  await click(a, "History");
  await a.waitForTimeout(300);
  await shot(a, "history");
  await click(a, "Close");
  await click(a, "Rematch");
  await click(b, "Accept rematch");
  await tile(b, 11).tap();
  await click(b, "I");
  await click(b, "Play word");
  await click(a, "Your turn · Continue");
  await tile(a, 12).click();
  await click(a, "T");
  await tile(a, 11).click();
  await tile(a, 12).click();
  await click(a, "Play word");
  await b.getByRole("dialog").waitFor();
  await b.waitForTimeout(350);
  await shot(b, "review");
  await click(b, "Challenge");
  await a.locator("textarea").fill("किसी चीज़ की बात");
  await a.reload();
  assert.equal(await a.locator("textarea").inputValue(), "किसी चीज़ की बात");
  assert.equal(await a.locator(".meaning").count(), 0);
  await click(a, "Send explanation");
  await b.reload();
  await b.getByText("किसी चीज़ की बात").waitFor();
  await click(b, "Correct");
  await b.getByText("Pass turn").waitFor();
  await b.locator(".last").getByText("You −1").waitFor();
  assert.equal(await b.locator(".confetti").count(), 0);
  assert.deepEqual(await b.locator(".scores b").allTextContents(), ["2", "0"]);
  for (const width of [360, 390, 430, 1024]) {
    await b.setViewportSize({ width, height: 844 });
    assert(
      await b.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const box = await b.locator(".board").boundingBox();
    assert(box && Math.abs(box.width - box.height) < 2);
  }
  console.log(
    "Two Chrome contexts passed, 5x5 game, rematch, challenge, recovery and layouts",
  );
  await b.setViewportSize({ width: 390, height: 844 });
  await ten(a, b, server.url);
} catch (e) {
  for (const p of [a, b]) {
    console.log(await p.locator("body").innerText());
    await shot(p, p === a ? "failA" : "failB");
  }
  throw e;
} finally {
  await phone.close();
  await browser.close();
  server.close();
}
