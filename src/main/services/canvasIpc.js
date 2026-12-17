import path from "path";
import { isInternalAppUrl } from "../../shared/navigationGuard.js";
import { canvasError, isCanvasError } from "./canvasErrors.js";
import { createCanvasClient, isCanvasId } from "./canvasClient.js";
import {
  CANVAS_PARTITION,
  createCanvasConnectionStore,
  normalizeCanvasConfig,
} from "./canvasConnectionStore.js";
import { createCanvasLoginWindowManager } from "./canvasLoginWindowManager.js";
import {
  CANVAS_CACHE_LIMITS,
  cleanupCanvasPartials,
  downloadCanvasResource,
  downloadCanvasThumbnail,
} from "./canvasResourceDownload.js";

let shutdown;

export async function shutdownCanvasIntegration() {
  if (shutdown) await shutdown();
}

function requireFields(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((key) => !allowed.includes(key))) {
    throw canvasError("INVALID", "硕米TV请求参数无效。");
  }
}

function requesterKeyOf(value) {
  const requesterKey = value === undefined ? "default" : value;
  if (typeof requesterKey !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(requesterKey)) {
    throw canvasError("INVALID", "硕米TV请求标识无效。");
  }
  return requesterKey;
}

async function listAssetsWithThumbnails(api, query, { signal, apiUrl, cacheDir, session, net, thumbnail }) {
  const result = await api.list(query, { signal });
  const assets = result.assets.slice();
  const eligible = assets.filter((asset) =>
    ["image", "video"].includes(asset.kind) && asset.status === "ready" && asset.resourceId && !asset.thumbnailDataUrl
  );

  for (let index = 0; index < eligible.length; index += 4) {
    const batch = eligible.slice(index, index + 4);
    await Promise.all(batch.map(async (asset) => {
      try {
        const thumbnailDataUrl = await thumbnail({
          client: api, asset, apiUrl, cacheDir, session, net, signal,
        });
        if (thumbnailDataUrl) asset.thumbnailDataUrl = thumbnailDataUrl;
      } catch (error) {
        if (signal.aborted || error.code === "CANCELLED" || error.code === "AUTH_EXPIRED") throw error;
        asset.thumbnailError = true;
      }
    }));
  }

  return { ...result, assets };
}

