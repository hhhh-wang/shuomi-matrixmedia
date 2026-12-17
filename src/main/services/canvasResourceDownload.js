"use strict";

import fs from "fs";
import path from "path";
import { createHash } from "crypto";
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
const MANIFEST = "asset.json";
const MANIFEST_PARTIAL = "asset.json.partial";
const CACHE_FOLDER = /^asset-(?:[a-zA-Z0-9]{6}|[a-f0-9]{64})$/;
const MAX_REDIRECTS = 5;
const IDLE_TIMEOUT_MS = 60 * 1000;
const CACHE_VERSION = 2;
const CANVAS_THUMBNAIL_MAX_BYTES = 2 * 1024 ** 2;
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
async function ensureCacheRoot(cacheDir) {
  if (!path.isAbsolute(cacheDir)) throw invalid("素材缓存目录无效。");
  await fs.promises.mkdir(cacheDir, { recursive: true });
  const root = await fs.promises.lstat(cacheDir);
  if (!root.isDirectory() || root.isSymbolicLink()) throw invalid("素材缓存目录无效。");
}

async function cacheFolders(cacheDir) {
  await ensureCacheRoot(cacheDir);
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

async function remainingCacheBytes(cacheDir, signal, excludedFolderName = "") {
  let remaining = CANVAS_CACHE_LIMITS.total;
  for (const folder of await cacheFolders(cacheDir)) {
    checkCancelled(signal);
    if (path.basename(folder) === excludedFolderName) continue;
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
    throw invalid("素材缓存空间不足，请到“添加自媒体账号”中的硕米TV连接设置打开缓存目录并清理不再使用的素材。");
  }
}

function cacheApiHash(apiUrl) {
  const apiBase = new URL(apiUrl).href.replace(/\/$/, "");
  return createHash("sha256").update(apiBase).digest("hex");
}

function cacheFolderName(ownerId, apiHash, resourceId) {
  const identity = String(ownerId || "") + "\0" + apiHash + "\0" + resourceId;
  return "asset-" + createHash("sha256").update(identity).digest("hex");
}

function cacheOwnerHash(ownerId) {
  return createHash("sha256").update(ownerId || "").digest("hex");
}
function supportedExtensions(kind) {
  return Object.keys(MIME_TYPES).filter((extension) => MIME_TYPES[extension][0].startsWith(`${kind}/`));
}

async function cacheFileDigest(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    let head = Buffer.alloc(0);
    const input = fs.createReadStream(filePath);
    input.on("data", (chunk) => {
      hash.update(chunk);
      if (head.length < 128) head = Buffer.concat([head, chunk.subarray(0, 128 - head.length)]);
    });
    input.once("error", reject);
    input.once("end", () => resolve({ sha256: hash.digest("hex"), head }));
  });
}

async function readVerifiedCache(folder, ownerId, apiHash, resourceId, asset) {
  let directory;
  try {
    directory = await fs.promises.lstat(folder);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw invalid("素材缓存目录无效。");

  try {
    const manifestPath = path.join(folder, MANIFEST);
    const manifestStat = await fs.promises.lstat(manifestPath);
    if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 4096) return null;
    const manifest = JSON.parse(await fs.promises.readFile(manifestPath, "utf8"));
    const baseName = path.basename(folder);
    const extensions = supportedExtensions(asset.kind);
    if (manifest.version !== CACHE_VERSION || manifest.ownerHash !== cacheOwnerHash(ownerId) || manifest.apiHash !== apiHash ||
        manifest.resourceId !== resourceId || manifest.kind !== asset.kind ||
        !extensions.includes(manifest.extension) || manifest.fileName !== `${baseName}.${manifest.extension}` ||
        !Number.isSafeInteger(manifest.size) || manifest.size <= 0 ||
        (asset.size > 0 && manifest.size !== asset.size) || typeof manifest.mime !== "string" || !/^[a-f0-9]{64}$/.test(manifest.sha256)) {
      return null;
    }
    const filePath = path.join(folder, manifest.fileName);
    const fileStat = await fs.promises.lstat(filePath);
    if (!fileStat.isFile() || fileStat.isSymbolicLink() || fileStat.size !== manifest.size) return null;
    const allowed = mediaTypes(asset, { "content-type": manifest.mime });
    if (!allowed.includes(manifest.extension)) return null;
    const digest = await cacheFileDigest(filePath);
    if (digest.sha256 !== manifest.sha256 || fileExtension(digest.head) !== manifest.extension) return null;
    return { filePath, size: manifest.size, mime: manifest.mime, cached: true };
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
    if (isCanvasError(error)) return null;
    throw error;
  }
}

