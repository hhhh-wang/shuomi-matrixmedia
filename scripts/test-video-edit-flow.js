"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { loadPublishForm } = require("./load-publish-form");

const account = { id: "shared", pt: "抖音", accountKey: "甲", phone: "甲", url: "local" };
const tree = { 甲组: { children: [{ meta: account }] } };
const filePath = path.resolve("A.mp4");
const cover = path.resolve("A.jpg");
const ipcRenderer = { send: () => assert.fail("编辑期间不得发送发布任务") };
const component = loadPublishForm("LocalVideoPublish", {
  mocks: {
    electron: { ipcRenderer, nativeImage: {} },
    "@/utils/dataRequest": () => assert.fail("编辑期间不得写入历史"),
    "@/utils/configUrl": {},
    "@/utils/openLoginWindow": () => assert.fail("编辑期间不得弹出登录"),
    "@/components/ai/AiGenerateButton.vue": {},
  },
  document: { cookie: "" },
  localStorage: { getItem: () => JSON.stringify(tree) },
});

const warnings = [];
let checked = [];
const editor = {
  ...component.data(), ...component.methods,
  $nextTick: (fn) => fn(),
  $message: { warning: (text) => warnings.push(text), error: (text) => warnings.push(text) },
  $refs: { tree: {
    setCheckedKeys(keys) { checked = editor.getAllPlatformLeafNodes().filter((item) => keys.includes(item.id)); },
    getCheckedNodes: () => checked,
  } },
};
for (const [key, getter] of Object.entries(component.computed)) {
  Object.defineProperty(editor, key, { get: getter });
}

function assertFresh() {
  assert.equal(editor.scheduledPublish, false);
  assert.equal(editor.preferNativeSchedule, false);
  assert.equal(editor.publishAt, "");
  assert.equal(editor.republishContext, null);
  assert.equal(editor.republishTextOtherName, "");
  assert.deepEqual(editor.checkedPlatformIds, []);
  assert.deepEqual(editor.dirBatchFiles, []);
  assert.equal(editor.form.noDownload, false);
  assert.equal(editor.form.collection, "");
}

async function videoFlow() {
  editor.preferNativeSchedule = true;
  editor.openRepublish({
    filePath, failedTargets: [account], records: [account], textOtherName: "旧任务",
    form: { title: "历史名称", bt1: "历史标题", bdText: "旧简介", bq: "#旧标签", coverPath: cover,
      noDownload: true, collection: "旧合集" },
  });
  assert.equal(editor.preferNativeSchedule, false);
  assert.deepEqual(editor.checkedPlatformIds, [account.id]);
  editor.goBackToMeta();
  editor.handleStepClose();
  assert.equal(editor.form.coverPath, cover);
  assert.equal(editor.form.description, "旧简介");
  assert.deepEqual(editor.bqTags, ["旧标签"]);
  editor.onMetaNext();
  assert.deepEqual(editor.checkedPlatformIds, [account.id]);
  editor.goBackToMeta();
  editor.scheduledPublish = editor.preferNativeSchedule = true;
  editor.publishAt = "2090-01-01 10:00:00";
  assert.equal(editor.openCanvasAsset({ filePath: "https://example.test/video.mp4" }), false);
  assert.equal(editor.form.title, "历史名称");
  assert.equal(editor.openCanvasAsset({ filePath, name: "本地名", title: "可编辑标题",
    description: "简介", tags: ["#标签", "标签", "示例"], records: [account] }), true);
  assertFresh();
  assert.equal(editor.form.coverPath, "");
  assert.equal(editor.setCanvasCover(cover), true);
  editor.form.bt1 = "改后标题";
  const payload = editor.buildVideoPayload();
  assert.equal(payload.bookName, "本地名");
  assert.equal(payload.data.title, "改后标题");
  assert.equal(payload.data.bt1, "改后标题");
  assert.equal(payload.data.description, "简介");
  assert.equal(payload.data.coverPath, cover);
  assert.deepEqual(payload.data.tags, ["标签", "示例"]);
  ipcRenderer.invoke = async () => null;
  await editor.reselectVideoFile();
  assert.equal(editor.form.bt1, "改后标题");
  let finish;
  ipcRenderer.invoke = () => new Promise((resolve) => { finish = resolve; });
  const pending = editor.chooseCoverImage("coverPath");
  editor.preferNativeSchedule = true;
  editor.onFileLineDrop({ dataTransfer: { files: [{ path: path.resolve("B.mp4") }] } });
  finish(cover);
  await pending;
  assertFresh();
  assert.equal(editor.form.title, "B");
  assert.equal(editor.form.bt1, "");
  assert.equal(editor.form.coverPath, "");
  assert.deepEqual(editor.bqTags, []);
  editor.onMetaNext();
  assert.equal(editor.metaVisible, true);
  assert.match(warnings.pop(), /标题/);
  editor.preferNativeSchedule = true;
  editor.metaVisible = false;
  editor.handleStepClose();
  assertFresh();
  assert.equal(editor.setCanvasCover(cover), false);
}

