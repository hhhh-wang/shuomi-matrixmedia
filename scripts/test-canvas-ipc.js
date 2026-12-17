"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { buildSync } = require("esbuild");

const root = path.resolve(__dirname, "..");
const bundle = path.join(root, "test/.cache/canvasIpc.cjs");
buildSync({
  stdin: {
    contents: [
      'export * from "./canvasIpc.js";',
      'export { canvasError } from "./canvasErrors.js";',
      'export { createCanvasClient } from "./canvasClient.js";',
    ].join("\n"),
    resolveDir: path.join(root, "src/main/services"),
  },
  platform: "node",
  format: "cjs",
  bundle: true,
  outfile: bundle,
  external: ["electron", "axios"],
});
const { registerCanvasIpc, shutdownCanvasIntegration, canvasError, createCanvasClient } = require(bundle);

const userData = fs.mkdtempSync(path.join(os.tmpdir(), "mm-canvas-ipc-"));
const cacheDir = path.join(userData, "canvas-imports");
const appUrl = pathToFileURL(path.join(root, "dist/electron/index.html")).href;
const devUrl = "http://localhost:9080";
const siteUrl = "https://canvas.test";
const apiUrl = "https://api.canvas.test/api";
const first = { id: "id-A", displayName: "素材甲", internal: "private" };
const second = { id: "id-B", displayName: "素材乙" };
const query = { kind: "video", page: 1, pageSize: 40, q: "云" };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const config = () => JSON.parse(fs.readFileSync(path.join(userData, "canvas-connection.json"), "utf8"));

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function setup() {
  const handlers = new Map();
  const windows = [];
  const notifications = [];
  const actions = [];
  const cookies = new EventEmitter();
  cookies.flushStore = async () => actions.push("flush");
  const isolated = { cookies, clearStorageData: async () => actions.push("clear") };
  const frame = { url: appUrl };
  const sender = {
    mainFrame: frame,
    getURL: () => frame.url,
    isDestroyed: () => false,
    send: (channel, data) => notifications.push([channel, data]),
  };
  const event = { sender, senderFrame: frame };
  const state = {
    user: null,
    probe: async () => state.user,
    logout: async () => actions.push("logout"),
    list: async ({ q }) => ({ assets: [{ title: q }] }),
    thumbnail: async () => "",
    detail: async (id) => ({ id, kind: "video", title: "样片" }),
  };
  class LoginWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = (handler) => { this.popup = handler; };
      windows.push(this);
    }
    async loadURL(url) {
      this.url = url;
      if (state.loadError) throw state.loadError;
    }
    isMinimized() { return Boolean(this.minimized); }
    restore() { this.minimized = false; }
    show() { this.visible = true; }
    focus() { this.focused = true; }
    isDestroyed() { return Boolean(this.destroyed); }
    destroy() {
      this.destroyed = true;
      this.emit("closed");
    }
  }

  registerCanvasIpc({
    handle(channel, handler) {
      assert.ok(!handlers.has(channel));
      handlers.set(channel, handler);
    },
  }, {
    app: { getAppPath: () => root, getPath: (key) => key === "userData" && userData },
    devOrigins: [devUrl],
    mainWindow: { webContents: sender },
    BrowserWindow: LoginWindow,
    shell: { openPath: async (dir) => { actions.push(dir); return ""; } },
    net: { request: () => { throw new Error("单测禁止外部请求"); } },
    session: {
      fromPartition(name, options) {
        assert.equal(name, "persist:matrixmedia-canvas");
        assert.equal(options.cache, false);
        return isolated;
      },
    },
    clientFactory(options) {
      assert.equal(options.session, isolated);
      assert.equal(options.config.siteUrl, siteUrl);
      assert.equal(options.config.apiUrl, apiUrl);
      if (state.realClient) return createCanvasClient(options);
      return { sessionUser: state.probe, list: state.list, detail: state.detail, logout: state.logout };
    },
    download: (options) => state.download(options),
    thumbnail: (options) => state.thumbnail(options),
  });
  const invoke = (name, ...args) => handlers.get("canvas:" + name)(event, ...args);
  const ok = async (name, ...args) => {
    const result = await invoke(name, ...args);
    assert.equal(result.ok, true, name + " · " + result.message);
    return result.data;
  };
  const changed = (name = "open_ai_canvas_session") => cookies.emit("changed", {}, { name });
  return { invoke, ok, changed, handlers, windows, notifications, actions, isolated, frame, event, state };
}

