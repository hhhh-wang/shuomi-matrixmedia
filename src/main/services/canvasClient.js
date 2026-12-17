"use strict";

import { normalizeCanvasConfig } from "./canvasConnectionStore.js";
import { canvasError, isCanvasError } from "./canvasErrors.js";
import { canvasTextError } from "../../shared/canvasPublishPrefill.js";

const KINDS = ["video", "image", "text"];
const STATUS_TEXT = {
  ready: "已同步",
  unsynced: "请先在硕米TV同步素材",
  pending: "资源处理中，请稍后重试",
  failed: "资源处理失败，请在硕米TV重新同步",
  deleted: "资源已删除",
};

export function isCanvasId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,79}$/.test(value);
}

export function resourceIdFromStorageKey(key) {
  if (typeof key !== "string") return "";
  return /^resource:([a-zA-Z0-9_-]{1,128})$/.exec(key)?.[1] || "";
}

function invalidResponse() {
  return canvasError("INVALID", "硕米TV返回的数据格式异常，请检查 API 地址");
}

function apiError({ code, reason, msg } = {}) {
  if (code === 401 || reason === "unauthorized") return canvasError("AUTH_EXPIRED");
  if (reason === "resource_not_ready" || code === 409) return canvasError("NOT_READY");
  if (reason === "resource_origin_private") {
    return canvasError("STORAGE_UNAVAILABLE", "资源源站无法直接下载，请配置公网 OSS 源站或 CDN");
  }
  if (reason === "resource_cdn_unconfigured") {
    return canvasError("STORAGE_UNAVAILABLE", "资源 CDN 鉴权未配置，请检查硕米TV存储分发设置");
  }
  if (reason === "resource_signing_failed") {
    return canvasError("STORAGE_UNAVAILABLE", "资源地址签发失败，请检查硕米TV存储分发设置");
  }
  if (reason === "resource_access_failed") {
    return canvasError("STORAGE_UNAVAILABLE", "硕米TV暂时无法授权下载，请重试或检查资源存储设置。");
  }
  if (reason === "signature_expired" || reason === "resource_signature_expired") {
    return canvasError("SIGNATURE_EXPIRED", "资源授权已过期，请重新下载");
  }
  if (code === 403 && typeof msg === "string" && msg.includes("账号已切换")) {
    return canvasError("AUTH_EXPIRED", "硕米TV账号已切换，请重新检查连接");
  }
  if (code === 403 || reason === "forbidden") return canvasError("FORBIDDEN");
  if (code === 404) return canvasError("NOT_READY", "硕米TV素材已删除或当前账号无法访问，请刷新列表");
  if (code === 429 || reason === "rate_limited") return canvasError("NETWORK", "硕米TV请求过于频繁，请稍后重试");
  return canvasError("NETWORK");
}

function parseResponse(status, bytes) {
  let body;
  try {
    body = JSON.parse(bytes.toString("utf8"));
  } catch (_) {
    if (status >= 400) throw apiError({ code: status });
    throw invalidResponse();
  }
  if (status >= 400 || body?.code) throw apiError({ ...body, code: status >= 400 ? status : body.code });
  if (status !== 200 || body?.code !== 0 || !body.data || typeof body.data !== "object") throw invalidResponse();
  return body.data;
}

// 每个请求只访问下方固定 API，签名下载地址由下载器单独处理。
function requestJson(net, session, url, { signal, userId, body }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(canvasError("CANCELLED"));
    const headers = { Accept: "application/json", "Cache-Control": "no-cache" };
    if (userId) {
      if (typeof userId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) return reject(invalidResponse());
      headers["X-Canvas-Expected-User"] = userId;
    }
    if (body) headers["Content-Type"] = "application/json";
    let request;
    let finished = false;
    const timer = setTimeout(() => finish(canvasError("NETWORK", "硕米TV请求超时，请稍后重试")), 15000);
    function abort() { finish(canvasError("CANCELLED")); }
    function finish(error, data) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) {
        reject(error);
        try { request?.abort(); } catch (_) { /* 请求可能已关闭 */ }
      } else {
        resolve(data);
      }
    }
    const failed = () => finish(apiError());
    try {
      request = net.request({
        method: body ? "POST" : "GET",
        url,
        session,
        useSessionCookies: true,
        redirect: "manual",
      });
      signal?.addEventListener("abort", abort, { once: true });
      request.on("error", failed);
      request.on("redirect", () => finish(canvasError("INVALID", "硕米TV API 发生重定向，请核对最终地址")));
      request.on("response", (response) => {
        const chunks = [];
        let bytes = 0;
        response.on("error", failed);
        response.on("aborted", failed);
        response.on("data", (chunk) => {
          if (finished) return;
          bytes += chunk.length;
          if (bytes > 16 * 1024 * 1024) {
            return finish(canvasError("INVALID", "硕米TV返回的数据过大，请缩小查询范围"));
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (finished) return;
          try {
            finish(null, parseResponse(response.statusCode, Buffer.concat(chunks)));
          } catch (error) {
            finish(isCanvasError(error) ? error : invalidResponse());
          }
        });
      });
      for (const [key, value] of Object.entries(headers)) request.setHeader(key, value);
      if (body) request.write(JSON.stringify(body));
      request.end();
    } catch (_) {
      failed();
    }
  });
}

