import { rows } from "./fixture.ts";
import type { Page } from "playwright";
import assert from "node:assert/strict";
export async function ten(a: Page, b: Page, url: string) {
  const click = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true }).click();
  const tile = (p: Page, x: number) => p.locator('[data-x="' + x + '"]');
  for (const p of [a, b]) {
    await p.evaluate(() => sessionStorage.clear());
    await p.goto(url);
  }
  await click(a, "New match");
  await a.getByLabel("Your name").fill("Rishi");
  await a.getByLabel("Word meanings").selectOption("en");
  await a.getByLabel("Board").selectOption("10");
  await click(a, "Create match");
  const code = await a.locator("code").innerText();
  await click(b, "Join match");
  await b.getByLabel("Your name").fill("Mira");
  await b.getByLabel("Match code").fill(code);
  await b.getByLabel("Word meanings").selectOption("hi");
  await click(b, "Join match");
  await click(a, "Start match");
  for (const [j, [i, l, x, y, w, u, v]] of rows.entries()) {
    const [maker, judge] = j % 2 ? [b, a] : [a, b];
    await tile(maker, i).click();
    await click(maker, l);
    if (j) {
      await tile(maker, x).click();
      await tile(maker, y).click();
    }
    await click(maker, "Play word");
    if (!j) await click(judge, "Opening meaning");
    const dialog = judge.getByRole("dialog");
    await dialog
      .getByText(w + (j ? " Worth " : " +") + w.length, { exact: true })
      .waitFor();
    assert.equal((await dialog.innerText()).includes("हिन्दी"), judge === b);
    assert.equal(await maker.getByRole("dialog").count(), 0);
    await click(judge, j ? "Accept" : "Your turn · Continue");
    await judge.getByText("Pass turn").waitFor();
    assert.deepEqual(await judge.locator(".scores b").allTextContents(), [
      String(u),
      String(v),
    ]);
  }
  await a.screenshot({ path: "test-results/ten-desktop.png", fullPage: true });
  await b.setViewportSize({ width: 390, height: 844 });
  await b.screenshot({ path: "test-results/ten-phone.png", fullPage: true });
  await b.waitForTimeout(1450);
  for (const [width, height] of [
    [844, 390],
    [667, 375],
    [360, 800],
    [390, 844],
    [768, 1024],
    [1366, 768],
    [1920, 1080],
  ]) {
    await b.setViewportSize({ width, height });
    await b.waitForTimeout(240);
    await b.screenshot({ path: "test-results/play-" + width + ".png" });
    const box = await b.locator(".board").boundingBox();
    const action = await b.locator(".controls .primary").boundingBox();
    console.log(width, box, action);
    assert(box && Math.abs(box.width - box.height) < 2);
    assert(action && action.y + action.height <= height);
    const secondary = await b.locator(".row").boundingBox();
    assert(secondary && secondary.y + secondary.height <= height);
    assert(
      await b.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await b.setViewportSize({ width: 390, height: 844 });
  const touch = await b.context().newCDPSession(b);
  const dots = await Promise.all(
    [46, 56, 66].map(async (i) => {
      const box = (await tile(b, i).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }),
  );
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [dots[0]],
  });
  for (const point of dots.slice(1))
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point],
    });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  assert.match(await b.locator(".preview").innerText(), /HEN/);
  await b.waitForTimeout(250);
  await b.screenshot({ path: "test-results/selection.png" });
  await click(b, "Claim word");
  await a.getByRole("button", { name: "Challenge" }).waitFor();
  await a.waitForTimeout(350);
  await a.screenshot({ path: "test-results/desktop-review.png" });
  await click(a, "Challenge");
  await b.locator("textarea").fill("A baby goat");
  await click(b, "Send explanation");
  await click(a, "Incorrect");
  await a.getByText("Pass turn").waitFor();
  assert.deepEqual(await a.locator(".scores b").allTextContents(), [
    "20",
    "19",
  ]);
  console.log("Chrome fixture passed, 20–20 and failed HEN defense");
}
