import { chromium } from "../../node_modules/@playwright/test/index.mjs";
import AxeBuilder from "../../node_modules/@axe-core/playwright/dist/index.js";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const baseUrl = process.env.MIDOR_LANDING_URL ?? "http://localhost:3000";
const artifactDir = path.resolve("artifacts");
const expectedDownloads = [
  "Midor_0.1.8_aarch64.dmg",
  "Midor_0.1.8_x86_64.dmg",
];

await mkdir(artifactDir, { recursive: true });
const browser = await chromium.launch();

try {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      colorScheme: "dark",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    const response = await page.goto(baseUrl, { waitUntil: "networkidle" });
    if (!response?.ok()) throw new Error(`Landing returned ${response?.status()}`);

    await page.getByRole("heading", { name: "Todo lo que guardas, vuelve a ser útil." }).waitFor();
    const hrefs = await page.locator('a[href*=".dmg"]').evaluateAll((links) =>
      links.map((link) => link.getAttribute("href") ?? ""),
    );
    for (const filename of expectedDownloads) {
      if (!hrefs.some((href) => href.endsWith(filename))) {
        throw new Error(`Missing download ${filename}`);
      }
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    if (overflow) throw new Error(`${viewport.name} has horizontal overflow`);

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = axe.violations.filter(
      (violation) => violation.impact === "critical" || violation.impact === "serious",
    );
    if (serious.length) {
      throw new Error(`Axe ${viewport.name}: ${JSON.stringify(serious, null, 2)}`);
    }
    if (errors.length) throw new Error(`${viewport.name}: ${errors.join("\n")}`);

    await page.screenshot({
      path: path.join(artifactDir, `landing-${viewport.name}.png`),
      fullPage: true,
      animations: "disabled",
    });
    await context.close();
  }

  const reducedContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const reduced = await reducedContext.newPage();
  await reduced.goto(baseUrl, { waitUntil: "networkidle" });
  const animationDuration = await reduced.locator(".hero-copy").evaluate(
    (element) => getComputedStyle(element).animationDuration,
  );
  if (!new Set(["0.01ms", "1e-05s"]).has(animationDuration)) {
    throw new Error(`Reduced motion duration is ${animationDuration}`);
  }
  await reducedContext.close();
} finally {
  await browser.close();
}

console.log("Landing QA: desktop, mobile, Axe, downloads and reduced motion PASS");