function text(value) {
  return typeof value === "string" ? value : "";
}

function positive(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

const THUMBNAIL_LIMIT_BYTES = 512 * 1024;

function safeThumbnailDataUrl(asset, data, meta) {
  const candidates = [
    asset?.thumbnailDataUrl,
    asset?.coverDataUrl,
    data?.thumbnailDataUrl,
    data?.coverDataUrl,
    data?.dataUrl,
    meta?.thumbnailDataUrl,
  ];

  for (const candidate of candidates) {
    if (typeof candidate !== "string" || candidate.length > THUMBNAIL_LIMIT_BYTES * 2) continue;
    const match = /^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(candidate);
    if (!match || match[2].length % 4 !== 0) continue;

    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length === 0 || bytes.length > THUMBNAIL_LIMIT_BYTES || bytes.toString("base64") !== match[2]) continue;

    const type = match[1].toLowerCase().replace("jpg", "jpeg");
    const png = type === "png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = type === "jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const gif = type === "gif" && ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii"));
    const webp = type === "webp" && bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP";
    if (png || jpeg || gif || webp) return `data:image/${type};base64,${match[2]}`;
  }

  return "";
}

function toAsset(asset, detail = false) {
  if (!isCanvasId(asset?.id) || !KINDS.includes(asset.kind)) throw invalidResponse();
  const data = asset.data || {};
  const meta = asset.metadata || {};
  const key = text(data.storageKey);
  const resourceId = resourceIdFromStorageKey(key);
  const thumbnailDataUrl = safeThumbnailDataUrl(asset, data, meta);
  // 素材自身的 draft、review 等标记描述审核流程，下载前仍要向资源服务确认就绪状态。
  const state = data.resourceStatus || asset.resourceStatus || data.status || asset.status;
  let status = ["pending", "failed", "deleted", "unsynced"].includes(state) ? state : "ready";
  if (status === "ready" && asset.kind !== "text" && !resourceId) status = "unsynced";
  const result = {
    id: asset.id,
    kind: asset.kind,
    title: text(asset.title),
    resourceId,
    storageKey: resourceId ? key : "",
    mime: text(data.mimeType || data.mime).split(";")[0].trim().toLowerCase(),
    size: positive(data.bytes ?? data.size),
    width: positive(data.width),
    height: positive(data.height),
    duration: positive(data.durationMs) / 1000 || positive(data.duration),
    status,
    statusText: STATUS_TEXT[status],
  };
  if (thumbnailDataUrl) result.thumbnailDataUrl = thumbnailDataUrl;
  if (!detail) return result;

  result.description = text(asset.description || data.description || meta.description || asset.note);
  result.summary = text(asset.summary || data.summary || meta.summary);
  result.tags = Array.isArray(asset.tags) ? asset.tags.map(text).filter(Boolean) : [];
  if (asset.kind === "text") {
    const format = data.textFormat ?? meta.textFormat ?? asset.textFormat ?? "plain";
    result.content = text(data.content);
    result.textFormat = typeof format === "string" ? format.trim().toLowerCase() : "unknown";
    if (result.textFormat === "md") result.textFormat = "markdown";
    if (["text", "plaintext", "plain_text"].includes(result.textFormat)) result.textFormat = "plain";
    result.richText = Boolean(data.richText || meta.richText || asset.richText);
    const problem = canvasTextError(result);
    if (problem) throw canvasError("INVALID", problem);
  }
  return result;
}