async function fails(promise, code) {
  const response = await promise;
  assert.equal(response.ok, false);
  assert.equal(response.code, code, response.message);
  assert.doesNotMatch(JSON.stringify(response), /signature=|private|素材甲|id-A/);
}

async function testBoundaries(ctx) {
  const { handlers, event, frame, ok, invoke, actions } = ctx;
  const channels = ["settings", "save", "check", "login", "logout", "openCache", "list", "detail", "download", "cancel"];
  assert.deepEqual([...handlers.keys()].sort(), channels.map((name) => "canvas:" + name).sort());
  for (const handle of handlers.values()) {
    // 同源子框架、登录窗、平台窗口、导航至站外的主框架均无权访问。
    await fails(handle({ ...event, senderFrame: { ...frame } }), "FORBIDDEN");
    await fails(handle({ ...event, sender: { mainFrame: frame } }), "FORBIDDEN");
    frame.url = siteUrl + "/login";
    await fails(handle(event), "FORBIDDEN");
    frame.url = appUrl;
    await fails(handle(event, query, "extra"), "INVALID");
  }
  assert.equal((await ok("check")).configured, false);
  await fails(invoke("login"), "INVALID");
  await fails(invoke("save", { siteUrl, apiUrl, cookie: "private" }), "INVALID");
  await fails(invoke("save", { siteUrl, apiUrl: "file:///tmp" }), "INVALID");
  await fails(invoke("list", { ...query, url: siteUrl }), "INVALID");
  await fails(invoke("list", { ...query, requesterKey: "../other" }), "INVALID");
  await fails(invoke("cancel", { requesterKey: "../other" }), "INVALID");
  await fails(invoke("download", { id: "a", filePath: "user.txt" }), "INVALID");
  await fails(invoke("detail", "../other"), "INVALID");
  await fails(invoke("openCache", "custom"), "INVALID");
  await fails(invoke("list", query), "AUTH_EXPIRED");
  frame.url = devUrl + "/#/project-detail";
  assert.deepEqual(await ok("save", { siteUrl }), { siteUrl, apiUrl: siteUrl + "/api" });
  await ok("save", { siteUrl, apiUrl });
  await ok("openCache");
  assert.equal(actions.at(-1), cacheDir);
  const settings = await ok("settings");
  assert.equal(settings.apiUrl, apiUrl);
  assert.equal(settings.cacheDir, cacheDir);
  assert.equal(settings.limits.image, 32 * 1024 ** 2);
  frame.url = appUrl;
}

function navigate(win, url, type = "will-navigate") {
  let allowed = true;
  const event = { preventDefault() { allowed = false; } };
  win.webContents.emit(type, event, url, false, true);
  return allowed;
}

