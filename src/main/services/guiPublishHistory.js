import { publishCountsAfter, resolvePublishCompletion } from "../../shared/publishResult.js";

const IN_PROGRESS = ["publishing", "drafting"];

// GUI 回执由主进程落盘，页面切换、重复通知和旧任务回执都不能改变另一轮发布。
export function createGuiPublishHistory({ changeData }) {
  function identityOf(data) {
    if (!data || !["local", "article"].includes(data.textType)) return null;
    if (data.recordId == null || !data.recordDate && !data.date) return null;
    return { id: data.recordId, date: data.recordDate || data.date };
  }

  function markStarted(data) {
    const identity = identityOf(data);
    if (!identity) return { success: false };
    return changeData({
      type: "update", fileName: "pushData",
      expectedTaskId: data.taskId ?? null,
      expectedStatus: IN_PROGRESS,
      item: { ...identity, publishRunPid: process.pid },
    });
  }

  function complete(data, payload = data, channel = "puppeteerFile-done") {
    const identity = identityOf(data);
    if (!identity) return { success: false, message: "发布回执缺少历史记录标识" };
    if (payload?.taskId != null && payload.taskId !== data.taskId) {
      return { success: false, conflict: true };
    }
    let patch;
    const result = changeData({
      type: "update", fileName: "pushData",
      expectedTaskId: data.taskId ?? null,
      expectedStatus: IN_PROGRESS,
      item: identity,
      buildUpdate(current) {
        const receipt = { ...current, ...data, ...payload };
        if (channel === "puppeteer-noLogin") receipt.loginRequired = true;
        const completion = receipt.skipped && !receipt.nativeSubmitAttempted
          ? { recordStatus: "skipped", message: receipt.message || "用户关闭窗口，已跳过发布" }
          : resolvePublishCompletion(receipt);
        const status = completion.recordStatus;
        const success = ["success", "draft", "native_scheduled"].includes(status);
        patch = {
          publishStatus: status,
          publishRunPid: null,
          ...publishCountsAfter(current, status),
          publishMode: completion.savedAsDraft ? "draft" : current.publishMode || "publish",
          outcome: receipt.outcome,
          needsAttention: Boolean(completion.needsAttention || completion.fallbackDraft || completion.publishAbnormal || status === "draft_unverified"),
          draftVerified: receipt.draftVerified,
          draftUnverified: completion.draftUnverified === true,
          failScreenshot: success ? "" : receipt.failScreenshot || "",
          lastPublishMessage: completion.message,
          lastPublishAt: Date.now(),
        };
        if (receipt.nativeScheduleAt) {
          Object.assign(patch, {
            scheduledTask: false, scheduleMode: "native",
            nativeScheduleAt: receipt.nativeScheduleAt,
            nativeScheduleVerified: completion.nativeScheduled === true,
          });
        }
        if (receipt.textType === "article" && receipt.pt === "头条") {
          patch.reviewStatus = success ? receipt.reviewStatus || null : null;
          if (receipt.title) {
            Object.assign(patch, { bt: receipt.title, bookName: receipt.title, textOtherName: receipt.title });
          }
        }
        if (success && receipt.publishVerified && receipt.publishWorkUrl) {
          Object.assign(patch, { publishVerified: true, publishWorkUrl: receipt.publishWorkUrl });
        }
        return patch;
      },
    });
    if (!result?.success) return result || { success: false };
    return { success: true, ...patch };
  }

  return { markStarted, complete };
}