export function registerCanvasIpc(ipcMain, {
  mainWindow, app, BrowserWindow, session, net, shell, devOrigins,
  clientFactory = createCanvasClient, download = downloadCanvasResource, thumbnail = downloadCanvasThumbnail,
}) {
  const userData = app.getPath("userData");
  const store = createCanvasConnectionStore({ filePath: path.join(userData, "canvas-connection.json") });
  const cacheDir = path.join(userData, "canvas-imports");
  const canvasSession = session.fromPartition(CANVAS_PARTITION, { cache: false });
  const sender = mainWindow.webContents;
  const policy = { appRoot: app.getAppPath(), devOrigins };
  const operations = new Map();
  const ready = cleanupCanvasPartials(cacheDir).then(() => true, () => false);
  let checking;
  let changing;
  let stopped = false;
  let expired = false;
  let verifiedUser = "";
  const login = createCanvasLoginWindowManager({ BrowserWindow, session: canvasSession, checkSession });

  const client = (config) => clientFactory({ net, session: canvasSession, config });

  function notify(channel, value) {
    if (!stopped && !sender.isDestroyed() && isInternalAppUrl(sender.getURL(), policy)) {
      sender.send(`canvas:${channel}`, value);
    }
  }

  function cancelAssets() {
    for (const task of operations.values()) task.controller.abort();
  }

  function invalidate() {
    cancelAssets();
    checking?.controller.abort();
    checking = null;
    verifiedUser = "";
    notify("changed");
  }

  function sessionChanged(_event, cookie) {
    if (changing || stopped || cookie.name !== "open_ai_canvas_session") return;
    invalidate();
    login.checkLogin();
  }
  canvasSession.cookies.on("changed", sessionChanged);

  function disconnected(configured) {
    return { configured, connected: false, displayName: "", expired };
  }

  // 同时打开的设置和选择器复用一次检查。切号后即使原请求晚到，也不能再写回身份。
  function checkSession() {
    if (checking) return checking.result;
    const config = store.read();
    if (!config.siteUrl) return disconnected(false);
    const controller = new AbortController();
    const { signal } = controller;
    const result = client(config).sessionUser({ signal }).then((user) => {
      if (signal.aborted) throw canvasError("CANCELLED");
      const userId = user?.id || "";
      expired = !user && Boolean(expired || config.userId);
      if (config.userId !== userId) {
        cancelAssets();
        store.save({ ...config, userId });
        if (verifiedUser) notify("changed");
      }
      verifiedUser = userId;
      if (!user) return disconnected(true);
      return { configured: true, connected: true, displayName: user.displayName, expired: false };
    }).finally(() => {
      if (checking?.controller === controller) checking = null;
    });
    checking = { controller, result };
    return result;
  }

  async function resetConnection(config, logout) {
    login.close();
    invalidate();
    let warning = "";
    if (logout && config.siteUrl) {
      try {
        await client(config).logout();
      } catch (_) {
        warning = "本机已断开，服务端退出未确认。请在硕米TV检查登录设备。";
      }
    }
    // 分区只服务当前素材来源，清理登录页和独立 API 域的 Cookie、站点存储及授权状态。
    await canvasSession.clearStorageData();
    expired = false;
    store.save({ ...config, userId: "" });
    return { ...disconnected(true), warning };
  }

  async function save(input) {
    requireFields(input, ["siteUrl", "apiUrl"]);
    const next = normalizeCanvasConfig(input);
    let previous;
    try {
      previous = store.read();
    } catch (error) {
      if (!isCanvasError(error)) throw error;
    }
    if (previous?.siteUrl !== next.siteUrl || previous.apiUrl !== next.apiUrl) {
      await resetConnection(next, false);
    }
    return next;
  }

  function changeConnection(action) {
    changing = Promise.resolve().then(action).finally(() => {
      changing = null;
      notify("changed");
    });
    return changing;
  }

  function assetRequest(operationKey, action) {
    const config = store.read();
    if (!verifiedUser || verifiedUser !== config.userId) throw canvasError("AUTH_EXPIRED");
    const previous = operations.get(operationKey);
    if (operationKey.endsWith(":download") &&
        Array.from(operations.keys()).some((key) => key.endsWith(":download"))) {
      throw canvasError("BUSY", "已有素材正在下载，请稍后再试。");
    }
    previous?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    const result = action(client(config), signal, config.apiUrl, config.userId).then((value) => {
      if (signal.aborted) throw canvasError("CANCELLED");
      return value;
    }).catch((error) => {
      if (signal.aborted) throw canvasError("CANCELLED");
      if (error.code === "AUTH_EXPIRED") {
        expired = true;
        invalidate();
      }
      throw error;
    }).finally(() => {
      if (operations.get(operationKey)?.controller === controller) operations.delete(operationKey);
    });
    operations.set(operationKey, { controller, result });
    return result;
  }

  async function requireCache() {
    if (!await ready) throw canvasError("INVALID", "无法访问硕米TV缓存目录，请检查本机目录权限。");
  }

  const handlers = {
    settings() {
      const { siteUrl, apiUrl } = store.read();
      return { siteUrl, apiUrl, cacheDir, limits: CANVAS_CACHE_LIMITS };
    },
    save: (input) => changeConnection(() => save(input)),
    check: checkSession,
    async login() {
      const config = store.read();
      if (!config.siteUrl) throw canvasError("INVALID", "请先在“添加自媒体账号”中的硕米TV连接设置里填写网页地址。");
      const result = await login.open(config);
      if (!result.connected) return { ...disconnected(true), cancelled: true };
      return checkSession();
    },
    logout: () => changeConnection(() => {
      const config = store.read();
      return config.siteUrl ? resetConnection(config, true) : disconnected(false);
    }),
    async openCache() {
      await requireCache();
      const error = await shell.openPath(cacheDir);
      if (error) throw canvasError("INVALID", "无法打开硕米TV缓存目录。");
      return {};
    },
    list(query) {
      requireFields(query, ["kind", "page", "pageSize", "q", "requesterKey"]);
      const requesterKey = requesterKeyOf(query.requesterKey);
      const { requesterKey: _requesterKey, ...listQuery } = query;
      return assetRequest(`requester:${requesterKey}:list:${query.kind}`, (api, signal, apiUrl) =>
        listAssetsWithThumbnails(api, listQuery, { signal, apiUrl, cacheDir, session: canvasSession, net, thumbnail })
      );
    },
    detail(id) {
      const detailRequest = typeof id === "string" ? { id } : id;
      requireFields(detailRequest, ["id", "requesterKey"]);
      const { id: assetId } = detailRequest;
      const requesterKey = requesterKeyOf(detailRequest.requesterKey);
      if (!isCanvasId(assetId)) throw canvasError("INVALID");
      return assetRequest(`requester:${requesterKey}:detail`, (api, signal) => api.detail(assetId, { signal }));
    },
    download(input) {
      const downloadRequest = typeof input === "string" ? { id: input } : input;
      requireFields(downloadRequest, ["id", "requesterKey"]);
      const { id } = downloadRequest;
      const requesterKey = requesterKeyOf(downloadRequest.requesterKey);
      if (!isCanvasId(id)) throw canvasError("INVALID");
      return assetRequest(`requester:${requesterKey}:download`, async (api, signal, apiUrl, ownerId) => {
        await requireCache();
        const asset = await api.detail(id, { signal });
        const file = await download({
          client: api, session: canvasSession, net, asset, apiUrl, signal, cacheDir, ownerId,
          onProgress: ({ received, total }) => {
            if (!signal.aborted) notify("progress", { id, received, total });
          },
        });
        return { ...asset, filePath: file.filePath, size: file.size, mime: file.mime };
      });
    },
    async cancel(input) {
      let requesterKey;
      if (input !== undefined) {
        requireFields(input, ["requesterKey"]);
        requesterKey = requesterKeyOf(input.requesterKey);
      }
      const prefix = requesterKey ? `requester:${requesterKey}:` : "";
      const tasks = Array.from(operations.entries())
        .filter(([key]) => !prefix || key.startsWith(prefix))
        .map(([, task]) => task);
      for (const task of tasks) task.controller.abort();
      await Promise.allSettled(tasks.map((task) => task.result));
      return {};
    },
  };

  for (const [name, handle] of Object.entries(handlers)) {
    const argumentCount = ["save", "list", "detail", "download"].includes(name) ? 1 : 0;
    ipcMain.handle(`canvas:${name}`, async (event, ...args) => {
      try {
        if (event.sender !== sender || !event.senderFrame || event.senderFrame !== sender.mainFrame ||
            !isInternalAppUrl(event.senderFrame.url, policy)) throw canvasError("FORBIDDEN");
        if (stopped) throw canvasError("CANCELLED");
        if (changing) throw canvasError("BUSY", "硕米TV连接正在切换，请稍后重试。");
        const validArgumentCount = name === "cancel" ? args.length <= 1 : args.length === argumentCount;
        if (!validArgumentCount) throw canvasError("INVALID");
        return { ok: true, data: await handle(...args) };
      } catch (error) {
        const safe = isCanvasError(error) ? error : canvasError("INVALID", "硕米TV操作失败，请检查网络和本机设置。");
        return { ok: false, code: safe.code, message: safe.message };
      }
    });
  }

  shutdown = async () => {
    stopped = true;
    canvasSession.cookies.removeListener("changed", sessionChanged);
    login.close();
    invalidate();
    await Promise.allSettled([changing, handlers.cancel()]);
    await canvasSession.cookies.flushStore();
  };
}