async function directoryFlow() {
  editor.preferNativeSchedule = true;
  editor.openDirectory();
  assertFresh();
  const rows = [{ fileName: "A", coverPath: "A.jpg" }, { fileName: "A", coverPath: "B.jpg" }];
  const results = rows.map((row) => ({ ...row, exists: true, matchedFileName: "A.mp4",
    resolvedPath: filePath, coverResolved: path.resolve(row.coverPath) }));
  ipcRenderer.invoke = async (channel, data) => {
    if (channel === "dialog:openBatchDir") return path.dirname(filePath);
    if (channel === "dialog:openBatchXlsx") return rows;
    assert.equal(channel, "resolveBatchFiles");
    assert.deepEqual(data.coverPaths, ["A.jpg", "B.jpg"]);
    return { ok: true, results };
  };
  results[1].coverError = "封面文件不存在";
  await editor.chooseBatchXlsx();
  await editor.chooseBatchDir();
  assert.match(editor.directorySummary, /1 条记录需修正/);
  await editor.onDirPublishNext();
  assert.match(warnings.pop(), /封面文件不存在/);
  assert.equal(editor.platformVisible, false);
  results[1].coverError = "";
  await editor.onDirPublishNext();
  editor.handleStepClose();
  assert.equal(editor.platformVisible, true);
  assert.deepEqual(editor.dirBatchFiles.map((row) => row.coverResolved), [cover, path.resolve("B.jpg")]);
  editor.handleCheckAllPlatforms(true);
  editor.goBackToMeta();
  editor.handleStepClose();
  assert.equal(editor.metaVisible, false);
  assert.equal(editor.dirPublishVisible, true);
  assert.deepEqual(editor.dirBatchFiles, []);
  assert.deepEqual(editor.dirXlsxRows, rows);
  await editor.onDirPublishNext();
  assert.deepEqual(editor.checkedPlatformIds, [account.id]);
  editor.goBackToMeta();
  let finish;
  let invocations = 0;
  ipcRenderer.invoke = () => new Promise((resolve) => { invocations++; finish = resolve; });
  const pending = editor.onDirPublishNext();
  await editor.onDirPublishNext();
  assert.equal(invocations, 1);
  editor.dirPublishVisible = false;
  editor.handleStepClose();
  editor.openDirectory();
  finish({ ok: true, results });
  await pending;
  assertFresh();
  assert.equal(editor.platformVisible, false);
  assert.equal(editor.dirPath, "");
  assert.deepEqual(editor.dirXlsxRows, []);
  assert.deepEqual(editor.dirChecks, []);
}

