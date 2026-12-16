"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { test } = require("node:test");
const { transformSync } = require("esbuild");

const file = path.resolve(__dirname, "../src/main/services/scheduledPublish.js");
const { code } = transformSync(fs.readFileSync(file, "utf8"), { format: "cjs" });
const localRequire = createRequire(file);
const start = new Date(2030, 0, 1, 8, 0, 0).getTime();
const due = start + 60000;

function scheduled(id, extra = {}) {
  return {
    id, date: "2030-01-01", pt: "抖音", partition: "persist:甲抖音", phone: "甲",
    textType: "local", filePath: "A.mp4", scheduledTask: true, scheduledPublishAt: due,
    publishStatus: "scheduled", ...extra,
  };
}

// 使用真实调度器。每次启动重新加载模块，只有模拟历史跨进程保留。
function boot(records, now = start, { download, failWrite = false, failRead } = {}) {
  const tasks = [];
  const timers = new Map();
  const writes = [];
  const notifications = [];
  const windows = [{
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send(channel, payload) { notifications.push({ channel, payload }); },
    },
  }];
  const mocks = {
    electron: { BrowserWindow: { getAllWindows: () => windows } },
    fs: { existsSync: () => true },
    "../config/ptConfig": {},
    "./resolvePublishFile": { isRemotePublishFile: () => !!download, resolvePublishFile: download },
    "./puppeteerFile": {
      runPuppeteerTask(payload, transport) { tasks.push({ payload, transport }); },
    },
    "../server/utils": {
      changeData({ type, item, expectedTaskId, expectedStatus }) {
        if (type === "get") {
          if (failRead?.()) return { success: false };
          const data = {};
          for (const row of structuredClone(records)) {
            if (!data[row.date]) data[row.date] = [];
            data[row.date].push(row);
          }
          return { success: true, data };
        }
        assert.equal(type, "update");
        const row = records.find((entry) => entry.id === item.id && entry.date === item.date);
        if (!row || failWrite) return { success: false };
        if ((expectedTaskId !== undefined && (row.taskId ?? null) !== expectedTaskId) ||
            (expectedStatus !== undefined && row.publishStatus !== expectedStatus)) {
          return { success: false, conflict: true };
        }
        writes.push(item);
        Object.assign(row, item);
        return { success: true };
      },
    },
  };
  const module = { exports: {} };
  const context = {
    module,
    require: (name) => Object.hasOwn(mocks, name) ? mocks[name] : localRequire(name),
    Date: class extends Date { static now() { return now; } },
    setTimeout(callback, delay) {
      const timer = { callback };
      timers.set(timer, now + delay);
      return timer;
    },
    clearTimeout(timer) { timers.delete(timer); },
    setInterval() { return 1; },
    clearInterval() {},
  };
  new Function(...Object.keys(context), code)(...Object.values(context));
  const api = module.exports;
  api.startScheduledPublishScheduler();
  return {
    tasks, writes, notifications,
    refresh: api.refreshScheduledPublishScheduler,
    stop: api.stopScheduledPublishScheduler,
    tick({ refreshFirst = false, time = due } = {}) {
      now = time;
      if (refreshFirst) api.refreshScheduledPublishScheduler();
      for (const [timer, at] of [...timers]) {
        if (at <= now && timers.delete(timer)) timer.callback();
      }
    },
  };
}

test("重启恢复软件定时，排期、过期和异常退出中的记录不会再次入队", () => {
  const records = [
    scheduled("local"),
    scheduled("native", { scheduledTask: false, scheduleMode: "native", nativeScheduleAt: due,
      nativeScheduleVerified: true, publishStatus: "native_scheduled" }),
    scheduled("past", { scheduledPublishAt: start - 1 }),
  ];
  const first = boot(records);
  first.stop();
  first.tick();
  assert.equal(first.tasks.length, 0);
  assert.equal(records[2].publishStatus, "expired");
  const restarted = boot(records, start + 1000);
  restarted.refresh();
  restarted.tick();
  assert.equal(restarted.tasks.length, 1);
  assert.equal(records[0].publishStatus, "publishing");
  assert.equal(records[1].publishStatus, "native_scheduled");
  // 用无法存活的 PID 代表上个进程异常退出；重启必须标失败并清理认领信息，不能补发。
  records[0].publishRunPid = 2147483647;
  const afterCrash = boot(records, due + 1000);
  afterCrash.tick();
  assert.equal(afterCrash.tasks.length, 0);
  assert.equal(records[0].publishStatus, "failed");
  assert.equal(records[0].publishFailCount, 1);
  assert.equal(records[0].publishRunPid, null);
  assert.ok(afterCrash.notifications.some(({ payload }) =>
    payload.recordId === "local" && payload.publishStatus === "failed"
  ));
});

test("到点的分钟刷新和发布计时器同轮触发时执行一次", () => {
  const run = boot([scheduled("local")]);
  run.tick({ refreshFirst: true });
  assert.equal(run.tasks.length, 1);
});

