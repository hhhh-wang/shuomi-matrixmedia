"use strict";

const messages = {
  AUTH_EXPIRED: "硕米TV 登录已失效，请重新登录。",
  FORBIDDEN: "当前硕米TV账号无权访问此素材，请检查账号和素材归属。",
  NOT_READY: "资源尚未就绪，请在硕米TV检查上传状态后重试。",
  UNSYNCED: "素材尚未同步，请先在硕米TV完成同步。",
  SIGNATURE_EXPIRED: "下载授权已过期，请重新下载。",
  STORAGE_UNAVAILABLE: "资源暂时无法下载，请检查硕米TV的对象存储和 CDN 配置。",
  NETWORK: "无法连接硕米TV，请检查网络和 API 地址后重试。",
  CANCELLED: "操作已取消。",
  INVALID: "硕米TV 数据格式有误，请检查站点配置或重新选择素材。",
};

class CanvasError extends Error {}

export function isCanvasError(error) {
  return error instanceof CanvasError;
}

// 对外只返回本地定义的提示，网络错误和后端原文可能包含签名地址。
export function canvasError(code, message) {
  const error = new CanvasError(message || messages[code] || messages.INVALID);
  error.code = code;
  return error;
}
