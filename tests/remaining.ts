import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { launch } from "../src/server/server.ts";

let calls = 0,
  translations = 0;
const server = await launch(
  0,
  true,
  async (w) => {
    const { lookup } = await import("../src/server/lexicon.ts");
    const result = await lookup(w, true);
    // Deliberately unmatched dictionary gloss to exercise the provider fallback.
    if (w === "SCAT")
      result.senses = [{ pos: "verb", en: "Leave in a hurry." }];
    return result;
  },
  async (word, senses) => {
    if (word !== "SCAT" || ++translations === 1) throw Error("offline");
    return senses.map((s) => ({ ...s, local: "भाग जाना" }));
  },
  undefined,
  undefined,
  async (word, answer) => {
    if (word === "SCAT") {
      assert.equal(answer, "to leave quickly or go away");
      if (++calls === 1) throw Error("temporary outage");
    }
    return "correct";
  },
);
const browser = await chromium.launch({ channel: "chrome" });
const profile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
profile.setDefaultTimeout(6000);
const a = await profile.newPage();
let b = await profile.newPage();
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
const tile = (p: Page, i: number) => p.locator('[data-x="' + i + '"]');
async function play(p: Page, i: number, l: string, from?: number) {
  await tile(p, i).tap();
  await click(p, l);
  if (from !== undefined) {
    await tile(p, from).tap();
    await tile(p, 13).tap();
  }
  await click(p, "Play word");
}
try {
  await a.goto(server.url);
  await click(a, "New match");
  const rules = a.getByLabel("Match rules");
  assert.equal(await rules.inputValue(), "classic");
  await rules.selectOption("competitive");
  await a.getByText(/Play pauses on disconnect/).waitFor();
  assert(
    await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await rules.selectOption("classic");
  await a.getByLabel("Your name").fill("Mira");
  await a.getByLabel("Word meanings").selectOption("hi");
  await a.getByLabel("Turn timer").selectOption("0");
  await click(a, "Create match");
  const code = await a.locator("code").innerText();
  await b.goto(server.url + "/?match=" + code);
  await b.getByLabel("Your name").fill("Rishi");
  await click(b, "Join match");
  await click(a, "Start match");
  await play(a, 12, "A");
  await click(b, "Your turn · Continue");
  await play(b, 13, "T", 12);
  await click(a, "Challenge");
  const draft = "At a particular location";
  await b.locator("textarea").fill(draft);
  await b.waitForFunction(() =>
    Object.keys(localStorage).some((k) => k.startsWith("wp1-answer:")),
  );
  assert(
    !(await a.evaluate(() => JSON.stringify(localStorage))).includes(draft),
  );
  await b.close();
  b = await profile.newPage();
  await b.goto(server.url);
  await b.locator(".resumeMatch").click();
  await b.locator("textarea").waitFor();
  console.log(
    "Draft restored",
    (await b.locator("textarea").inputValue()) === draft,
  );
  await b.waitForFunction(
    (s) => document.querySelector("textarea")?.value === s,
    draft,
  );
  await b.locator("textarea").fill(draft);
  await click(b, "Send explanation");
  await play(a, 11, "C", 11);
  await click(b, "Accept");
  await click(b, "Settings");
  await click(b, "Step away");
  await click(b, "Step away");
  await b.locator(".resumeMatch").waitFor();
  // Model a copied or stale room-only record containing the other tab's token.
  await b.evaluate(
    ({ code, seat }) => {
      const key = "return-to-" + code,
        prior = JSON.parse(sessionStorage.getItem(key) || "{}");
      sessionStorage.setItem(key, JSON.stringify({ ...prior, me: 1, seat }));
    },
    { code, seat: await a.evaluate(() => sessionStorage.seat) },
  );
  await b.locator(".resumeMatch").first().click();
  await b.getByText("Your turn", { exact: true }).waitFor();
  assert(await a.locator(".scores .you").isVisible());
  await play(b, 10, "S", 10);
  await click(a, "Challenge");
  await b.locator("textarea").fill("to leave quickly or go away");
  await click(b, "Send explanation");
  await a.locator(".verdict").waitFor();
  console.log("SCAT", await a.locator(".verdict").innerText(), calls);
  {
    assert.equal(calls, 2);
    assert.deepEqual(await a.locator(".scores b").allTextContents(), [
      "2",
      "6",
    ]);
  }
  for (const p of [a, b]) {
    await click(p, "Pass turn");
    await click(p, "Pass");
  }
  await a.locator(".recap").waitFor();
  await click(a, "History");
  await a.getByText("Meaning of SCAT", { exact: true }).click();
  const entry = a.locator(".historyDefinition[open]");
  console.log("Translation buttons", await entry.getByRole("button").count());
  {
    await entry.getByRole("button", { name: /Hindi/ }).click();
    await entry.getByText("भाग जाना", { exact: false }).first().waitFor();
    assert.equal(translations, 2);

    await b
      .locator(".recap")
      .getByText("भाग जाना", { exact: false })
      .first()
      .waitFor();
    assert.equal(
      await b.evaluate(
        () =>
          Object.keys(localStorage).filter((k) => k.startsWith("wp1-answer:"))
            .length,
      ),
      0,
    );
  }
} finally {
  await browser.close();
  server.close();
}
