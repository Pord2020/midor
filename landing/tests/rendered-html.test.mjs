import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    {
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("renders the Midor landing with real download paths", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Midor — Todo lo que guardas, vuelve a ser útil<\/title>/i);
  assert.match(html, /Todo lo que guardas, vuelve a ser útil\./);
  assert.match(html, /Midor_0\.1\.8_aarch64\.dmg/);
  assert.match(html, /Midor_0\.1\.8_x86_64\.dmg/);
  assert.match(html, /product\/home\.png/);
  assert.match(html, /product\/ask\.png/);
  assert.match(html, /product\/learn\.png/);
  assert.match(html, /product\/semanario\.png/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|Building your site/i);
});

test("ships every referenced product image", async () => {
  await Promise.all(
    [
      "public/midor-icon.png",
      "public/product/home.png",
      "public/product/ask.png",
      "public/product/learn.png",
      "public/product/semanario.png",
    ].map((path) => access(new URL(path, root))),
  );
});
