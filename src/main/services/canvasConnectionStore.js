"use strict";

import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { canvasError } from "./canvasErrors.js";

export const CANVAS_PARTITION = "persist:matrixmedia-canvas";

function normalizeAddress(value, label) {
  const raw = typeof value === "string" ? value.trim() : "";
  const invalid = () => canvasError("INVALID", `请填写有效的硕米TV${label}地址`);
  const parts = /^https?:\/\/([^/]+)(\/.*)?$/i.exec(raw);
  if (!parts || raw.length > 2048 || /[?#\\\s\x00-\x1F]/.test(raw) || /[@%]|:$/.test(parts[1])) throw invalid();
  let url;
  try {
    url = new URL(raw);
  } catch (_) {
    throw invalid();
  }
  const host = url.hostname;
  const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  const invalidHost = !host.startsWith("[") && host.split(".").some((part) => !dnsLabel.test(part));
  if (url.username || url.password || url.port === "0" || host.length > 253 || invalidHost) throw invalid();
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(parts[1]);
  if (url.protocol !== "https:" && !isLocal) {
    throw canvasError("INVALID", `硕米TV${label}地址需要 HTTPS，仅本机开发可使用 HTTP`);
  }
  // 在 URL 自动折叠路径之前检查输入。部署可以使用子目录作为服务前缀。
  const prefix = parts[2] || "";
  if (/\/\.{1,2}(?:\/|$)/.test(prefix) || !/^(?:\/[a-z0-9._~-]+)*\/?$/i.test(prefix)) throw invalid();
  return url.href.replace(/\/$/, "");
}

export function normalizeCanvasConfig(input) {
  const siteUrl = normalizeAddress(input?.siteUrl, "网页");
  const apiUrl = input.apiUrl == null || (typeof input.apiUrl === "string" && !input.apiUrl.trim())
    ? new URL("/api", siteUrl).href
    : normalizeAddress(input.apiUrl, "API");
  return { siteUrl, apiUrl };
}

function connection(config) {
  const addresses = normalizeCanvasConfig(config);
  const userId = config.userId ?? "";
  if (typeof userId !== "string" || !/^[a-zA-Z0-9_-]{0,128}$/.test(userId)) {
    throw canvasError("INVALID", "硕米TV 用户标识无效，请重新检查连接。");
  }
  return { ...addresses, userId };
}

export function createCanvasConnectionStore({ filePath }) {
  function read() {
    try {
      return connection(JSON.parse(fs.readFileSync(filePath, "utf8")));
    } catch (error) {
      if (error.code === "ENOENT") return { siteUrl: "", apiUrl: "", userId: "" };
      throw canvasError("INVALID", "硕米TV连接配置无法读取，请重新保存设置");
    }
  }

  function save(config) {
    const data = connection(config);
    const temp = `${filePath}.${randomUUID()}.tmp`;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
      fs.renameSync(temp, filePath);
    } catch (_) {
      try { fs.unlinkSync(temp); } catch (_) { /* 临时文件可能尚未创建 */ }
      throw canvasError("INVALID", "硕米TV连接配置保存失败，请检查本机数据目录");
    }
    return data;
  }

  return { read, save };
}
