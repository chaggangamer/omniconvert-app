import assert from "node:assert/strict";
import { test } from "node:test";
import { mockDesktop, startBrowser } from "./browser-fixture.mjs";

test("desktop drop appends files and the current destination is clear", { timeout: 12_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext();
  await mockDesktop(context, { outputDir: "", files: [["C:/Images/first.png"]], folders: ["C:/My Photos"] });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Browse files" }).click();
  await page.getByText("first.png", { exact: true }).waitFor();
  await page.waitForFunction(() => window.desktopTest.listening());
  await page.evaluate(() => window.desktopTest.drop("C:/Images/second.png"));
  await page.getByText("second.png", { exact: true }).waitFor();
  assert.equal(await page.getByText("first.png", { exact: true }).count(), 1);
  if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");
  const output = page.getByRole("group", { name: "Output folder for this job" });
  await output.getByText("Choose a folder").waitFor();
  assert.equal(await page.getByRole("button", { name: "Add to queue" }).isDisabled(), true);
  await output.getByRole("button", { name: "Change output folder for this job" }).click();
  await output.getByText("C:/My Photos").waitFor();
  await page.getByRole("radio", { name: "PNG", exact: true }).check();
  await page.getByRole("button", { name: "Add to queue" }).click();
  await page.waitForFunction(() => window.desktopTest.requests.length === 2);
  assert.deepEqual(await page.evaluate(() => window.desktopTest.requests), [
    { inputs: ["C:/Images/first.png"], outputDir: "C:/My Photos", options: { operation: "convert", format: "png" } },
    { inputs: ["C:/Images/second.png"], outputDir: "C:/My Photos", options: { operation: "convert", format: "png" } },
  ]);
});

test("long format lists are searchable and submit the selected visible choice", { timeout: 12_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext();
  await mockDesktop(context, {
    files: [["C:/Images/source.png"]],
    formats: ["png", "jpeg", "webp", "bmp", "tiff", "avif", "ico", "jxl"],
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Browse files" }).click();
  await page.getByRole("searchbox", { name: "Search Format" }).fill("jxl", { timeout: 2000 });
  assert.equal(await page.getByRole("radio", { name: "PNG" }).count(), 0);
  await page.getByRole("radio", { name: "JXL" }).check();
  await page.getByRole("button", { name: "Add to queue" }).click();
  assert.equal(await page.evaluate(() => window.desktopTest.requests[0].options.format), "jxl");
});

test("long watch folders stay inside the settings panel", { timeout: 10_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const folder = `C:/Photos/${"really-long-folder-name-".repeat(10)}`;
  await mockDesktop(context, { folders: [folder] });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Change watch source folder" }).click();
  await page.getByText(folder, { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
});

test("desktop distinguishes pending work from an empty queue and exposes finished output", { timeout: 12_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext();
  const output = "C:/Converted/source-converted.pdf";
  await mockDesktop(context, {
    delays: { list_jobs: 1800, conversion_capabilities: 700 },
    files: [["C:/Images/source.png"]],
    jobs: [{ id: "1", label: "Source", status: "completed", operation: "convert", createdAt: 0, outputs: [output] }],
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Queue", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Loading jobs" }).waitFor({ timeout: 1000 });
  assert.equal(await page.getByText("Queue is empty").count(), 0);
  await page.getByRole("button", { name: "Open output folder" }).click();
  assert.deepEqual(await page.evaluate(() => window.desktopTest.requests.at(-1)), { command: "open_output_folder", path: output });

  await page.getByRole("button", { name: "Convert", exact: true }).first().click();
  await page.getByRole("button", { name: "Browse files" }).click();
  await page.getByRole("status").filter({ hasText: "Checking compatible formats" }).waitFor({ timeout: 500 });
  await page.getByRole("radio", { name: "PNG" }).waitFor();
});

test("closing the drop picker restores keyboard focus", { timeout: 10_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext();
  await mockDesktop(context);
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Browse files" }).focus();
  await page.waitForFunction(() => window.desktopTest.listening());
  await page.evaluate(() => window.desktopTest.drop("C:/Images/drop.png"));
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await dialog.count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Browse files");
});

test("the quality slider shows only for formats where it changes the output", { timeout: 12_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext();
  await mockDesktop(context, { files: [["C:/Images/source.png"]], folders: ["C:/Out"], formats: ["png", "jpeg", "gif", "webp"] });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Browse files" }).click();
  const slider = page.getByRole("slider");
  await page.getByRole("radio", { name: "PNG", exact: true }).check();
  assert.equal(await slider.count(), 0);
  await page.getByRole("radio", { name: "GIF", exact: true }).check();
  assert.equal(await slider.count(), 0);
  await page.getByRole("radio", { name: "JPEG", exact: true }).check();
  assert.equal(await slider.count(), 1);
  await slider.fill("60");
  await page.getByRole("radio", { name: "WEBP", exact: true }).check();
  assert.equal(await slider.count(), 1);
  await page.getByRole("group", { name: "Output folder for this job" }).getByRole("button", { name: "Change output folder for this job" }).click();
  await page.getByRole("button", { name: "Add to queue" }).click();
  assert.deepEqual(await page.evaluate(() => window.desktopTest.requests[0].options), { operation: "convert", format: "webp", quality: 60 });
});

test("the YouTube page opens from the sidebar and from a button on the convert page", { timeout: 12_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext();
  await mockDesktop(context, {});
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "YouTube download" }).click();
  await page.getByRole("heading", { name: "Download media" }).waitFor();
  await page.getByRole("button", { name: "Convert", exact: true }).click();
  await page.getByRole("heading", { name: "Convert files" }).waitFor();
  await page.getByRole("button", { name: "YouTube", exact: true }).click();
  await page.getByRole("heading", { name: "Download media" }).waitFor();
});

test("several files become one job each, so one bad file cannot fail the rest", { timeout: 12_000 }, async (t) => {
  const { browser, url } = await startBrowser(t, "dist");
  const context = await browser.newContext();
  await mockDesktop(context, { files: [["C:/Images/one.png", "C:/Images/two.png", "C:/Images/three.png"]], folders: ["C:/Out"] });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Browse files" }).click();
  await page.getByText("three.png", { exact: true }).waitFor();
  await page.getByRole("radio", { name: "PNG", exact: true }).check();
  await page.getByRole("group", { name: "Output folder for this job" }).getByRole("button", { name: "Change output folder for this job" }).click();
  await page.getByRole("button", { name: "Add to queue" }).click();
  await page.waitForFunction(() => window.desktopTest.requests.length === 3);
  const inputs = await page.evaluate(() => window.desktopTest.requests.map((request) => request.inputs));
  assert.deepEqual(inputs, [["C:/Images/one.png"], ["C:/Images/two.png"], ["C:/Images/three.png"]]);
});