function submissionEditor({ accounts, save } = {}) {
  const targets = accounts || [
    { id: "a", group: "甲组", phone: "甲", accountKey: "甲", pt: "抖音", url: "local" },
  ];
  const writes = [];
  const sent = [];
  const messages = [];
  const events = [];
  const confirmed = new Set();
  const savedResult = (request, index) => ({
    success: true,
    data: [
      { id: "unrelated", taskId: "other", date: request.item.date },
      { ...request.item, id: request.item.id || `saved-${index}` },
    ],
  });
  const ipc = {
    send(channel, payload) {
      if (channel === "puppeteerFile") {
        assert.ok(confirmed.has(payload.taskId), "历史未确认前不得入队");
      }
      events.push(channel);
      sent.push([channel, payload]);
    },
  };
  const loaded = loadPublishForm("LocalVideoPublish", {
    mocks: {
      electron: { ipcRenderer: ipc, nativeImage: {} },
      fs: { statSync: () => ({ isFile: () => true }) },
      "@/utils/configUrl": {
        抖音: { upload: "https://local.invalid/upload", listIndex: "https://local.invalid/list", useragent: "test" },
      },
      "@/utils/dataRequest": async (request) => {
        const index = writes.push(request);
        events.push("write");
        const result = save ? await save(request, index, savedResult) : savedResult(request, index);
        if (result?.success && result.data?.some((row) => row.taskId === request.item.taskId)) {
          confirmed.add(request.item.taskId);
        }
        return result;
      },
      "@/utils/openLoginWindow": () => assert.fail("提交期间不应打开登录窗口"),
      "@/components/ai/AiGenerateButton.vue": {},
    },
    document: { cookie: "" },
    localStorage: { getItem: () => "{}" },
  });
  let selection = targets;
  const messagesOf = (level) => (text) => messages.push({ level, text });
  const form = {
    ...loaded.data(),
    ...loaded.methods,
    $nextTick: (callback) => callback(),
    $set: (target, key, value) => { target[key] = value; },
    $emit(name) { events.push(name); },
    $message: {
      warning: messagesOf("warning"), error: messagesOf("error"), success: messagesOf("success"),
    },
    $refs: { tree: {
      getCheckedNodes: () => selection,
      setCheckedKeys(ids) { selection = targets.filter((target) => ids.includes(target.id)); },
    } },
  };
  for (const [key, getter] of Object.entries(loaded.computed)) {
    Object.defineProperty(form, key, { get: getter });
  }
  form.treeData = [{ id: "group", children: targets }];
  form.checkedPlatformIds = targets.map((target) => target.id);
  form.attrsVisible = true;
  form.localFilePath = filePath;
  form.form = { ...form.form, title: "本地名称", bt1: "视频标题", description: "视频简介" };
  return { form, targets, writes, sent, messages, events, savedResult };
}