export function createCanvasClient({ net, session, config }) {
  const { apiUrl } = normalizeCanvasConfig(config);
  const { userId } = config;
  if (!session || !net) throw canvasError("INVALID", "无法打开硕米TV专用会话。");
  // 会话探测允许发现新身份；素材、签发和退出则绑定创建客户端时的身份。
  function request(route, options) {
    if (!userId && route !== "/auth/logout") throw canvasError("AUTH_EXPIRED");
    return requestJson(net, session, apiUrl + route, { ...options, userId });
  }

  async function sessionUser({ signal } = {}) {
    const { user } = await requestJson(net, session, `${apiUrl}/auth/session`, { signal });
    if (user === null) return null;
    if (typeof user?.id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(user.id)) throw invalidResponse();
    return { id: user.id, displayName: text(user.displayName).trim() || text(user.username).trim() || "硕米TV 用户" };
  }

  async function logout({ signal } = {}) {
    await request("/auth/logout", { signal, body: {} });
  }

  async function list({ kind, page = 1, pageSize = 40, q = "" } = {}, { signal } = {}) {
    if (!KINDS.includes(kind) || !Number.isSafeInteger(page) || page < 1 ||
        !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 120 || typeof q !== "string" || q.length > 256) {
      throw canvasError("INVALID", "请检查素材类型、搜索词和页码");
    }
    const params = new URLSearchParams({ page, pageSize, kind });
    if (q.trim()) params.set("q", q.trim());
    const data = await request(`/assets?${params}`, { signal });
    if (!Array.isArray(data.assets) || data.assets.length > pageSize || data.assets.some((row) => row?.kind !== kind)) {
      throw invalidResponse();
    }
    return {
      assets: data.assets.map((row) => toAsset(row)),
      page: positive(data.page) || page,
      pageSize: positive(data.pageSize) || pageSize,
      total: positive(data.total) || data.assets.length,
      hasMore: data.hasMore === true,
    };
  }

  async function detail(id, { signal } = {}) {
    if (!isCanvasId(id)) throw canvasError("INVALID", "素材标识无效");
    const { asset } = await request(`/assets/${encodeURIComponent(id)}`, { signal });
    if (asset?.id !== id) throw invalidResponse();
    return toAsset(asset, true);
  }

  async function requestAccess(resourceId, purpose, variant, downloadName, signal) {
    if (typeof resourceId !== "string" || !resourceIdFromStorageKey(`resource:${resourceId}`)) {
      throw canvasError("UNSYNCED");
    }
    if (typeof downloadName !== "string" || /[\r\n\0]/.test(downloadName)) throw canvasError("INVALID");
    const { items } = await request("/resources/access", {
      signal,
      body: [{ resourceId, purpose, variant, ...(downloadName ? { downloadName } : {}) }],
    });
    if (!Array.isArray(items) || items.length !== 1 || items[0]?.resourceId !== resourceId) throw invalidResponse();
    const item = items[0];
    if (item.error) throw apiError(item.error);
    const signed = item.access;
    const validVariant = variant === "thumbnail"
      ? ["thumbnail", "original"].includes(signed?.actualVariant)
      : !signed?.actualVariant || signed.actualVariant === "original";
    if (!text(signed?.url) || (signed.resourceId && signed.resourceId !== resourceId) || !validVariant) throw invalidResponse();
    let url;
    try { url = new URL(signed.url, apiUrl + "/"); } catch (_) { throw invalidResponse(); }
    if (url.username || url.password || !["http:", "https:"].includes(url.protocol)) throw invalidResponse();
    return {
      resourceId,
      url: url.href,
      delivery: text(signed.delivery),
      expiresAt: text(signed.expiresAt) || null,
      refreshAt: text(signed.refreshAt),
      actualVariant: text(signed.actualVariant),
      fallbackReason: text(signed.fallbackReason),
    };
  }

  function access(resourceId, downloadName, { signal } = {}) {
    return requestAccess(resourceId, "download", "original", downloadName, signal);
  }

  function thumbnail(resourceId, { signal } = {}) {
    return requestAccess(resourceId, "display", "thumbnail", "", signal);
  }

  return { sessionUser, logout, list, detail, access, thumbnail };
}