async function testLogin(ctx) {
  const { invoke, ok, state, windows, isolated, changed } = ctx;
  const firstOpen = ok("login");
  const win = windows[0];
  assert.equal(win.url, siteUrl + "/login");
  const prefs = win.options.webPreferences;
  assert.equal(prefs.session, isolated);
  assert.equal(prefs.nodeIntegration, false);
  assert.ok(prefs.contextIsolation && prefs.sandbox && prefs.webSecurity);
  assert.equal(win.popup({ url: siteUrl }).action, "deny");
  win.minimized = true;
  const again = ok("login");
  assert.equal(windows.length, 1);
  assert.ok(win.visible && win.focused && !win.minimized);
  assert.ok(navigate(win, siteUrl + "/home"));
  assert.ok(navigate(win, apiUrl + "/auth/session"));
  assert.ok(!navigate(win, "https://unrelated.test/"));
  assert.ok(!navigate(win, "file:///tmp/local.html"));
  assert.ok(!navigate(win, "https://user@canvas.test/"));
  const start = (type) => navigate(win, apiUrl + "/auth/" + type + "/start?next=%2F", "did-start-navigation");
  const redirect = (url) => navigate(win, url, "will-redirect");
  const auth = (host, callback) => "https://" + host + "/authorize?state=x&redirect_uri=" + encodeURIComponent(callback);
  const oidc = auth("idp.test", apiUrl + "/auth/oidc/callback");
  assert.ok(!redirect(oidc));
  start("oidc");
  assert.ok(!redirect(auth("other.test", "https://other.test/return")));
  start("oidc");
  assert.ok(redirect(oidc));
  assert.ok(navigate(win, "https://idp.test/sign-in"));
  start("linuxdo");
  assert.ok(redirect(auth("connect.linux.do", siteUrl + "/oauth/linuxdo/callback")));
  assert.ok(navigate(win, "https://linux.do/session"));
  start("wechat");
  assert.ok(redirect(auth("open.weixin.qq.com", apiUrl + "/auth/wechat/callback")));
  win.destroy();
  assert.equal((await firstOpen).cancelled, true);
  assert.equal((await again).cancelled, true);
  assert.equal(config().userId, "");

  state.loadError = new Error("signature=private");
  await fails(invoke("login"), "NETWORK");
  state.loadError = null;
  const signedIn = ok("login");
  const next = windows.at(-1);
  assert.ok(!navigate(next, "https://idp.test/sign-in"));
  next.webContents.emit("did-finish-load");
  await tick();
  assert.ok(!next.isDestroyed());
  state.user = first;
  changed();
  assert.deepEqual(await signedIn, { configured: true, connected: true, displayName: first.displayName, expired: false });
  assert.ok(next.isDestroyed());
  assert.deepEqual(config(), { siteUrl, apiUrl, userId: first.id });
  assert.ok(!("userId" in await ok("settings")));
}

