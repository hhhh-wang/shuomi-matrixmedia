"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const path = require("node:path");
const { buildSync } = require("esbuild");

const outfile = path.join(__dirname, "../test/.cache/canvasClient.cjs");
buildSync({
  entryPoints: [path.join(__dirname, "../src/main/services/canvasClient.js")],
  bundle: true, format: "cjs", platform: "node", outfile,
});
const { createCanvasClient, resourceIdFromStorageKey } = require(outfile);

// 只模拟 Electron 的传输事件，响应使用硕米TV的合同样本。
const requests = [];
const net = {
  request(options) {
    const request = new EventEmitter();
    request.options = options;
    request.headers = {};
    request.setHeader = (name, value) => { request.headers[name] = value; };
    request.write = (body) => { request.body = JSON.parse(body); };
    request.abort = () => { request.aborted = true; };
    request.end = () => { requests.push(request); };
    return request;
  },
};

function respond(data, statusCode = 200, code = 0, extra = {}) {
  const response = new EventEmitter();
  response.statusCode = statusCode;
  const request = requests.at(-1);
  request.emit("response", response);
  const body = Buffer.from(JSON.stringify({ code, data, msg: "ok", ...extra }));
  const split = body.indexOf(0xe7) + 1;
  response.emit("data", body.subarray(0, split));
  response.emit("data", body.subarray(split));
  response.emit("end");
  return request;
}

