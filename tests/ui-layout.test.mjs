import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { mockDesktop, startBrowser } from "./browser-fixture.mjs";

const widths = [360, 412, 768, 1280];

function luminance(color) {
  const channels = color.match(/\d+(?:\.\d+)?/g).slice(0, 3).map((channel) => {
    const value = Number(channel) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

for (const app of ["phone", "desktop"]) {
  test(`${app} shares theme tokens and fits all four widths`, { timeout: 35_000 }, async (t) => {
    const { browser, url } = await startBrowser(t, app === "phone" ? "dist-phone" : "dist");
    for (const scheme of ["light", "dark"]) {
      const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 360, height: 850 }, reducedMotion: "reduce" });
      if (app === "desktop") await mockDesktop(context, {
        files: [["C:/Images/sample-photo.png"]],
        jobs: [
          { id: "1", label: "Photo batch", status: "running", operation: "convert", createdAt: 0, progress: 42, outputs: [] },
          { id: "2", label: "Unreadable source", status: "failed", operation: "convert", createdAt: 0, error: "Could not read this image.", outputs: [] },
          { id: "3", label: "Converted PDF", status: "completed", operation: "convert", createdAt: 0, outputs: ["C:/Converted/sample.pdf"] },
        ],
      });
      const page = await context.newPage();
      for (const width of widths) {
        await page.setViewportSize({ width, height: 850 });
        await page.goto(url);
        await page.getByRole("heading", { name: app === "phone" ? "Convert images" : "Convert files" }).waitFor();
        if (app === "phone") {
          const png = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
          const name = `${"sample-with-a-long-name-".repeat(5)}.png`;
          await page.locator("#files").setInputFiles({ name, mimeType: "image/png", buffer: Buffer.from(png, "base64") });
          await page.getByText(name, { exact: true }).waitFor();
          await page.getByRole("button", { name: "Convert images" }).click();
          await page.getByText("Converted 1 of 1.").waitFor();
        } else {
          await page.getByRole("button", { name: "Browse files" }).click();
          await page.getByRole("radio", { name: "PNG", exact: true }).check();
        }
        const metrics = await page.evaluate(() => {
          const styles = getComputedStyle(document.documentElement);
          const button = document.querySelector(".button.primary, #convert");
          const action = getComputedStyle(button);
          const page = getComputedStyle(document.body);
          const muted = getComputedStyle(document.querySelector("h1 + p")).color;
          return {
            action: [action.color, action.backgroundColor],
            text: [page.color, page.backgroundColor],
            muted: [muted, page.backgroundColor],
            theme: styles.colorScheme,
            width: document.documentElement.scrollWidth,
            accent: styles.getPropertyValue("--brand-indigo").trim(),
            target: button.getBoundingClientRect().height,
          };
        });
        assert.equal(metrics.accent.toLowerCase(), "#6366f1");
        assert.equal(metrics.theme, scheme);
        assert.equal(metrics.width, width);
        assert.ok(metrics.target >= (app === "phone" ? 48 : 32));
        for (const colors of [metrics.action, metrics.text, metrics.muted]) {
          assert.ok(contrast(...colors) >= 4.5, `Contrast below 4.5 at ${app} ${scheme} ${width}: ${colors}`);
        }
        if (process.env.OMNI_SCREENSHOTS) {
          await mkdir(process.env.OMNI_SCREENSHOTS, { recursive: true });
          await page.screenshot({ path: join(process.env.OMNI_SCREENSHOTS, `${app}-${scheme}-${width}.png`), fullPage: true });
        }
        if (app === "desktop") {
          for (const [tab, heading] of [["YouTube", "Download media"], ["Queue", "Queue"], ["History", "History"], ["Settings", "Settings"]]) {
            await page.getByRole("navigation").getByRole("button", { name: tab, exact: true }).click();
            await page.getByRole("heading", { name: heading, exact: true }).waitFor();
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `${tab} at ${width} in ${scheme}`);
          }
        }
      }
      await context.close();
    }
  });
}