async function ensureCacheFolder(cacheDir, name) {
  if (!CACHE_FOLDER.test(name)) throw invalid("素材缓存目录无效。");
  await ensureCacheRoot(cacheDir);
  const folder = path.join(cacheDir, name);
  try {
    await fs.promises.mkdir(folder, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const stat = await fs.promises.lstat(folder);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalid("素材缓存目录无效。");
  return folder;
}

async function clearManagedFiles(folder) {
  const names = await fs.promises.readdir(folder);
  const allowed = new Set([PARTIAL, MANIFEST, MANIFEST_PARTIAL, ...Object.keys(MIME_TYPES).map((ext) => `${path.basename(folder)}.${ext}`)]);
  if (names.some((name) => !allowed.has(name))) throw invalid("素材缓存目录中存在无法识别的文件，请检查缓存目录后重试。");
  for (const name of names) {
    await fs.promises.unlink(path.join(folder, name));
  }
}

async function removeManagedCache(folder) {
  if (!folder) return;
  await clearManagedFiles(folder).catch(() => {});
  await fs.promises.rmdir(folder).catch(() => {});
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
  const hash = createHash("sha256");
  const verify = new Transform({
    transform(chunk, _encoding, done) {
      timer.refresh();
      received += chunk.length;
      try {
        checkSize(received, asset.kind, remaining);
        if (total && received > total) throw invalid("下载大小与素材不符，请刷新后重试。");
        if (head.length < 128) head = Buffer.concat([head, chunk.subarray(0, 128 - head.length)]);
        hash.update(chunk);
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
  return { size: received, mime: MIME_TYPES[ext][0], ext, sha256: hash.digest("hex") };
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

async function downloadThumbnailAccess(access, options) {
  const { apiUrl, cacheDir, signal } = options;
  const api = new URL(`${apiUrl}/`);
  let folder;
  try {
    await fs.promises.mkdir(cacheDir, { recursive: true });
    const root = await fs.promises.lstat(cacheDir);
    if (!root.isDirectory() || root.isSymbolicLink()) throw invalid("素材缓存目录无效。");
    folder = await fs.promises.mkdtemp(path.join(cacheDir, "asset-"));
    const directory = await fs.promises.lstat(folder);
    if (!directory.isDirectory() || directory.isSymbolicLink() || !CACHE_FOLDER.test(path.basename(folder))) {
      throw invalid("素材缓存目录无效。");
    }
    const partial = path.join(folder, PARTIAL);
    const params = {
      ...options,
      api,
      asset: { kind: "image", size: 0, mime: "" },
      partial,
      remaining: CANVAS_THUMBNAIL_MAX_BYTES,
      onProgress: null,
    };
    let url = checkedURL(access.url, api, api);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      checkCancelled(signal);
      const signed = Boolean(access.expiresAt || url.searchParams.has("signature") || url.origin !== api.origin);
      const result = await downloadHop(url, params, signed);
      if (!result.redirect) {
        const bytes = await fs.promises.readFile(partial);
        if (!bytes.length || bytes.length > CANVAS_THUMBNAIL_MAX_BYTES) throw invalid("硕米TV缩略图大小无效。");
        return `data:${result.mime};base64,${bytes.toString("base64")}`;
      }
      url = result.redirect;
    }
    throw invalid("硕米TV缩略图重定向次数过多，请检查存储配置。");
  } finally {
    await removeManagedCache(folder);
  }
}

/** 主进程只读取已签发的小型图片变体，并清理临时文件。 */
export async function downloadCanvasThumbnail(options) {
  const { client, asset, apiUrl, signal } = options;
  checkCancelled(signal);
  if (!["image", "video"].includes(asset?.kind) || asset.status !== "ready") return "";
  const resourceId = resourceIdFromStorageKey(asset.storageKey);
  if (!resourceId || resourceId !== asset.resourceId) return "";

  const api = new URL(`${apiUrl}/`);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const access = await client.thumbnail(resourceId, { signal });
    if (access.resourceId !== resourceId) throw invalid("硕米TV返回的缩略图与所选素材不符。");
    if (access.actualVariant !== "thumbnail") return "";
    if (access.expiresAt && Date.parse(access.expiresAt) <= Date.now()) {
      if (attempt === 0) continue;
      throw canvasError("SIGNATURE_EXPIRED");
    }

    try {
      return await downloadThumbnailAccess(access, { ...options, api });
    } catch (error) {
      checkCancelled(signal);
      if (error.code !== "SIGNATURE_EXPIRED" || attempt > 0) throw error;
    }
  }
  return "";
}

/** 入口只接收主进程读出的素材详情、持久化配置和固定缓存目录。 */
export async function downloadCanvasResource(options) {
  const { asset, cacheDir, apiUrl, signal, ownerId = "" } = options;
  checkCancelled(signal);
  if (!["image", "video"].includes(asset.kind)) throw invalid("请选择图片或视频素材。");
  const resourceId = resourceIdFromStorageKey(asset.storageKey);
  if (!resourceId || asset.resourceId !== resourceId || asset.status === "unsynced") throw canvasError("UNSYNCED");
  if (asset.status !== "ready") throw canvasError("NOT_READY");
  let folder;
  const apiHash = cacheApiHash(apiUrl);
  const folderName = cacheFolderName(ownerId, apiHash, resourceId);
  try {
    await ensureCacheRoot(cacheDir);
    const cached = await readVerifiedCache(path.join(cacheDir, folderName), ownerId, apiHash, resourceId, asset);
    if (cached) return cached;
    // 该资源缓存缺失或校验失败，后续会清理此目录后重新写入，不应把待替换旧文件计入容量。
    const remaining = await remainingCacheBytes(cacheDir, signal, folderName);
    checkSize(asset.size ?? 0, asset.kind, remaining);
    checkCancelled(signal);
    folder = await ensureCacheFolder(cacheDir, folderName);
    await clearManagedFiles(folder);
    const partial = path.join(folder, PARTIAL);
    const params = { ...options, partial, remaining, api: new URL(`${apiUrl}/`) };
    // 签名仅在当次请求中使用。仅在文件响应前重签一次，避免重复写入。
    const { ext, size, mime, sha256 } = await downloadOriginal(resourceId, params).catch((error) => {
      checkCancelled(signal);
      if (error.code !== "SIGNATURE_EXPIRED") throw error;
      return downloadOriginal(resourceId, params);
    });
    checkCancelled(signal);
    // 发布记录用 selectedFile 区分同标题的视频，文件名也要随目录唯一。
    const fileName = `${path.basename(folder)}.${ext}`;
    const filePath = path.join(folder, fileName);
    await fs.promises.rename(partial, filePath);
    const manifest = {
      version: CACHE_VERSION, ownerHash: cacheOwnerHash(ownerId), apiHash, resourceId, kind: asset.kind,
      extension: ext, fileName, size, mime, sha256,
    };
    const manifestPartial = path.join(folder, MANIFEST_PARTIAL);
    await fs.promises.writeFile(manifestPartial, JSON.stringify(manifest), { flag: "wx", mode: 0o600 });
    await fs.promises.rename(manifestPartial, path.join(folder, MANIFEST));
    return { filePath, size, mime, cached: false };
  } catch (error) {
    if (folder) await removeManagedCache(folder);
    checkCancelled(signal);
    if (isCanvasError(error)) throw error;
    if (error.code === "ENOSPC") throw invalid("本机磁盘空间不足，请清理后再下载。");
    throw canvasError("NETWORK", "素材下载失败，请检查网络或本机缓存目录后重试。");
  }
}
