import { randomUUID } from "crypto";

// 重发沿用历史行和累计结果。软件定时单独登记，避免提前覆盖原记录。
function buildHistoryWrite(record, previous) {
  const item = { ...record, taskId: randomUUID() };
  if (item.scheduledTask || !previous?.id || !previous.date) {
    return { type: "add", fileName: "pushData", item };
  }
  const attempts = Number(previous.publishAttemptCount) || 1;
  const retries = Number(previous.republishCount);
  item.id = previous.id;
  item.date = previous.date;
  item.publishAttemptCount = attempts + 1;
  item.republishCount = Number.isFinite(retries) && retries >= 0 ? retries + 1 : attempts;
  delete item.publishSuccessCount;
  delete item.publishFailCount;
  item.failScreenshot = "";
  return { type: "update", fileName: "pushData", item };
}

/** 同日新增也可能合并至旧记录，只有本次 taskId 能确定最终落盘的行。 */
export async function submitPublishTask({ record, previous, payload }, dataRequest, ipcRenderer) {
  const write = buildHistoryWrite(record, previous);
  const { taskId } = write.item;
  let saved;
  try {
    const result = await dataRequest(write);
    if (!result?.success || !Array.isArray(result.data)) return false;
    saved = result.data.find((row) => row?.taskId === taskId);
  } catch (_) {
    return false;
  }
  if (!saved?.id || !saved.date || saved.date !== write.item.date) return false;
  if (write.type === "update" && saved.id !== write.item.id) return false;
  if (record.scheduledTask) return true;

  // 去掉 Vue 响应式代理，保留实际任务日期与历史记录日期各自的含义。
  const task = { ...payload, taskId, recordId: saved.id, recordDate: saved.date };
  ipcRenderer.send("puppeteerFile", JSON.parse(JSON.stringify(task)));
  return true;
}
