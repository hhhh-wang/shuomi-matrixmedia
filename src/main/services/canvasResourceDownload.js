"use strict";

import fs from "fs";
import path from "path";
import { Transform } from "stream";
import { pipeline } from "stream/promises";
import { resourceIdFromStorageKey } from "./canvasClient.js";
import { canvasError, isCanvasError } from "./canvasErrors.js";
import { unlinkWithRetry } from "./resolvePublishFile.js";

export const CANVAS_CACHE_LIMITS = Object.freeze({
  video: 4 * 1024 ** 3,
  image: 32 * 1024 ** 2,
  total: 20 * 1024 ** 3,
});

const PARTIAL = "original.partial";
const CACHE_FOLDER = /^asset-[a-zA-Z0-9]{6}$/;
const MAX_REDIRECTS = 5;
const IDLE_TIMEOUT_MS = 60 * 1000;
const MIME_TYPES = {
  jpg: ["image/jpeg", "image/jpg", "image/pjpeg"],
  png: ["image/png", "image/x-png"],
  webp: ["image/webp"],
  mp4: ["video/mp4", "application/mp4", "video/x-m4v"],
  m4v: ["video/x-m4v", "video/mp4", "application/mp4"],
  mov: ["video/quicktime", "video/mov"],
  mkv: ["video/x-matroska", "video/mkv"],
  webm: ["video/webm"],
  avi: ["video/x-msvideo", "video/avi", "video/msvideo"],
};

function invalid(message) {
  return canvasError("INVALID", message);
}

function checkCancelled(signal) {
  if (signal?.aborted) throw canvasError("CANCELLED");
}

// 只管理本模块创建的目录。已完成的文件可能仍被历史重发和定时任务引用。
async function cacheFolders(cacheDir) {
  if (!path.isAbsolute(cacheDir)) throw invalid("素材缓存目录无效。");
  await fs.promises.mkdir(cacheDir, { recursive: true });
  const stat = await fs.promises.lstat(cacheDir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalid("素材缓存目录无效。");
  const entries = await fs.promises.readdir(cacheDir, { withFileTypes: true });
  return entries
    .filter((item) => item.isDirectory() && CACHE_FOLDER.test(item.name))
    .map((item) => path.join(cacheDir, item.name));
}

async function discardPartial(folder) {
  await unlinkWithRetry(path.join(folder, PARTIAL));
  // 仅删除空目录，保留已完成文件或用户自行放入的内容。
  await fs.promises.rmdir(folder).catch(() => {});
}

/** 在注册下载 IPC 前运行，处理上次异常退出遗留的临时文件。 */
export async function cleanupCanvasPartials(cacheDir) {
  for (const folder of await cacheFolders(cacheDir)) {
    const names = await fs.promises.readdir(folder);
    if (names.length === 0 || names.includes(PARTIAL)) await discardPartial(folder);
  }
}

async function remainingCacheBytes(cacheDir, signal) {
  let remaining = CANVAS_CACHE_LIMITS.total;
  for (const folder of await cacheFolders(cacheDir)) {
    checkCancelled(signal);
    const entries = await fs.promises.readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      remaining -= (await fs.promises.lstat(path.join(folder, entry.name))).size;
    }
  }
  return remaining;
}

function checkSize(size, kind, remaining) {
  if (!Number.isSafeInteger(size) || size < 0) throw invalid("素材大小无效。");
  if (size > CANVAS_CACHE_LIMITS[kind]) {
    throw invalid(kind === "image" ? "图片超过 32 MiB 上限。" : "视频超过 4 GiB 上限。");
  }
  if (size > remaining || remaining <= 0) {
    throw invalid("素材缓存空间不足，请到项目详情打开缓存目录，清理不再使用的素材。");
  }
}

