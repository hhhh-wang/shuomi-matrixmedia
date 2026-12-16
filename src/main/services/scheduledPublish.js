"use strict";

import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { BrowserWindow, ipcMain } from "electron";
import ptConfig from "../config/ptConfig";
import { runPuppeteerTask } from "./puppeteerFile";
import { changeData } from "../server/utils";
import { normalizeCreativeStatement } from "../../shared/creativeStatement.js";
import { resolveArticleUploadUrl } from "../../shared/articleContent.js";
import { isRemotePublishFile, resolvePublishFile } from "./resolvePublishFile";
import { normalizeVideoRecordMetadata } from "../../shared/videoMetadata.js";
import { publishCountsAfter, resolvePublishCompletion } from "../../shared/publishResult.js";
import { scheduledKey } from "./scheduledDedupe.js";
import { interruptedRunPatch } from "./publishReconcile.js";

import { parsePublishAt } from "../../shared/videoSchedule.js";
export { parsePublishAt };

const MAX_TIMER_DELAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_INTERVAL_MS = 60 * 1000;
const scheduledTimers = new Map();
let schedulerStarted = false;
let refreshInterval = null;

function pad(n) {
  return String(n).padStart(2, "0");
}

function todayYmd(nowMs = Date.now()) {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function createScheduledRecord(
  recordItem,
  publishAtText,
  nowMs = Date.now()
) {
  const parsed = parsePublishAt(publishAtText, nowMs);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return {
    ...recordItem,
    date: recordItem.date || todayYmd(nowMs),
    scheduledTask: true,
    scheduledPublishAt: parsed.value,
    scheduledPublishAtText: parsed.text,
    publishStatus: "scheduled",
    publishAttemptCount: Number(recordItem.publishAttemptCount) || 1,
    republishCount: Number(recordItem.republishCount) || 0,
    publishSuccessCount: Number(recordItem.publishSuccessCount) || 0,
    publishFailCount: Number(recordItem.publishFailCount) || 0,
    lastPublishMessage: "等待定时发布",
    lastPublishAt: nowMs,
  };
}

export function isExpiredScheduledRecord(record, nowMs = Date.now()) {
  return (
    !!record &&
    record.scheduledTask === true &&
    record.publishStatus === "scheduled" &&
    Number(record.scheduledPublishAt) <= nowMs
  );
}

export function buildTaskPayloadFromRecord(record, taskId = randomUUID()) {
  const cfg = ptConfig[record.pt] || {};
  const identity = { taskId, recordId: record.id, recordDate: record.date };
  if (record.textType === "article") {
    return {
      ...identity,
      bookName: record.bookName || record.textOtherName || "",
      textType: "article",
      data: {
        title: record.bt || record.textOtherName || "",
        content: record.content || "",
        articleFilePath: record.articleFilePath || record.filePath || "",
        coverPath: record.coverPath || "",
        category: record.category || "前端",
        tags: record.bq || record.tags || "前端 Electron",
        summary: record.summary || "",
      },
      textOtherName: record.textOtherName || record.bt || "",
      selectedFile:
        record.selectedFile ||
        path.basename(record.articleFilePath || record.filePath || ""),
      url: record.uploadUrl || resolveArticleUploadUrl(record.pt, cfg) || record.url,
      publishMode: record.publishMode || "publish",
      show: false,
      mmCliSuppressWindow: true,
      closeWindowAfterPublish: true,
      useragent: record.useragent || cfg.useragent,
      partition: record.partition,
      pt: record.pt,
      phone: record.phone,
      date: record.date,
      coverPath: record.coverPath || "",
    };
  }
  const metadata = normalizeVideoRecordMetadata(record);
  return {
    ...identity,
    bookName: record.bookName || record.textOtherName || "",
    textType: record.textType || "local",
    data: {
      textOtherName: record.textOtherName || "",
      title: metadata.title,
      description: metadata.description,
      shortTitle: metadata.shortTitle,
      tags: metadata.tags,
      ...metadata.legacy,
      creativeStatement: normalizeCreativeStatement(record.creativeStatement),
      // 定时视频发布透传封面（dy/ks/sph/blbl 读 data.data.coverPath / horizontalCoverPath）
      coverPath: record.coverPath || "",
      horizontalCoverPath: record.horizontalCoverPath || "",
      // 快手禁下载红线参数：定时触发时从记录字段回传（GUI 勾选/CLI --no-download 落档）
      noDownload: record.noDownload === true,
      collection: String(record.collection || "").trim(),
    },
    textOtherName: record.textOtherName || "",
    selectedFile: record.selectedFile || path.basename(record.filePath || ""),
    url: record.uploadUrl || cfg.upload || record.url,
    show: false,
    mmCliSuppressWindow: false,
    publishMode: record.publishMode || "publish",
    publishToDraft: record.publishMode === "draft",
    publishOptions: record.publishOptions || {},
    closeWindowAfterPublish: true,
    useragent: record.useragent || cfg.useragent,
    partition: record.partition,
    filePath: record.filePath,
    pt: record.pt,
    phone: record.phone,
    date: record.date,
  };
}

function updateRecord(record, patch) {
  if (!record || !record.id || !record.date) return;
  const result = changeData({
    fileName: "pushData",
    type: "update",
    expectedTaskId: record.taskId ?? null,
    expectedStatus: record.publishStatus,
    item: {
      id: record.id,
      date: record.date,
      ...patch,
    },
  });
  if (!result?.success) return false;
  // 仅推进本轮调度快照，后续异步回写须匹配刚落盘的尝试和状态。
  Object.assign(record, patch);
  const change = {
    recordId: record.id,
    recordDate: record.date,
    taskId: record.taskId || null,
    publishStatus: record.publishStatus || null,
  };
  // 调度器直接在主进程改历史，通知现有窗口重读已落盘状态。
  // 渲染层只刷新展示，不再自行提交第二次状态更新。
  try {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (win.isDestroyed() || win.webContents.isDestroyed()) return;
      win.webContents.send("scheduledPublish:record-changed", change);
    });
  } catch (_) {}
  return true;
}

