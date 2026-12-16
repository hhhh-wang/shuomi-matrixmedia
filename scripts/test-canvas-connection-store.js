"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildSync } = require("esbuild");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "matrixmedia-canvas-settings-"));
try {
  const outfile = path.join(temp, "store.cjs");
  buildSync({
    entryPoints: [path.resolve(__dirname, "../src/main/services/canvasConnectionStore.js")],
    bundle: true, format: "cjs", platform: "node", outfile,
  });
  const { createCanvasConnectionStore, normalizeCanvasConfig, CANVAS_PARTITION } = require(outfile);
  assert.equal(CANVAS_PARTITION, "persist:matrixmedia-canvas");
  const filePath = path.join(temp, "profile", "canvas.json");
  const store = createCanvasConnectionStore({ filePath });
  assert.deepEqual(store.read(), { siteUrl: "", apiUrl: "", userId: "" });
  const siteUrl = "https://canvas.example.test";
  const apiUrl = "https://api.example.test:8443/gateway/api";
  assert.deepEqual(normalizeCanvasConfig({ siteUrl: " https://CANVAS.example.test:443/ " }), {
    siteUrl, apiUrl: `${siteUrl}/api`,
  });
  assert.deepEqual(normalizeCanvasConfig({ siteUrl: `${siteUrl}/web/`, apiUrl: " " }), {
    siteUrl: `${siteUrl}/web`, apiUrl: `${siteUrl}/api`,
  });
  for (const origin of ["http://localhost:8000", "http://127.0.0.1:3000", "http://[::1]"]) {
    assert.equal(normalizeCanvasConfig({ siteUrl: origin }).apiUrl, `${origin}/api`);
  }
  const saved = store.save({
    siteUrl, apiUrl: apiUrl + "/", userId: "user-1", displayName: "甲",
    cookies: "private", token: "private", url: "https://cdn.example.test/?signature=private",
  });
  assert.deepEqual(saved, { siteUrl, apiUrl, userId: "user-1" });
  assert.deepEqual(createCanvasConnectionStore({ filePath }).read(), saved);
  assert.deepEqual(JSON.parse(fs.readFileSync(filePath, "utf8")), saved);
  assert.deepEqual(fs.readdirSync(path.dirname(filePath)), ["canvas.json"]);
  for (const bad of [
    "http://example.test", "http://localhost.example.test", "http://127.1", "https://:443",
    "file:///etc/hosts", "https://foo:bar@example.test", "https://example.test:0/api",
    "https://example.test:65536/api", "https://example.test:/api", "https://foo..test",
    `${siteUrl}/api?q=private`, `${siteUrl}/#private`, `${siteUrl}/a/%2E%2E/api`,
    `${siteUrl}/a/../api`, `${siteUrl}/a/./api`, `${siteUrl}//api`, `${siteUrl}\\other`,
    [siteUrl], { url: siteUrl }, 42,
  ]) {
    assert.throws(() => store.save({ siteUrl, apiUrl: bad }), { code: "INVALID" });
    assert.throws(() => store.save({ siteUrl: bad, apiUrl }), { code: "INVALID" });
  }
  assert.throws(() => store.save({ siteUrl, userId: "a\r\nprivate" }), { code: "INVALID" });
  assert.deepEqual(store.read(), saved, "保存失败后应保留原连接");
  assert.equal(store.save({ siteUrl, apiUrl }).userId, "");
  fs.writeFileSync(filePath, "{broken", "utf8");
  assert.throws(() => store.read(), { code: "INVALID" });
  assert.equal(fs.readFileSync(filePath, "utf8"), "{broken");
  store.save(saved);
  assert.deepEqual(store.read(), saved);
  console.log("test-canvas-connection-store: 全部断言通过");
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