test("到点读取历史失败时停止执行，下一次成功刷新只运行已计时的任务", () => {
  const records = [scheduled("local")];
  let unavailable = false;
  const run = boot(records, start, { failRead: () => unavailable });
  unavailable = true;
  run.tick();
  assert.equal(run.tasks.length, 0);
  assert.equal(run.writes.length, 0);
  unavailable = false;
  records.push(scheduled("new", { filePath: "new.mp4" }));
  run.refresh();
  assert.deepEqual(run.tasks.map(({ payload }) => payload.recordId), ["local"]);
  assert.equal(records[1].publishStatus, "expired");
});

test("同一任务的两条历史在刷新中换序，仍然只入队一次", () => {
  const records = [scheduled("first"), scheduled("copy")];
  const run = boot(records);
  records.reverse();
  run.refresh();
  run.tick();
  assert.equal(run.tasks.length, 1);
  assert.equal(records[1].publishStatus, "skipped");
  assert.match(records[1].lastPublishMessage, /重复/);
  run.refresh();
  assert.equal(run.tasks.length, 1);
  assert.ok(records.every((row) => row.publishStatus !== "scheduled"));
  assert.equal(boot(records, due + 1).tasks.length, 0);
});

test("跨组的同一账号身份在同一时刻只发布一次，另一账号分别执行", () => {
  const records = [
    scheduled("group-a", { phone: "甲组-共享号", partition: "persist:共享号抖音" }),
    scheduled("group-b", { phone: "乙组-共享号", partition: "persist:共享号抖音" }),
    scheduled("another", { phone: "甲组-另一号", partition: "persist:另一号抖音" }),
  ];
  const run = boot(records);
  run.tick();
  assert.deepEqual(run.tasks.map(({ payload }) => payload.recordId), ["group-a", "another"]);
  assert.equal(records[1].publishStatus, "skipped");
  assert.match(records[1].lastPublishMessage, /重复/);
  assert.ok(run.notifications.some(({ payload }) =>
    payload.recordId === "group-b" && payload.publishStatus === "skipped"
  ));
});

test("调度状态落盘后通知窗口按记录身份刷新，重复回执不重复通知", () => {
  const record = scheduled("local");
  const run = boot([record]);
  run.tick();
  const task = run.tasks[0];
  assert.deepEqual(run.notifications.map(({ channel, payload }) => ({
    channel, recordId: payload.recordId, recordDate: payload.recordDate,
    taskId: payload.taskId, publishStatus: payload.publishStatus,
  })), [{
    channel: "scheduledPublish:record-changed", recordId: "local",
    recordDate: "2030-01-01", taskId: task.payload.taskId,
    publishStatus: "publishing",
  }]);

  task.transport.reply("puppeteerFile-done", {
    taskId: task.payload.taskId, status: true, message: "发布成功",
  });
  task.transport.reply("puppeteerFile-done", {
    taskId: task.payload.taskId, status: false, message: "重复回执",
  });
  assert.deepEqual(run.notifications.map(({ payload }) => payload.publishStatus), [
    "publishing", "success",
  ]);
  assert.ok(run.notifications.every(({ payload }) =>
    payload.recordId === "local" && payload.recordDate === "2030-01-01" &&
    payload.taskId === task.payload.taskId
  ));
  assert.equal(record.publishStatus, "success");
});

test("跨天执行的视频、文章都关联原历史，定时正文和文件分别去重", () => {
  const article = (id, fields) => scheduled(id, {
    textType: "article", pt: "掘金", bt: "同一标题", filePath: "", ...fields,
  });
  const records = [
    scheduled("video", { date: "2029-12-20", taskId: "old" }),
    article("text-a", { content: "正文 A" }),
    article("text-b", { content: "正文 B" }),
    article("text-copy", { content: "正文 A" }),
    article("file-a", { articleFilePath: "A.md" }),
    article("file-b", { filePath: "B.md" }),
    article("file-copy", { filePath: "A.md" }),
  ];
  const run = boot(records);
  run.tick();
  const queued = run.tasks.map(({ payload }) => payload);
  assert.deepEqual(queued.map((payload) => payload.recordId), ["video", "text-a", "text-b", "file-a", "file-b"]);
  assert.equal(queued[4].data.articleFilePath, "B.md");
  assert.equal(new Set(queued.map((payload) => payload.taskId)).size, queued.length);
  for (const payload of queued) {
    const row = records.find((entry) => entry.id === payload.recordId);
    assert.equal(payload.recordDate, row.date);
    assert.equal(row.publishRunPid, process.pid);
    assert.ok(row.taskId && row.taskId !== "old");
    assert.equal(payload.taskId, row.taskId);
  }
});