// 故意让被取消的请求最后才返回，检验交给渲染层的数据。
async function testSwitch(ctx) {
  const { invoke, ok, state, changed, notifications, isolated } = ctx;
  state.realClient = true;
  for (const input of [{ kind: "url" }, { kind: "video", page: -1 }, { kind: "image", pageSize: 121 }]) {
    await fails(invoke("list", input), "INVALID");
  }
  state.realClient = false;
  const firstList = deferred();
  const oldDetail = deferred();
  const firstProbe = deferred();
  const inFlight = [];
  let probes = 0;
  state.probe = ({ signal }) => {
    inFlight.push(signal);
    probes += 1;
    return firstProbe.promise;
  };
  const check = invoke("check");
  const duplicateCheck = invoke("check");
  assert.equal(probes, 1);
  state.list = (args, { signal }) => {
    if (args.q === "旧") {
      inFlight.push(signal);
      return firstList.promise;
    }
    return Promise.resolve({ assets: [{ title: args.q }] });
  };
  const earlier = invoke("list", { ...query, q: "旧" });
  assert.deepEqual((await ok("list", query)).assets, [{ title: query.q }]);
  assert.ok(inFlight.at(-1).aborted);
  firstList.resolve({ assets: [{ title: "旧" }] });
  await fails(earlier, "CANCELLED");

  const waitingList = deferred();
  state.list = (_, { signal }) => { inFlight.push(signal); return waitingList.promise; };
  const list = invoke("list", query);
  const originalDetail = state.detail;
  state.detail = (id, { signal }) => {
    if (id !== "old") return originalDetail(id);
    inFlight.push(signal);
    return oldDetail.promise;
  };
  const detail = invoke("detail", "old");
  const waitingFile = deferred();
  const started = deferred();
  state.download = (options) => {
    inFlight.push(options.signal);
    started.resolve(options);
    return waitingFile.promise;
  };
  const downloading = invoke("download", "sample");
  const options = await started.promise;
  assert.equal(options.cacheDir, cacheDir);
  assert.equal(options.session, isolated);
  assert.equal(options.apiUrl, apiUrl);
  assert.equal(options.ownerId, first.id);
  await fails(invoke("download", "duplicate"), "BUSY");
  options.onProgress({ received: 1, total: 2 });
  assert.deepEqual(notifications.at(-1), ["canvas:progress", { id: "sample", received: 1, total: 2 }]);

  changed("unrelated");
  assert.ok(!options.signal.aborted);
  changed();
  assert.ok(inFlight.every((signal) => signal.aborted));
  assert.equal(notifications.at(-1)[0], "canvas:changed");
  options.onProgress({ received: 2, total: 2 });
  assert.equal(notifications.at(-1)[0], "canvas:changed");
  await fails(invoke("list", query), "AUTH_EXPIRED");
  state.user = second;
  state.probe = async () => state.user;
  assert.equal((await ok("check")).displayName, second.displayName);
  firstProbe.resolve(first);
  waitingList.resolve({ assets: [{ title: "旧列表" }] });
  oldDetail.resolve({ title: "旧正文" });
  waitingFile.resolve({ filePath: "旧文件" });
  await Promise.all([check, duplicateCheck, list, detail, downloading].map((request) => fails(request, "CANCELLED")));
  assert.equal(config().userId, second.id);
  state.detail = originalDetail;
}

async function testConcurrentImageAndVideoLists(ctx) {
  const { invoke, state } = ctx;
  const imageList = deferred();
  const videoList = deferred();
  const signals = [];
  state.list = (query, { signal }) => {
    signals.push(signal);
    return query.kind === "image" ? imageList.promise : videoList.promise;
  };

  const images = invoke("list", { ...query, kind: "image" });
  const videos = invoke("list", { ...query, kind: "video" });
  assert.equal(signals.length, 2);
  assert.ok(signals.every((signal) => !signal.aborted));

  imageList.resolve({ assets: [{ id: "image-1" }] });
  videoList.resolve({ assets: [{ id: "video-1" }] });
  const [imageResult, videoResult] = await Promise.all([images, videos]);
  assert.deepEqual(imageResult.data.assets, [{ id: "image-1" }]);
  assert.deepEqual(videoResult.data.assets, [{ id: "video-1" }]);
  state.list = async ({ q }) => ({ assets: [{ title: q }] });
}

async function testRequestScopes(ctx) {
  const { invoke, ok, state } = ctx;
  const galleryList = deferred();
  const pickerList = deferred();
  const signals = [];
  state.list = (args, { signal }) => {
    signals.push({ query: args.q, signal });
    const response = args.q === "gallery" ? galleryList.promise : pickerList.promise;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(canvasError("CANCELLED")), { once: true });
      response.then(resolve, reject);
    });
  };

  const galleryRequest = invoke("list", { ...query, q: "gallery", requesterKey: "gallery-data" });
  const pickerRequest = invoke("list", { ...query, q: "picker", requesterKey: "asset-picker" });
  assert.equal(signals.length, 2);
  assert.ok(signals.every(({ signal }) => !signal.aborted), "不同调用方的同类型列表应并行读取");

  await ok("cancel", { requesterKey: "gallery-data" });
  assert.ok(signals[0].signal.aborted);
  assert.ok(!signals[1].signal.aborted, "图库取消不应中断导入选择器请求");
  pickerList.resolve({ assets: [{ title: "picker" }] });
  assert.deepEqual((await pickerRequest).data.assets, [{ title: "picker" }]);
  await fails(galleryRequest, "CANCELLED");
  state.list = async ({ q }) => ({ assets: [{ title: q }] });
}