async function submissionFlow() {
  let finish;
  const delayed = submissionEditor({
    save: (request, index, saved) => new Promise((resolve) => {
      finish = () => resolve(saved(request, index));
    }),
  });
  delayed.form.form.coverPath = cover;
  delayed.form.form.horizontalCoverPath = path.resolve("A-wide.jpg");
  delayed.form.form.noDownload = true;
  delayed.form.form.collection = "测试合集";
  const pending = delayed.form.handleBatchPublish();
  await delayed.form.handleBatchPublish();
  assert.equal(delayed.form.publishing, true);
  assert.equal(delayed.writes.length, 1, "等待登记期间重复点击只登记一次");
  assert.deepEqual(delayed.sent, []);
  finish();
  await pending;
  assert.equal(delayed.form.publishing, false);
  const [channel, payload] = delayed.sent[0];
  assert.equal(channel, "puppeteerFile");
  assert.equal(payload.recordId, "saved-1");
  assert.equal(payload.recordDate, delayed.writes[0].item.date);
  assert.equal(payload.taskId, delayed.writes[0].item.taskId);
  assert.equal(payload.data.coverPath, cover);
  assert.equal(delayed.writes[0].item.horizontalCoverPath, payload.data.horizontalCoverPath);
  assert.equal(delayed.writes[0].item.noDownload, true);
  assert.equal(delayed.writes[0].item.collection, "测试合集");
  assert.equal(delayed.form.attrsVisible, false);

  const republish = submissionEditor();
  const previous = {
    ...republish.targets[0], id: "old-history", date: "2020-01-02", taskId: "old-task",
    publishAttemptCount: 3, republishCount: 2, publishSuccessCount: 1, publishFailCount: 2,
  };
  republish.form.republishContext = { records: [previous] };
  republish.form.scheduledPublish = true;
  republish.form.preferNativeSchedule = true;
  republish.form.publishAt = "2090-01-01 10:00:00";
  await republish.form.handleBatchPublish();
  assert.equal(republish.writes[0].type, "update");
  assert.equal(republish.writes[0].item.publishAttemptCount, 4);
  assert.equal(republish.writes[0].item.republishCount, 3);
  assert.equal(Object.hasOwn(republish.writes[0].item, "publishSuccessCount"), false);
  assert.equal(republish.sent[0][1].recordId, previous.id);
  assert.equal(republish.sent[0][1].recordDate, previous.date);
  assert.equal(republish.sent[0][1].scheduleMode, "native");
  assert.equal(republish.writes[0].item.scheduledTask, false);
  assert.notEqual(republish.sent[0][1].taskId, previous.taskId);

  const merged = submissionEditor({
    save: (request, index, saved) => {
      const result = saved(request, index);
      result.data[1].id = "same-day-merged-record";
      return result;
    },
  });
  await merged.form.handleBatchPublish();
  assert.equal(merged.sent[0][1].recordId, "same-day-merged-record");
  assert.equal(merged.sent[0][1].recordDate, merged.writes[0].item.date);

  const crossAccount = submissionEditor({
    accounts: [
      { id: "a", group: "甲组", phone: "甲", accountKey: "甲", pt: "抖音", url: "local" },
      { id: "b", group: "乙组", phone: "乙", accountKey: "乙", pt: "抖音", url: "local" },
    ],
  });
  await crossAccount.form.handleBatchPublish();
  assert.equal(crossAccount.sent.length, 2);
  assert.deepEqual(crossAccount.sent.map(([, payload]) => payload.partition), [
    "persist:甲抖音", "persist:乙抖音",
  ]);
  assert.deepEqual(crossAccount.sent.map(([, payload]) => payload.recordId), ["saved-1", "saved-2"]);
  assert.equal(new Set(crossAccount.sent.map(([, payload]) => payload.taskId)).size, 2);

  const accounts = [
    { id: "a", group: "甲组", phone: "甲", accountKey: "甲", pt: "抖音", url: "local" },
    { id: "b", group: "乙组", phone: "乙", accountKey: "乙", pt: "抖音", url: "local" },
  ];
  let fail = true;
  const scheduled = submissionEditor({
    accounts,
    save: (request, index, saved) => fail && request.item.accountKey === "乙"
      ? { success: false }
      : saved(request, index),
  });
  scheduled.form.scheduledPublish = true;
  scheduled.form.publishAt = "2090-01-01 10:00:00";
  await scheduled.form.handleBatchPublish();
  assert.equal(scheduled.writes.length, 2);
  assert.ok(scheduled.writes.every((write) => write.item.scheduledTask === true));
  assert.deepEqual(scheduled.sent.map(([name]) => name), ["scheduledPublish:refresh"]);
  assert.equal(scheduled.form.attrsVisible, true);
  assert.deepEqual(scheduled.form.checkedPlatformIds, ["b"]);
  assert.match(scheduled.messages.at(-1).text, /已提交 1.*另有 1/);
  assert.equal(scheduled.messages.at(-1).level, "error");
  fail = false;
  await scheduled.form.handleBatchPublish();
  assert.deepEqual(scheduled.writes.map((write) => write.item.accountKey), ["甲", "乙", "乙"]);
  assert.equal(scheduled.form.attrsVisible, false);

  const invalid = submissionEditor({
    save: () => ({ success: true, data: [{ id: "missing-task-id", date: "2026-01-01" }] }),
  });
  await invalid.form.handleBatchPublish();
  assert.deepEqual(invalid.sent, []);
  assert.equal(invalid.form.attrsVisible, true);
  assert.match(invalid.messages.at(-1).text, /已提交 0.*另有 1/);

  const invalidTitle = submissionEditor();
  invalidTitle.form.form.bt1 = "长".repeat(31);
  await invalidTitle.form.handleBatchPublish();
  assert.deepEqual(invalidTitle.writes, []);
  assert.deepEqual(invalidTitle.sent, []);
  assert.match(invalidTitle.messages.at(-1).text, /标题/);
}