test("改期后按新时间和最新内容入队，其他账号按原时间执行", () => {
  const records = [scheduled("a"), scheduled("b", { partition: "persist:乙抖音", phone: "乙" })];
  const run = boot(records);
  records[0].scheduledPublishAt = due + 60000;
  records[0].title = "改后标题";
  run.tick();
  assert.deepEqual(run.tasks.map((task) => task.payload.phone), ["乙"]);
  run.tick({ time: due + 60000 });
  assert.equal(run.tasks.length, 2);
  assert.equal(run.tasks[1].payload.data.title, "改后标题");
});

test("开始状态落盘失败时停止入队，下载期间刷新、重启不会再次下载", async () => {
  const record = scheduled("remote", { filePath: "https://example.invalid/A.mp4" });
  let finishDownload;
  let downloads = 0;
  let cleaned = 0;
  const download = () => new Promise((resolve) => { downloads++; finishDownload = resolve; });
  const blocked = boot([record], start, { download, failWrite: true });
  blocked.tick();
  assert.equal(blocked.tasks.length, 0);
  assert.equal(downloads, 0);
  assert.equal(blocked.notifications.length, 0, "落盘失败时不通知界面刷新");
  const run = boot([record], start, { download });
  run.tick();
  run.refresh();
  const restarted = boot([record], due + 1, { download });
  assert.equal(record.publishStatus, "publishing");
  assert.equal(downloads, 1);
  assert.equal(restarted.tasks.length, 0);
  finishDownload({ localPath: "A.mp4", cleanup() { cleaned++; } });
  await Promise.resolve();
  assert.equal(run.tasks.length, 1);
  const { transport } = run.tasks[0];
  transport.reply("puppeteer-noLogin", {});
  transport.reply("puppeteerFile-done", { status: true });
  await Promise.resolve();
  assert.equal(record.publishStatus, "login_required");
  assert.equal(cleaned, 1);
});

test("到点前删除、手动处理或转为平台排期，即便尚未刷新也不会入队", () => {
  const records = [scheduled("removed"), scheduled("done", { filePath: "B.mp4" }),
    scheduled("native", { filePath: "C.mp4" })];
  const run = boot(records);
  records.shift();
  records[0].publishStatus = "skipped";
  Object.assign(records[1], { publishStatus: "native_scheduled", scheduledTask: false, nativeScheduleAt: due });
  run.tick();
  assert.equal(run.tasks.length, 0);
  assert.equal(run.writes.length, 0);
});

test("下载期间移除、跳过或重发时，旧下载只做清理，旧回执不能覆盖新任务", async () => {
  for (const change of [
    (records) => records.pop(),
    ([row]) => { row.publishStatus = "skipped"; },
    ([row]) => { row.taskId = "next"; },
  ]) {
    const records = [scheduled("remote", { filePath: "https://example.invalid/A.mp4" })];
    let cleaned = 0;
    const run = boot(records, start, {
      async download() { return { localPath: "A.mp4", cleanup() { cleaned++; } }; },
    });
    run.tick();
    change(records);
    const expected = structuredClone(records);
    await Promise.resolve();
    assert.deepEqual(records, expected);
    assert.equal(run.tasks.length, 0);
    assert.equal(cleaned, 1);
  }

  const row = scheduled("local");
  const run = boot([row]);
  run.tick();
  const { payload, transport } = run.tasks[0];
  row.taskId = "new-attempt";
  transport.reply("puppeteerFile-done", { taskId: payload.taskId, status: true });
  assert.equal(row.publishStatus, "publishing");
  assert.equal(run.writes.length, 1);
});

test("手动关闭、登录过期和终态回执以首次结果为准，重复通知只写一次", () => {
  for (const [expected, reply] of [
    ["skipped", { skipped: true }],
    ["login_required", { loginRequired: true }],
    ["abnormal", { status: true, publishAbnormal: true }],
    ["draft_unverified", { status: true, publishMode: "draft", draftUnverified: true }],
    ["success", { status: true }],
  ]) {
    const record = scheduled("local", {
      publishSuccessCount: 1, publishFailCount: 2, publishAbnormalCount: 3,
    });
    const run = boot([record]);
    run.tick();
    const { payload, transport } = run.tasks[0];
    transport.reply("puppeteerFile-done", { taskId: "other", status: false });
    transport.reply("puppeteerFile-done", { taskId: payload.taskId, ...reply });
    transport.reply("puppeteerFile-done", { taskId: payload.taskId, status: false });
    transport.reply("puppeteer-noLogin", { taskId: payload.taskId });
    assert.equal(record.publishStatus, expected);
    assert.equal(record.publishRunPid, null);
    assert.equal(record.publishSuccessCount, expected === "success" ? 2 : 1);
    assert.equal(record.publishFailCount, expected === "login_required" ? 3 : 2);
    assert.equal(record.publishAbnormalCount, expected === "abnormal" ? 4 : 3);
    assert.equal(run.writes.length, 2, "一次开始，一次终态");
    assert.equal(boot([record], due + 1000).tasks.length, 0);
  }
});