async function run() {
  const config = {
    siteUrl: "https://canvas.example.test", apiUrl: "https://api.example.test/gateway/api", userId: "user-1",
  };
  const session = { name: "isolated" };
  const client = createCanvasClient({ net, session, config });
  const initial = createCanvasClient({ net, session, config: { ...config, userId: "" } });
  await assert.rejects(initial.list({ kind: "video" }), { code: "AUTH_EXPIRED" });
  assert.equal(requests.length, 0);
  const probe = client.sessionUser();
  const probeRequest = respond({ user: { id: "user-2", displayName: "用户乙", email: "private" }, token: "private" });
  assert.deepEqual(await probe, { id: "user-2", displayName: "用户乙" });
  assert.equal(probeRequest.options.url, `${config.apiUrl}/auth/session`);
  assert.equal(probeRequest.headers["X-Canvas-Expected-User"], undefined, "重查身份需要能发现切号");
  const expired = client.sessionUser();
  respond({ user: null });
  assert.equal(await expired, null);
  const malformed = client.sessionUser();
  respond({ user: { id: "\n" } });
  await assert.rejects(malformed, { code: "INVALID" });

  const video = {
    kind: "video", id: "v1", title: "海边", status: "confirmed", tags: ["记录", "户外"],
    data: {
      storageKey: "resource:r-1", width: 1920, height: 1080, durationMs: 3500,
      bytes: 512, mimeType: "video/mp4", url: "https://cdn.example.test/?signature=private",
    },
    metadata: { description: "春日", other: "private" }, coverUrl: "blob:private",
  };
  const search = client.list({ kind: "video", page: 2, pageSize: 3, q: "海边&kind=image", cookie: "private" });
  const listed = respond({ assets: [video], page: 2, pageSize: 3, hasMore: true, total: 10 });
  const query = new URL(listed.options.url).searchParams;
  assert.deepEqual(Object.fromEntries(query), { page: "2", pageSize: "3", kind: "video", q: "海边&kind=image" });
  assert.equal(listed.headers["X-Canvas-Expected-User"], config.userId);
  const page = await search;
  assert.equal(page.total, 10);
  assert.equal(page.hasMore, true);
  assert.deepEqual(page.assets[0], {
    id: "v1", kind: "video", title: "海边", status: "ready", statusText: "已同步",
    resourceId: "r-1", storageKey: "resource:r-1", mime: "video/mp4", size: 512,
    width: 1920, height: 1080, duration: 3.5,
  });
  const detail = client.detail("v1");
  assert.equal(respond({ asset: video }).options.url, `${config.apiUrl}/assets/v1`);
  const loaded = await detail;
  assert.deepEqual(loaded.tags, video.tags);
  assert.equal(loaded.description, "春日");
  assert.doesNotMatch(JSON.stringify(loaded), /private/);

  const images = client.list({ kind: "image" });
  const states = ["ready", "pending", "failed", "deleted", "unsynced"];
  const thumbnail = "data:image/png;base64,iVBORw0KGgo=";
  respond({ assets: states.map((status) => ({
    id: status, kind: "image", data: status === "unsynced"
      ? { storageKey: "blob:private", dataUrl: "blob:private" }
      : { storageKey: "resource:r-1", resourceStatus: status, dataUrl: status === "ready" ? thumbnail : "https://cdn.example.test/private" },
  })) });
  const result = await images;
  assert.deepEqual(result.assets.map((asset) => asset.status), states);
  assert.equal(result.assets[0].thumbnailDataUrl, thumbnail, "小尺寸图片 data URL 可用于素材缩略图");
  assert.equal(result.assets[1].thumbnailDataUrl, undefined, "外部 URL 不会暴露为预览地址");
  assert.doesNotMatch(JSON.stringify(result), /private/);
  const text = { kind: "text", id: "t1", data: { content: "# 标题\n\n正文" }, metadata: { textFormat: "markdown" } };
  const texts = client.list({ kind: "text" });
  respond({ assets: [text] });
  assert.equal((await texts).assets[0].content, undefined);
  for (const textFormat of ["plain", "markdown"]) {
    const task = client.detail("t1");
    respond({ asset: { ...text, metadata: { textFormat } } });
    const article = await task;
    assert.equal(article.content, text.data.content);
    assert.equal(article.textFormat, textFormat);
  }
  for (const data of [{ richText: {} }, { textFormat: "html" }, { content: "![图](<C:/sample a.png>)" }]) {
    const task = client.detail("t1");
    respond({ asset: { ...text, data: { ...text.data, ...data } } });
    await assert.rejects(task, { code: "INVALID" });
  }
  const beforeInvalid = requests.length;
  for (const id of ["../file", "a/b", "https://example.test", "abc?kind=text", ".", "", "x".repeat(180)]) {
    assert.equal(resourceIdFromStorageKey(`resource:${id}`), "");
    await assert.rejects(client.detail(id), { code: "INVALID" });
    await assert.rejects(client.access(id, "original"), { code: "UNSYNCED" });
  }
  for (const bad of [{ page: 0 }, { pageSize: 121 }, { kind: "audio" }, { q: [] }]) {
    await assert.rejects(client.list({ kind: "video", ...bad }), { code: "INVALID" });
  }
  assert.equal(requests.length, beforeInvalid);
  const resourceId = "r-1";
  const authorization = client.access(resourceId, "original");
  const access = { resourceId, url: "/api/public/resources/r-1/file?signature=private", actualVariant: "original" };
  const signed = respond({ items: [{ resourceId, access }] });
  assert.equal(signed.options.method, "POST");
  assert.equal(signed.options.url, `${config.apiUrl}/resources/access`);
  assert.deepEqual(signed.body, [{ resourceId, purpose: "download", variant: "original", downloadName: "original" }]);
  assert.equal((await authorization).url, `https://api.example.test${access.url}`);
  const mismatch = client.access(resourceId, "original");
  respond({ items: [{ resourceId: "other", access }] });
  await assert.rejects(mismatch, { code: "INVALID" });
  const thumbnailAccess = { resourceId, url: "https://cdn.example.test/r-1.thumb.jpg?signature=private", actualVariant: "thumbnail" };
  const thumbnailRequest = client.thumbnail(resourceId);
  const thumbnailResponse = respond({ items: [{ resourceId, access: thumbnailAccess }] });
  assert.deepEqual(thumbnailResponse.body, [{ resourceId, purpose: "display", variant: "thumbnail" }]);
  assert.equal((await thumbnailRequest).actualVariant, "thumbnail");
  const originalFallback = client.thumbnail(resourceId);
  respond({ items: [{ resourceId, access: { ...access, actualVariant: "original", fallbackReason: "thumbnail_not_needed" } }] });
  assert.equal((await originalFallback).actualVariant, "original");
  for (const [reason, code, expected] of [
    ["resource_not_ready", 409, "NOT_READY"], ["forbidden", 403, "FORBIDDEN"],
    ["resource_origin_private", 503, "STORAGE_UNAVAILABLE"],
    ["resource_cdn_unconfigured", 503, "STORAGE_UNAVAILABLE"],
    ["resource_signing_failed", 503, "STORAGE_UNAVAILABLE"],
    ["resource_access_failed", 500, "STORAGE_UNAVAILABLE"],
    ["signature_expired", 403, "SIGNATURE_EXPIRED"], ["unauthorized", 401, "AUTH_EXPIRED"],
    ["unknown_private_reason", 500, "NETWORK"],
  ]) {
    const task = client.access(resourceId, "original");
    respond({ items: [{ resourceId, error: { code, reason, msg: "private" } }] });
    await assert.rejects(task, (error) => error.code === expected && !error.message.includes("private"));
  }
  const switched = client.list({ kind: "text" });
  respond(null, 403, 403, { reason: "forbidden", msg: "账号已切换，请重新加载后重试" });
  await assert.rejects(switched, { code: "AUTH_EXPIRED" });
  const redirected = client.sessionUser();
  requests.at(-1).emit("redirect", 307, "GET", "https://other.example.test/private");
  await assert.rejects(redirected, { code: "INVALID" });
  assert.equal(requests.at(-1).aborted, true);
  const failed = client.sessionUser();
  requests.at(-1).emit("error", new Error("private"));
  await assert.rejects(failed, (error) => error.code === "NETWORK" && !error.message.includes("private"));
  const controller = new AbortController();
  const pending = client.list({ kind: "text" }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { code: "CANCELLED" });
  assert.equal(requests.at(-1).aborted, true);
  respond({ assets: [text] });
  const logout = client.logout();
  const last = respond({ ok: true });
  await logout;
  assert.equal(last.options.method, "POST");
  assert.equal(last.options.url, `${config.apiUrl}/auth/logout`);
  for (const { options, headers } of requests) {
    assert.equal(options.session, session);
    assert.equal(options.useSessionCookies, true);
    assert.equal(options.redirect, "manual");
    assert.ok(options.url.startsWith(`${config.apiUrl}/`));
    assert.equal(headers.Cookie, undefined);
    if (!options.url.endsWith("/auth/session")) assert.equal(headers["X-Canvas-Expected-User"], config.userId);
  }
  console.log("test-canvas-auth-session: 全部断言通过");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
