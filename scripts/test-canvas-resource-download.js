"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { PassThrough, Readable } = require("node:stream");
const { buildSync } = require("esbuild");

const root = path.resolve(__dirname, "..");
const bundle = path.join(root, "test/.cache/canvasResourceDownload.cjs");
buildSync({
  entryPoints: [path.join(root, "src/main/services/canvasResourceDownload.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: bundle,
  external: ["electron", "axios"],
});
const { CANVAS_CACHE_LIMITS, cleanupCanvasPartials, downloadCanvasResource } = require(bundle);

const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-canvas-cache-"));
const apiUrl = "https://canvas.test/api";
const session = { isolated: true };
const video = Buffer.concat([Buffer.from("000000186674797069736f6d", "hex"), Buffer.alloc(320)]);
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+x7P8AAAAASUVORK5CYII=",
  "base64"
);
const asset = {
  id: "asset-1", kind: "video", title: "../用户文件?.exe", status: "ready",
  storageKey: "resource:id_1", resourceId: "id_1", size: video.length, mime: "video/mp4",
};
const image = { ...asset, kind: "image", size: png.length, mime: "image/png" };
const sitePath = "/api/public/resources/id_1/file?signature=local";
const signedUrl = "https://cdn.test/video?signature=short_lived";

// 模拟 Electron ClientRequest 的 manual 重定向。每次跳转必须产生独立请求。
function fixture(steps, grants = [{ url: sitePath }]) {
  const requests = [];
  let calls = 0;
  const client = {
    async access(resourceId, name, { signal }) {
      assert.equal(resourceId, asset.resourceId);
      assert.equal(name, "original");
      assert.ok(!signal?.aborted);
      return grants[calls++];
    },
  };
  const net = {
    request(options) {
      const step = steps[requests.length];
      requests.push(options);
      const request = new EventEmitter();
      request.abort = () => { request.aborted = true; };
      request.end = () => setImmediate(() => {
        if (request.aborted || step?.hang) return;
        if (!step) return request.emit("error", new Error(signedUrl));
        if (step.redirect) return request.emit("redirect", 307, "GET", step.redirect);
        const response = step.stream || Readable.from(step.chunks || [video]);
        response.statusCode = step.status || 200;
        response.headers = step.headers || { "content-type": "application/octet-stream" };
        request.emit("response", response);
      });
      return request;
    },
  };
  return {
    requests,
    calls: () => calls,
    download: (extra) => downloadCanvasResource({ apiUrl, net, session, client, cacheDir, asset, ...extra }),
  };
}

async function rejects(code, source, extra) {
  const previous = fs.readdirSync(cacheDir);
  await assert.rejects(source.download(extra), (error) => {
    assert.equal(error.code, code, error.message);
    assert.doesNotMatch(error.message, /signature|short_lived|canvas\.test/);
    return true;
  });
  assert.deepEqual(fs.readdirSync(cacheDir), previous, "失败后应清掉临时文件和专用目录");
}

async function test() {
  const progress = [];
  const service = fixture([
    { redirect: "/api/redirect" },
    { redirect: signedUrl },
    { redirect: "https://cdn.test:8443/next" },
    { chunks: [video.subarray(0, 3), video.subarray(3)] },
  ]);
  const saved = await service.download({ onProgress: (value) => progress.push(value) });
  assert.equal(saved.mime, asset.mime);
  assert.equal(saved.size, video.length);
  assert.deepEqual(fs.readFileSync(saved.filePath), video);
  assert.equal(path.dirname(path.dirname(saved.filePath)), cacheDir);
  assert.match(path.basename(saved.filePath), /^asset-[A-Za-z0-9]{6}\.mp4$/);
  const another = await fixture([{}]).download();
  assert.notEqual(path.basename(another.filePath), path.basename(saved.filePath));
  assert.deepEqual(progress.at(-1), { received: video.length, total: video.length });
  assert.equal(service.requests.length, 4);
  assert.equal(service.requests[0].url, `https://canvas.test${sitePath}`);
  for (const [index, options] of service.requests.entries()) {
    assert.equal(options.redirect, "manual");
    assert.equal(options.method, "GET");
    assert.equal(options.session, index < 2 ? session : undefined);
    assert.equal(options.useSessionCookies, index < 2);
    assert.equal(options.headers, undefined);
    if (index >= 2) assert.equal(options.credentials, "omit");
  }

  const pngResponse = { chunks: [png], headers: { "content-type": "image/png", "content-length": png.length } };
  const renewed = fixture([{ status: 403 }, pngResponse], [{ url: signedUrl }, { url: sitePath }]);
  const cover = await renewed.download({ asset: image });
  assert.equal(renewed.calls(), 2);
  assert.match(path.basename(cover.filePath), /^asset-[A-Za-z0-9]{6}\.png$/);
  assert.deepEqual(fs.readFileSync(cover.filePath), png);
  assert.doesNotMatch(JSON.stringify(cover), /signature|short_lived/);
  const expired = { url: signedUrl, expiresAt: "2000-01-01T00:00:00Z" };
  const denied = fixture([], [expired, expired]);
  await rejects("SIGNATURE_EXPIRED", denied);
  assert.equal(denied.calls(), 2);
  assert.equal(denied.requests.length, 0);

  for (const status of ["pending", "failed", "deleted", "unsynced"]) {
    const source = fixture([]);
    await rejects(status === "unsynced" ? "UNSYNCED" : "NOT_READY", source, { asset: { ...asset, status } });
    assert.equal(source.calls(), 0);
  }
  for (const storageKey of ["blob:local", "resource:../path", "resource:other", ""]) {
    const source = fixture([]);
    await rejects("UNSYNCED", source, { asset: { ...asset, storageKey } });
    assert.equal(source.calls(), 0);
  }
  for (const url of ["file:///tmp/file", "http://cdn.test/", "https://user@cdn.test/file", "http://127.0.0.1/file"]) {
    await rejects("INVALID", fixture([], [{ url }]));
    const source = fixture([{ redirect: url }]);
    await rejects("INVALID", source);
    assert.equal(source.requests.length, 1);
  }
  await rejects("INVALID", fixture(Array(6).fill({ redirect: sitePath })));
  await rejects("AUTH_EXPIRED", fixture([{ status: 401 }]));
  await rejects("FORBIDDEN", fixture([{ status: 403 }], [{ url: "/api/resources/id_1/file" }]));
  await rejects("STORAGE_UNAVAILABLE", fixture([{ status: 503 }]));
  await rejects("NETWORK", fixture([]));
  await rejects("NETWORK", fixture([{ hang: true }]), { timeoutMs: 20 });
  await rejects("INVALID", fixture([{ headers: { "content-type": "text/html" } }]));
  await rejects("INVALID", fixture([{ chunks: [Buffer.alloc(video.length)], headers: { "content-type": asset.mime } }]));
  await rejects("INVALID", fixture([{ chunks: [video.subarray(0, 90)] }]));
  await rejects("INVALID", fixture([{ chunks: [video, video] }]));
  await rejects("INVALID", fixture([{ headers: { "content-length": CANVAS_CACHE_LIMITS.video + 1 } }]));
  await rejects("INVALID", fixture([]), { asset: { ...image, size: CANVAS_CACHE_LIMITS.image + 1 } });
  const block = Buffer.alloc(1024 * 1024);
  await rejects("INVALID", fixture([{ chunks: [png, ...Array(32).fill(block)] }]), { asset: { ...image, size: 0 } });

  const controller = new AbortController();
  const stream = new PassThrough();
  stream.write(video.subarray(0, 20));
  await rejects("CANCELLED", fixture([{ stream }]), {
    signal: controller.signal,
    onProgress: () => controller.abort(),
  });
  assert.equal(stream.destroyed, true);
  await rejects("CANCELLED", fixture([]), { signal: controller.signal });

  // 模拟异常退出，再次启动时仅清理受管的半成品。
  const stale = fs.mkdtempSync(path.join(cacheDir, "asset-"));
  fs.writeFileSync(path.join(stale, "original.partial"), block);
  const foreign = path.join(cacheDir, "manual.partial");
  fs.writeFileSync(foreign, "keep");
  await cleanupCanvasPartials(cacheDir);
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.readFileSync(foreign, "utf8"), "keep");
  assert.deepEqual(fs.readFileSync(saved.filePath), video);
  assert.deepEqual(fs.readFileSync(cover.filePath), png);
  console.log("test-canvas-resource-download: 全部通过");
}

test().finally(() => fs.rmSync(cacheDir, { recursive: true, force: true })).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