function fileExtension(head) {
  if (head.length < 12) return "";
  if (head.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  const data = head.toString("latin1");
  if (data.startsWith("RIFF") && data.startsWith("WEBP", 8)) return "webp";
  if (data.startsWith("RIFF") && data.startsWith("AVI ", 8)) return "avi";
  if (head.readUInt32BE(0) === 0x1a45dfa3) {
    if (data.includes("webm")) return "webm";
    if (data.includes("matroska")) return "mkv";
  }
  // ISO BMFF 也用于音频和图片，必须进一步识别视频品牌。
  if (data.startsWith("ftyp", 4)) {
    const brand = data.slice(8, 12);
    if (brand === "qt  ") return "mov";
    if (/^M4V/.test(brand)) return "m4v";
    if (/^(isom|iso[2-9]|mp4[12]|avc1|dash|MSNV|F4V |3gp[4-9])$/.test(brand)) return "mp4";
  }
  return "";
}

function mediaTypes(asset, headers) {
  const types = [asset.mime, headers["content-type"]]
    .map((value) => String(value || "").split(";")[0].trim().toLowerCase())
    .filter((mime) => mime && !/^(application|binary)\/octet-stream$/.test(mime));
  const allowed = Object.keys(MIME_TYPES).filter((ext) => {
    const aliases = MIME_TYPES[ext];
    return aliases[0].startsWith(`${asset.kind}/`) && types.every((type) => aliases.includes(type));
  });
  if (!allowed.length) throw invalid("下载类型与素材不符，或当前发布表单不支持此格式。");
  return allowed;
}

function checkedURL(value, base, api) {
  const badAddress = () => invalid("硕米TV 返回的下载地址无效，请检查存储配置。");
  if (typeof value !== "string" || !value || /[\\\s#]/.test(value)) throw badAddress();
  let target;
  try {
    target = new URL(value, base);
  } catch (_) {
    throw badAddress();
  }
  if (!target.hostname || target.username || target.password || target.port === "0") throw badAddress();
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
  const dev = api.protocol === "http:" && base.protocol === "http:" && local;
  if (target.protocol !== "https:" && !(dev && target.protocol === "http:")) throw badAddress();
  return target;
}

function responseError(status, sameOrigin, signed) {
  if (status === 401 && sameOrigin) return canvasError("AUTH_EXPIRED");
  if (status === 401 || status === 403) return canvasError(signed ? "SIGNATURE_EXPIRED" : "FORBIDDEN");
  if (status === 409) return canvasError("NOT_READY");
  if (status === 404 || status === 410) return canvasError("NOT_READY", "素材已删除或不可访问，请刷新列表。");
  if (status === 503) return canvasError("STORAGE_UNAVAILABLE");
  return canvasError("NETWORK", "素材下载失败，请检查网络后重试。");
}

async function saveResponse(response, options, timer) {
  const { asset, partial, remaining, onProgress } = options;
  const allowed = mediaTypes(asset, response.headers);
  const length = response.headers["content-length"];
  const encoding = response.headers["content-encoding"];
  // Chromium 会自动解压，压缩响应的 Content-Length 只表示传输字节数。
  const declared = length == null || (encoding && encoding !== "identity") ? 0 : Number(length);
  checkSize(declared, asset.kind, remaining);
  if (declared && asset.size && asset.size !== declared) throw invalid("素材大小已变化，请刷新列表后重试。");
  const total = declared || asset.size || 0;
  let received = 0;
  let lastProgress = 0;
  let head = Buffer.alloc(0);
  const verify = new Transform({
    transform(chunk, _encoding, done) {
      timer.refresh();
      received += chunk.length;
      try {
        checkSize(received, asset.kind, remaining);
        if (total && received > total) throw invalid("下载大小与素材不符，请刷新后重试。");
        if (head.length < 128) head = Buffer.concat([head, chunk.subarray(0, 128 - head.length)]);
        if (Date.now() - lastProgress >= 150) {
          lastProgress = Date.now();
          onProgress?.({ received, total });
        }
        done(null, chunk);
      } catch (error) {
        done(error);
      }
    },
  });
  const writer = fs.createWriteStream(partial, { flags: "wx", mode: 0o600 });
  await pipeline(response, verify, writer);
  if (!received || (total && received !== total) || writer.bytesWritten !== received) {
    throw invalid("素材下载不完整，请重新下载。");
  }
  const ext = fileExtension(head);
  if (!allowed.includes(ext)) throw invalid("文件内容与素材格式不符，请检查硕米TV原文件。");
  onProgress?.({ received, total: received });
  return { size: received, mime: MIME_TYPES[ext][0], ext };
}

async function downloadHop(url, options, signed) {
  const { net, session, api, signal, timeoutMs = IDLE_TIMEOUT_MS } = options;
  const sameOrigin = url.origin === api.origin;
  const request = net.request({
    url: url.href,
    method: "GET",
    redirect: "manual",
    ...(sameOrigin
      ? { session, useSessionCookies: true }
      : { partition: "matrixmedia-canvas-media", credentials: "omit", useSessionCookies: false }),
  });
  let response;
  let rejectRequest;
  const fail = (error) => {
    if (response) response.destroy(error);
    else rejectRequest(error);
  };
  const cancel = () => fail(canvasError("CANCELLED"));
  const timer = setTimeout(() => fail(canvasError("NETWORK", "素材下载超时，请重试。")), timeoutMs);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    // 手动重建每一跳，避免沿用前一跳的会话、请求头或 Referer。
    const result = await new Promise((resolve, reject) => {
      rejectRequest = reject;
      request.on("error", () => fail(canvasError("NETWORK")));
      request.once("redirect", (status, method, location) => {
        if (![301, 302, 303, 307, 308].includes(status) || method !== "GET") {
          reject(invalid("无法识别的下载重定向。"));
        } else {
          resolve({ location });
        }
      });
      request.once("response", (stream) => resolve({ stream }));
      request.end();
    });
    checkCancelled(signal);
    if (result.location) return { redirect: checkedURL(result.location, url, api) };
    response = result.stream;
    response.on("aborted", () => fail(canvasError("NETWORK")));
    if (response.statusCode !== 200) throw responseError(response.statusCode, sameOrigin, signed);
    return await saveResponse(response, options, timer);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    if (!response?.readableEnded) request.abort();
  }
}

async function downloadOriginal(resourceId, options) {
  const { client, api, signal } = options;
  const access = await client.access(resourceId, "original", { signal });
  if ((access.resourceId && access.resourceId !== resourceId) ||
      (access.actualVariant && access.actualVariant !== "original")) {
    throw invalid("硕米TV 返回的资源与所选原文件不符。");
  }
  if (access.expiresAt && Date.parse(access.expiresAt) <= Date.now()) throw canvasError("SIGNATURE_EXPIRED");
  let url = checkedURL(access.url, api, api);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    checkCancelled(signal);
    const signed = Boolean(access.expiresAt || url.searchParams.has("signature") || url.origin !== api.origin);
    const result = await downloadHop(url, options, signed);
    if (!result.redirect) return result;
    url = result.redirect;
  }
  throw invalid("素材下载重定向次数过多，请检查存储配置。");
}

/** 入口只接收主进程读出的素材详情、持久化配置和固定缓存目录。 */
export async function downloadCanvasResource(options) {
  const { asset, cacheDir, apiUrl, signal } = options;
  checkCancelled(signal);
  if (!["image", "video"].includes(asset.kind)) throw invalid("请选择图片或视频素材。");
  const resourceId = resourceIdFromStorageKey(asset.storageKey);
  if (!resourceId || asset.resourceId !== resourceId || asset.status === "unsynced") throw canvasError("UNSYNCED");
  if (asset.status !== "ready") throw canvasError("NOT_READY");
  let folder;
  try {
    const remaining = await remainingCacheBytes(cacheDir, signal);
    checkSize(asset.size ?? 0, asset.kind, remaining);
    checkCancelled(signal);
    folder = await fs.promises.mkdtemp(path.join(cacheDir, "asset-"));
    const partial = path.join(folder, PARTIAL);
    const params = { ...options, partial, remaining, api: new URL(`${apiUrl}/`) };
    // 签名仅在当次请求中使用。仅在文件响应前重签一次，避免重复写入。
    const { ext, size, mime } = await downloadOriginal(resourceId, params).catch((error) => {
      checkCancelled(signal);
      if (error.code !== "SIGNATURE_EXPIRED") throw error;
      return downloadOriginal(resourceId, params);
    });
    checkCancelled(signal);
    // 发布记录用 selectedFile 区分同标题的视频，文件名也要随目录唯一。
    const filePath = path.join(folder, `${path.basename(folder)}.${ext}`);
    await fs.promises.rename(partial, filePath);
    return { filePath, size, mime };
  } catch (error) {
    if (folder) await discardPartial(folder);
    checkCancelled(signal);
    if (isCanvasError(error)) throw error;
    if (error.code === "ENOSPC") throw invalid("本机磁盘空间不足，请清理后再下载。");
    throw canvasError("NETWORK", "素材下载失败，请检查网络或本机缓存目录后重试。");
  }
}