function isWaitingLocalTask(record) {
  return (
    record?.id &&
    record.scheduledTask === true &&
    record.publishStatus === "scheduled" &&
    record.scheduleMode !== "native" &&
    !record.nativeScheduleAt &&
    !record.nativeScheduleVerified
  );
}

function listScheduledRecords() {
  const result = changeData({
    fileName: "pushData",
    type: "get",
    item: {
      page: 1,
      pageSize: 10000,
    },
  });
  if (!result || result.success === false) return null;
  const data = (result && result.data) || {};
  const rows = [];
  Object.keys(data).forEach((date) => {
    if (!Array.isArray(data[date])) return;
    data[date].forEach((item) => {
      // 定时任务可能提前数周创建，超出常规巡检的最近 14 个历史文件。
      if (item?.publishRunPid) {
        const patch = interruptedRunPatch(item);
        if (patch) updateRecord({ ...item, date }, patch);
      }
      if (isWaitingLocalTask(item)) {
        rows.push({ ...item, date: item.date || date });
      }
    });
  });
  return rows;
}

function finishScheduledRecord(record, payload) {
  const { recordStatus, message } = payload?.skipped
    ? { recordStatus: "skipped", message: payload.message || "用户关闭窗口，已跳过发布" }
    : resolvePublishCompletion(payload);
  // 失败/异常时主进程已在发布页截了图，落库后视频管理里可点开回看
  updateRecord(record, {
    publishStatus: recordStatus,
    publishRunPid: null,
    ...publishCountsAfter(record, recordStatus),
    ...(payload?.failScreenshot ? { failScreenshot: payload.failScreenshot } : {}),
    lastPublishMessage: message,
    lastPublishAt: Date.now(),
  });
}

function executeScheduledRecord(record) {
  executeScheduledRecordAsync(record).catch((e) => {
    console.error("[scheduledPublish] 执行定时发布失败:", e && e.message);
    if (record.publishStatus === "publishing") {
      finishScheduledRecord(record, { status: false, message: e?.message || "定时发布执行失败" });
    }
  });
}

