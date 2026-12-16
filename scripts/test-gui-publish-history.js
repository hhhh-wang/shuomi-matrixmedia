"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const { buildSync } = require("esbuild");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "test", ".cache");
const bundlePath = path.join(outDir, "guiPublishHistory.cjs");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mm-gui-publish-history-"));
const documents = path.join(profile, "documents");
const userData = path.join(profile, "userData");
fs.mkdirSync(documents, { recursive: true });

buildSync({
  entryPoints: [path.join(root, "src/main/services/guiPublishHistory.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: bundlePath,
});

const originalLoad = Module._load;
Module._load = function loadWithTemporaryElectron(request, ...args) {
  if (request === "electron") {
    return { app: { getPath: (name) => name === "documents" ? documents : userData } };
  }
  return originalLoad.call(this, request, ...args);
};

const { changeData } = require(path.join(root, "src/main/server/utils.js"));
const { createGuiPublishHistory } = require(bundlePath);
const history = createGuiPublishHistory({ changeData });
const date = "2030-01-02";

function addRecord(id, overrides = {}) {
  const item = {
    id, date, taskId: `task-${id}`, textType: "local", pt: "抖音",
    phone: "甲组-样本号", partition: "persist:样本号抖音", selectedFile: `${id}.mp4`,
    textOtherName: id, publishMode: "publish", publishStatus: "publishing",
    publishAttemptCount: 1, republishCount: 0,
    publishSuccessCount: 0, publishFailCount: 0, publishAbnormalCount: 0,
    ...overrides,
  };
  const result = changeData({ fileName: "pushData", type: "add", item });
  assert.equal(result.success, true);
  return result.data.find((row) => row.id === id);
}

function readRecord(id, recordDate = date) {
  const result = changeData({ fileName: "pushData", type: "get", item: { pageSize: 10000 } });
  return result.data[recordDate].find((row) => row.id === id);
}

function finish(id, receipt, channel = "puppeteerFile-done", data = {}) {
  const record = readRecord(id, data.recordDate || date);
  const task = { ...record, recordId: id, recordDate: data.recordDate || date, ...data };
  return history.complete(task, { taskId: task.taskId, ...receipt }, channel);
}

for (const [id, receipt, expected, counts] of [
  ["success", { status: true }, "success", [1, 0, 0]],
  ["draft", { status: true, publishMode: "draft", draftVerified: true }, "draft", [1, 0, 0]],
  ["skipped", { status: false, skipped: true }, "skipped", [0, 0, 0]],
  ["login", { status: false, loginRequired: true }, "login_required", [0, 1, 0]],
  ["draft-check", { status: true, publishMode: "draft", draftUnverified: true }, "draft_unverified", [0, 0, 0]],
  ["abnormal", { status: true, publishAbnormal: true }, "abnormal", [0, 0, 1]],
  ["failed", { status: false }, "failed", [0, 1, 0]],
]) {
  addRecord(id);
  const result = finish(id, receipt);
  assert.equal(result.success, true, id);
  const row = readRecord(id);
  assert.equal(row.publishStatus, expected, id);
  assert.deepEqual([row.publishSuccessCount, row.publishFailCount, row.publishAbnormalCount], counts, id);
  assert.equal(finish(id, { status: false }).conflict, true, `${id} replay must be rejected`);
  assert.deepEqual([readRecord(id).publishSuccessCount, readRecord(id).publishFailCount, readRecord(id).publishAbnormalCount], counts, `${id} replay counts`);
}

addRecord("login-channel");
assert.equal(finish("login-channel", { status: false, message: "账号失效" }, "puppeteer-noLogin").publishStatus, "login_required");

addRecord("parallel");
const parallelRecord = readRecord("parallel");
const parallelTask = { ...parallelRecord, recordId: "parallel", recordDate: date };
const parallelResults = [
  history.complete(parallelTask, { taskId: parallelTask.taskId, status: true }),
  history.complete(parallelTask, { taskId: parallelTask.taskId, status: true }),
];
assert.equal(parallelResults.filter((result) => result.success).length, 1);
assert.equal(parallelResults.filter((result) => result.conflict).length, 1);
assert.equal(readRecord("parallel").publishSuccessCount, 1, "concurrent receipts increment once");

addRecord("native", { scheduleMode: "native", nativeScheduleAt: Date.now() + 60000 });
assert.equal(finish("native", { status: true, nativeSubmitAttempted: true, nativeScheduleVerified: true }).publishStatus, "native_scheduled");
assert.equal(readRecord("native").scheduledTask, false);

addRecord("retry");
assert.equal(finish("retry", { status: false, loginRequired: true }).publishStatus, "login_required");
changeData({ fileName: "pushData", type: "update", expectedTaskId: "task-retry", expectedStatus: "login_required", item: {
  id: "retry", date, taskId: "task-retry-next", publishStatus: "publishing",
} });
const stale = history.complete({
  ...readRecord("retry"), recordId: "retry", recordDate: date, taskId: "task-retry",
}, { taskId: "task-retry", status: true });
assert.equal(stale.conflict, true, "an older attempt cannot complete its retry");
assert.equal(readRecord("retry").publishStatus, "publishing");
assert.equal(history.complete({
  ...readRecord("retry"), recordId: "retry", recordDate: date, taskId: "task-retry-next",
}, { taskId: "task-retry-next", status: true }).publishStatus, "success");
assert.equal(readRecord("retry").publishSuccessCount, 1, "retry adds one success to the existing attempt");

addRecord("same-id-old", { id: "shared", date: "2030-01-01" });
addRecord("same-id-new", { id: "shared", date: "2030-01-02" });
const newDay = readRecord("shared", "2030-01-02");
assert.equal(history.complete({ ...newDay, recordId: "shared", recordDate: "2030-01-02" }, { taskId: newDay.taskId, status: true }).success, true);
assert.equal(readRecord("shared", "2030-01-01").publishStatus, "publishing", "recordDate disambiguates IDs across days");

Module._load = originalLoad;
fs.rmSync(profile, { recursive: true, force: true });
console.log("test-gui-publish-history: 状态映射、原子计数、重放/旧任务防重与跨日定位通过");