async function directorySubmissionFlow() {
  const accounts = [
    { id: "a", group: "甲组", phone: "甲", accountKey: "甲", pt: "抖音", url: "local" },
    { id: "b", group: "乙组", phone: "乙", accountKey: "乙", pt: "抖音", url: "local" },
  ];
  let fail = true;
  const run = submissionEditor({
    accounts,
    save: (request, index, saved) => fail && request.item.accountKey === "甲" && request.item.title === "首行"
      ? { success: false }
      : saved(request, index),
  });
  run.form.dirPath = path.dirname(filePath);
  run.form.dirBatchFiles = [
    { fileName: "A.mp4", resolvedPath: filePath, title: "首行", tags: "标签,示例", coverResolved: cover },
    { fileName: "A.mp4", resolvedPath: filePath, title: "次行", coverResolved: path.resolve("B.jpg") },
  ];
  await run.form.handleBatchPublish();
  assert.equal(run.writes.length, 4);
  assert.equal(run.sent.length, 3);
  assert.deepEqual(run.form.checkedPlatformIds, ["a"]);
  assert.equal(run.form.dirBatchFiles.length, 2);
  assert.equal(run.form.attrsVisible, true);
  assert.match(run.messages.at(-1).text, /已提交 3.*另有 1/);
  assert.equal(run.writes[0].item.group, "甲组");
  assert.equal(run.writes[0].item.coverPath, cover);
  assert.equal(run.writes[2].item.coverPath, path.resolve("B.jpg"));
  fail = false;
  await run.form.handleBatchPublish();
  assert.equal(run.writes.length, 5, "重试只登记失败的文件与账号组合");
  assert.equal(run.sent.length, 4);
  assert.equal(run.writes.at(-1).item.title, "首行");
  assert.equal(run.writes.at(-1).item.accountKey, "甲");
  assert.equal(run.form.attrsVisible, false);
  assert.deepEqual(run.form.dirBatchFiles, []);
  assert.deepEqual(run.form.dirSubmittedTaskKeys, []);

  for (const native of [false, true]) {
    const scheduled = submissionEditor();
    scheduled.form.dirBatchFiles = [{ fileName: "A.mp4", resolvedPath: filePath, title: "定时目录" }];
    scheduled.form.scheduledPublish = true;
    scheduled.form.preferNativeSchedule = native;
    scheduled.form.publishAt = "2090-01-01 10:00:00";
    await scheduled.form.handleBatchPublish();
    assert.equal(scheduled.writes[0].item.scheduledTask, !native);
    assert.equal(scheduled.writes[0].item.scheduleMode, native ? "native" : "local");
    assert.deepEqual(scheduled.sent.map(([name]) => name), [native ? "puppeteerFile" : "scheduledPublish:refresh"]);
    if (native) assert.equal(scheduled.sent[0][1].recordId, "saved-1");
  }

  const failedSchedule = submissionEditor({ save: () => ({ success: false }) });
  failedSchedule.form.dirBatchFiles = [{ fileName: "A.mp4", resolvedPath: filePath, title: "待重试" }];
  failedSchedule.form.scheduledPublish = true;
  failedSchedule.form.publishAt = "2090-01-01 10:00:00";
  await failedSchedule.form.handleBatchPublish();
  assert.deepEqual(failedSchedule.sent, [], "定时登记失败时不刷新调度器");
  assert.equal(failedSchedule.form.dirBatchFiles.length, 1);
  assert.deepEqual(failedSchedule.form.dirSubmittedTaskKeys, []);
  assert.equal(failedSchedule.form.attrsVisible, true);
  assert.match(failedSchedule.messages.at(-1).text, /已提交 0.*另有 1/);
}

(async () => {
  await videoFlow();
  await directoryFlow();
  await submissionFlow();
  await directorySubmissionFlow();
  assert.deepEqual(warnings, []);
  console.log("test-video-edit-flow: 编辑与取消、先登记后提交、原生排期、软件定时和目录失败重试通过");
})().catch((error) => { console.error(error); process.exitCode = 1; });