async function executeScheduledRecordAsync(record) {
  // 先落盘再下载或入队，避免下载期间的刷新、重启再次拾取同一任务。
  const started = updateRecord(record, {
    taskId: randomUUID(),
    publishRunPid: process.pid,
    publishStatus: "publishing",
    lastPublishMessage: "定时任务开始发布",
    lastPublishAt: Date.now(),
  });
  if (!started) return;

  let cleanupDownload;
  try {
    const taskPayload = buildTaskPayloadFromRecord(record, record.taskId);
    if (record.textType === "article") {
      const { content, articleFilePath } = taskPayload.data;
      if (!String(content).trim() && (!articleFilePath || !fs.existsSync(articleFilePath))) {
        finishScheduledRecord(record, { status: false, message: "文章正文文件不存在" });
        return;
      }
    } else if (isRemotePublishFile(record.filePath)) {
      try {
        const resolved = await resolvePublishFile(record.filePath);
        taskPayload.filePath = resolved.localPath;
        cleanupDownload = resolved.cleanup;
      } catch (e) {
        finishScheduledRecord(record, { status: false, message: `下载视频失败: ${e?.message || e}` });
        return;
      }
      // 下载可能耗时数分钟；用户已删除、跳过或重发过的记录不能再入队。
      const current = updateRecord(record, {
        lastPublishMessage: "定时素材已下载，等待发布",
        lastPublishAt: Date.now(),
      });
      if (!current) return;
    } else if (!record.filePath || !fs.existsSync(record.filePath)) {
      finishScheduledRecord(record, { status: false, message: "本地视频文件不存在" });
      return;
    }

    await new Promise((resolve) => {
      let publishSettled = false;
      const transport = {
        reply(channel, payload) {
          if (publishSettled) return;
          if (payload?.taskId != null && payload.taskId !== record.taskId) return;
          if (channel !== "puppeteerFile-done" && channel !== "puppeteer-noLogin") return;
          publishSettled = true;
          if (channel === "puppeteerFile-done") {
            finishScheduledRecord(record, payload);
          } else {
            // 登录失效单独标状态：任务本身没错，补扫码后可重新排期
            finishScheduledRecord(record, {
              loginRequired: true,
              message: payload?.message || "登录态异常或未登录",
            });
          }
          resolve();
        },
      };
      runPuppeteerTask(taskPayload, transport, () => {});
    });
  } finally {
    if (cleanupDownload) cleanupDownload();
  }
}

export function schedulePublishRecord(record, nowMs = Date.now()) {
  if (!isWaitingLocalTask(record)) return;
  const key = scheduledKey(record);
  const armed = scheduledTimers.has(key);
  if (armed) {
    clearTimeout(scheduledTimers.get(key));
    scheduledTimers.delete(key);
  }
  if (!Number.isFinite(Number(record.scheduledPublishAt))) return;
  if (isExpiredScheduledRecord(record, nowMs)) {
    // 已在本进程计时的任务正常执行。启动时首次读到的过期记录只标记，不补发。
    if (armed) {
      executeScheduledRecord(record);
      return;
    }
    updateRecord(record, {
      publishStatus: "expired",
      lastPublishMessage: "任务过期，未执行发布",
      lastPublishAt: nowMs,
    });
    return;
  }
  const delay = Math.min(
    Number(record.scheduledPublishAt) - nowMs,
    MAX_TIMER_DELAY_MS
  );
  // 到点重读历史，同一轮处理所有到期任务，避免使用已删除或已改期的快照。
  scheduledTimers.set(key, setTimeout(refreshScheduledPublishScheduler, delay));
}

export function refreshScheduledPublishScheduler() {
  const nowMs = Date.now();
  const records = listScheduledRecords();
  // 读取失败时保留已经布置的计时器，下一次刷新成功后再核对历史。
  if (!Array.isArray(records)) return;

  // 同一轮触发里同一任务只处理一次：历史数据里可能存在同键重复记录
  // （isDuplicate 不覆盖 scheduledTask），这里做兜底防止双发。
  const pending = new Set();
  records.forEach((record) => {
    const key = scheduledKey(record);
    if (pending.has(key)) {
      if (isExpiredScheduledRecord(record, nowMs)) {
        updateRecord(record, {
          publishStatus: "skipped",
          publishRunPid: null,
          lastPublishMessage: "重复的定时任务，已跳过",
          lastPublishAt: nowMs,
        });
      }
      return;
    }
    pending.add(key);
    schedulePublishRecord(record, nowMs);
  });
  for (const [key, timer] of scheduledTimers) {
    if (pending.has(key)) continue;
    clearTimeout(timer);
    scheduledTimers.delete(key);
  }
}

export function startScheduledPublishScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  refreshScheduledPublishScheduler();
  refreshInterval = setInterval(() => {
    refreshScheduledPublishScheduler();
  }, REFRESH_INTERVAL_MS);
}

export function registerScheduledPublishIpc() {
  ipcMain.on("scheduledPublish:refresh", () => {
    refreshScheduledPublishScheduler();
  });
}

export function stopScheduledPublishScheduler() {
  if (refreshInterval) {
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
  scheduledTimers.forEach((timer) => clearTimeout(timer));
  scheduledTimers.clear();
  schedulerStarted = false;
}
