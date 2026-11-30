import { chromium } from "../../node_modules/@playwright/test/index.mjs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const baseUrl = process.env.MIDOR_CAPTURE_URL ?? "http://127.0.0.1:3460";
const outputDir = path.resolve("public/product");

const shots = [
  { path: "/", file: "home.png", waitFor: "Tu cerebro, listo para usar" },
  { path: "/learn", file: "learn.png", waitFor: "Centro de Aprendizaje" },
  { path: "/digest", file: "semanario.png", waitFor: "El Semanario" },
  { path: "/graph", file: "graph.png", waitFor: "Grafo del Second Brain" },
  { path: "/ask", file: "ask.png", waitFor: "Pregunta en lenguaje natural" },
];

await mkdir(outputDir, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  colorScheme: "dark",
  reducedMotion: "reduce",
  deviceScaleFactor: 1,
});

try {
  for (const shot of shots) {
    const page = await context.newPage();
    const response = await page.goto(`${baseUrl}${shot.path}`, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    if (!response?.ok()) {
      throw new Error(`${shot.path} returned ${response?.status() ?? "no response"}`);
    }
    await page.getByText(shot.waitFor, { exact: false }).first().waitFor({ timeout: 20_000 });
    await page.waitForLoadState("networkidle");
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.screenshot({
      path: path.join(outputDir, shot.file),
      fullPage: false,
      animations: "disabled",
    });
    await page.close();
  }
} finally {
  await browser.close();
}
