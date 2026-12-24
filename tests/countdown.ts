import { chromium } from "playwright";
import { launch } from "../src/server/server.ts";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const server = await launch();
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
mkdirSync("test-results", { recursive: true });
try {
  const host = await browser.newPage({
    viewport: { width: 360, height: 800 },
    reducedMotion: "reduce",
  });
  const guest = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  await host.goto(server.url);
  await host.getByRole("button", { name: "New match" }).waitFor();
  await host.getByText("New match").click();
  await host.getByLabel("Your name").fill("Lo");
  await host.getByLabel("Turn timer").selectOption("30");
  await host.locator("form .primary").click();
  const code = await host.locator("code").innerText();
  await guest.goto(server.url + "/?room=" + code);
  await guest.getByLabel("Your name").fill("Alex");
  await guest.getByRole("button", { name: "Join match" }).click();
  await host.getByText("Start match").click();
  await host.locator(".turn b").waitFor();
  const seconds = async (p: typeof guest) =>
    Number((await p.locator(".turn b").innerText()).split(":").at(-1));
  await host.waitForTimeout(2500);
  const before = await seconds(host);
  await host.reload();
  await host.locator(".turn b").waitFor();
  assert(before < 30 && (await seconds(host)) <= before);
  assert(Math.abs((await seconds(host)) - (await seconds(guest))) <= 1);
  await host.locator(".warn").waitFor({ timeout: 32000 });
  assert.match(await host.locator(".warn").innerText(), /Hurry!/);
  await host.screenshot({ path: "test-results/time-warning.png" });
  await guest
    .getByText("Your turn", { exact: true })
    .waitFor({ timeout: 6500 });
  await guest.getByText("Open with A or I", { exact: false }).waitFor();
  await host.getByRole("button", { name: "History" }).click();
  await host.getByText("Ran out of time", { exact: false }).first().waitFor();
  console.log(
    "Five-second warning, timeout history and opening handoff passed",
  );
} finally {
  await browser.close();
  server.close();
}