async function testListThumbnails(ctx) {
  const { invoke, state, ok } = ctx;
  const readyImage = { id: "image-1", kind: "image", resourceId: "image-resource", status: "ready" };
  const readyVideo = { id: "video-1", kind: "video", resourceId: "video-resource", status: "ready" };
  const pendingImage = { id: "image-2", kind: "image", resourceId: "pending-resource", status: "pending" };
  state.list = async () => ({ assets: [readyImage, readyVideo, pendingImage], page: 1, total: 3 });
  state.thumbnail = async ({ asset }) => {
    if (asset.id === "video-1") throw canvasError("NETWORK");
    return "data:image/jpeg;base64,/9j/2Q==";
  };

  const result = await ok("list", { kind: "image", page: 1, pageSize: 3, q: "" });
  assert.equal(result.assets[0].thumbnailDataUrl, "data:image/jpeg;base64,/9j/2Q==");
  assert.equal(result.assets[1].thumbnailError, true);
  assert.equal(result.assets[2].thumbnailDataUrl, undefined, "未就绪素材不应请求缩略图");
  assert.equal(result.assets[2].thumbnailError, undefined);
  state.list = async ({ q }) => ({ assets: [{ title: q }] });
  state.thumbnail = async () => "";
}

async function testLogoutAndShutdown(ctx) {
  const { actions, changed, invoke, ok, state, windows } = ctx;
  state.list = async () => { throw canvasError("AUTH_EXPIRED"); };
  await fails(invoke("list", query), "AUTH_EXPIRED");
  state.user = null;
  assert.deepEqual(await ok("check"), { configured: true, connected: false, displayName: "", expired: true });
  assert.equal(config().userId, "");
  state.user = second;
  assert.equal((await ok("check")).expired, false);
  const pendingLogout = deferred();
  state.logout = async () => {
    actions.push("logout");
    await pendingLogout.promise;
  };
  const logout = ok("logout");
  await fails(invoke("check"), "BUSY");
  assert.equal(actions.at(-1), "logout");
  pendingLogout.resolve();
  assert.equal((await logout).connected, false);
  assert.deepEqual(actions.slice(-2), ["logout", "clear"]);
  assert.equal(config().userId, "");

  state.logout = async () => { throw Error("offline"); };
  assert.match((await ok("logout")).warning, /服务端退出未确认/);
  assert.equal(actions.at(-1), "clear");
  await ok("check");
  const login = ok("login");
  const started = deferred();
  state.download = ({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(canvasError("CANCELLED")), { once: true });
    started.resolve();
  });
  const download = invoke("download", "queued");
  await started.promise;
  const actionCount = actions.length;
  await shutdownCanvasIntegration();
  assert.ok(windows.at(-1).isDestroyed());
  assert.equal((await login).cancelled, true);
  await fails(download, "CANCELLED");
  assert.deepEqual(actions.slice(actionCount), ["flush"]);
  assert.equal(config().userId, second.id);
  changed();
  await fails(invoke("check"), "CANCELLED");
}

async function run() {
  const ctx = setup();
  await testBoundaries(ctx);
  await testLogin(ctx);
  await testConcurrentImageAndVideoLists(ctx);
  await testRequestScopes(ctx);
  await testListThumbnails(ctx);
  await testSwitch(ctx);
  await testLogoutAndShutdown(ctx);
  console.log("test-canvas-ipc: 登录、切号、取消、退出与 IPC 边界通过");
}

// 防止等待未完成的模拟请求时 Node 提前以 0 退出。
const timeout = setTimeout(() => {
  console.error("硕米TV IPC 验收超时");
  process.exitCode = 1;
}, 10000);
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  clearTimeout(timeout);
  fs.rmSync(userData, { recursive: true, force: true });
});
