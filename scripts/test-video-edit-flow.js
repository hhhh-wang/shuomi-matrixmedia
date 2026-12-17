"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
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
  assert.equal(editor.preferNativeSchedule, true);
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
  assert.equal(editor.preferNativeSchedule, true);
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

function createWizardEditor() {
  const messages = [];
  const filterCalls = [];
  let visibleAccountIds = [];
  let selected = [];
  let focusCount = 0;
  const loaded = loadPublishForm("LocalVideoPublish", {
    mocks: {
      electron: {
        ipcRenderer: { send: () => assert.fail("编辑期间不得发送任务") },
        nativeImage: {},
      },
      "@/utils/dataRequest": () => assert.fail("编辑期间不得写入历史"),
      "@/utils/configUrl": {},
      "@/utils/openLoginWindow": () => assert.fail("编辑期间不得弹出登录"),
      "@/components/ai/AiGenerateButton.vue": {},
    },
    document: { cookie: "" },
    localStorage: { getItem: () => "{}" },
  });
  const editor = {
    ...loaded.data(),
    ...loaded.methods,
    watch: loaded.watch,
    $nextTick: (callback) => callback(),
    $set: (target, key, value) => {
      target[key] = value;
    },
    $delete: (target, key) => {
      delete target[key];
    },
    $message: {
      warning: (text) => messages.push(["warning", text]),
      error: (text) => messages.push(["error", text]),
      success: (text) => messages.push(["success", text]),
      info: (text) => messages.push(["info", text]),
    },
  };
  const tree = {
    filter(value) {
      filterCalls.push(value);
      editor.treeData.forEach((group) => {
        editor.filterAccountNode(value, group);
        (group.children || []).forEach((node) => {
          editor.filterAccountNode(value, node);
        });
      });
      visibleAccountIds = editor.getAllPlatformLeafNodes()
        .filter((node) => editor.filterAccountNode(value, node))
        .map((node) => node.id);
    },
    setCheckedKeys(keys) {
      selected = editor.getAllPlatformLeafNodes().filter((node) => keys.includes(node.id));
      editor.checkedPlatformIds = selected.map((node) => node.id);
    },
    getCheckedNodes: () => selected,
  };
  editor.$refs = {
    tree,
    publishAtInput: {
      focus() {
        focusCount += 1;
      },
    },
  };
  for (const [key, getter] of Object.entries(loaded.computed)) {
    Object.defineProperty(editor, key, { get: getter });
  }
  const dy = {
    id: "dy", pt: "抖音", phone: "甲", accountName: "抖音主号", group: "甲组",
    url: "local", loggedIn: true, proxyDisplay: "127.0.0.1:8080",
  };
  const ks = {
    id: "ks", pt: "快手", phone: "乙", accountName: "快手账号", group: "甲组",
    url: "local", loggedIn: false,
  };
  const sph = {
    id: "sph", pt: "视频号", phone: "丙", accountName: "视频号主号", group: "甲组",
    url: "local", loggedIn: true, defaultPublishToDraft: true,
  };
  const sph2 = {
    id: "sph2", pt: "视频号", phone: "丁", accountName: "视频号副号", group: "乙组",
    url: "local", loggedIn: true,
  };
  editor.treeData = [
    { id: "group-a", title: "甲组", children: [dy, ks, sph] },
    { id: "group-b", title: "乙组", children: [sph2] },
  ];
  editor.checkedPlatformIds = [dy.id, sph.id];
  selected = [dy, sph];
  return {
    editor,
    accounts: { dy, ks, sph, sph2 },
    messages,
    filterCalls,
    focus: () => focusCount,
    selected: () => selected,
    visibleAccountIds: () => visibleAccountIds,
  };
}

function wizardLayoutFlow() {
  const source = fs.readFileSync(
    path.resolve(__dirname, "../src/renderer/components/LocalVideoPublish.vue"),
    "utf8"
  );
  assert.match(source, /页面改造标签：三步发布弹窗 · 方案A\+C · 2026-12-17/);
  assert.ok(source.includes('data-page-redesign="三步发布弹窗-方案A+C-20261217"'));
  assert.equal((source.match(/<publish-wizard-header/g) || []).length, 3);
  assert.ok(source.includes('v-show="matchedAccountIds.length > 0"'));
  assert.equal(source.includes("@click.native=\"onBatchStatementOptionClick"), false);
  assert.ok(source.includes("@click=\"applyBatchCreativeStatement\""));

  const header = loadPublishForm("PublishWizardHeader");
  assert.deepEqual(
    header.computed.steps.call({ stepOneLabel: "目录与声明" }).map((item) => item.label),
    ["目录与声明", "账号与方式", "属性与确认"]
  );

  const fixture = createWizardEditor();
  const { editor } = fixture;
  assert.deepEqual(editor.accountPlatformOptions, ["抖音", "快手", "视频号"]);
  assert.deepEqual(editor.matchedAccountIds, ["dy", "ks", "sph", "sph2"]);
  assert.equal(editor.filterAccountNode(editor.accountFilterSignature), true);
  editor.accountSearch = "乙组";
  assert.deepEqual(editor.matchedAccountIds, ["sph2"]);
  assert.equal(editor.filterAccountNode(editor.accountFilterSignature, editor.treeData[0]), false);
  assert.equal(editor.filterAccountNode(editor.accountFilterSignature, editor.treeData[1]), true);
  assert.equal(editor.filterAccountNode(editor.accountFilterSignature, fixture.accounts.sph2), true);
  editor.accountSearch = "8080";
  assert.deepEqual(editor.matchedAccountIds, ["dy"]);
  editor.accountSearch = "";
  editor.accountPlatformFilter = "快手";
  assert.deepEqual(editor.matchedAccountIds, ["ks"]);
  editor.accountPlatformFilter = "all";
  editor.accountStatusFilter = "loggedOut";
  assert.deepEqual(editor.matchedAccountIds, ["ks"]);
  editor.accountStatusFilter = "defaultDraft";
  assert.deepEqual(editor.matchedAccountIds, ["sph"]);
  editor.platformVisible = true;
  editor.watch.accountFilterSignature.call(editor);
  assert.equal(fixture.filterCalls.length, 1);
  assert.deepEqual(fixture.visibleAccountIds(), ["sph"]);
  assert.deepEqual(editor.checkedPlatformIds, ["dy", "sph"]);
  assert.deepEqual(fixture.selected().map((node) => node.id), ["dy", "sph"]);
  assert.equal(editor.accountFilterSummary, "1 / 4 个账号");
  editor.handleCheckAllPlatforms(true);
  assert.deepEqual(editor.checkedPlatformIds, ["dy", "ks", "sph", "sph2"]);
  editor.batchCreativeStatement = "ai_generated";
  editor.applyBatchCreativeStatement();
  assert.ok(["dy", "ks", "sph", "sph2"].every(
    (id) => editor.getPlatformStatement(id) === "ai_generated"
  ));

  editor.setPlatformVideoLinkType("sph", "视频号", "official_article");
  assert.equal(editor.getPlatformAttrSummary(fixture.accounts.sph), "公众号文章 · 待填写");
  editor.setPlatformVideoLinkValue("sph", "视频号", "https://example.test/article");
  assert.equal(editor.getPlatformAttrSummary(fixture.accounts.sph), "公众号文章 · 已填写");

  editor.scheduledPublish = true;
  editor.publishAt = "";
  assert.equal(editor.getPlatformPublishModeLabel(fixture.accounts.sph), "默认存草稿");
  assert.equal(editor.getPlatformPublishModeLabel(fixture.accounts.dy), "定时待设置");
  editor.publishAt = "2090-01-01 10:00:00";
  editor.preferNativeSchedule = true;
  assert.equal(editor.getPlatformPublishModeLabel(fixture.accounts.dy), "平台定时");
  assert.equal(editor.getPlatformPublishModeLabel(fixture.accounts.ks), "软件定时");
  editor.checkedPlatformIds = ["dy", "ks"];
  assert.match(editor.confirmScheduleSummary, /平台\/软件混合定时 · 2090-01-01/);
  editor.checkedPlatformIds = ["sph"];
  assert.equal(editor.confirmScheduleSummary, "存草稿");

  const noAccount = createWizardEditor();
  noAccount.editor.platformVisible = true;
  noAccount.editor.checkedPlatformIds = [];
  noAccount.editor.scheduledPublish = true;
  noAccount.editor.publishAt = "";
  noAccount.editor.onPlatformNext();
  assert.equal(noAccount.messages.at(-1)[1], "请至少选择一个平台");
  assert.equal(noAccount.focus(), 0);

  const fresh = createWizardEditor();
  fresh.editor.metaVisible = true;
  fresh.editor.localFilePath = filePath;
  fresh.editor.form.bt1 = "待发布标题";
  fresh.editor.scheduledPublish = true;
  fresh.editor.publishAt = "";
  fresh.editor.onMetaNext();
  assert.equal(fresh.editor.platformVisible, true);
  assert.equal(fresh.editor.metaVisible, false);
  fresh.editor.onPlatformNext();
  assert.equal(fresh.editor.attrsVisible, false);
  assert.equal(fresh.editor.platformVisible, true);
  assert.match(fresh.messages.at(-1)[1], /请选择定时发布时间/);
  assert.equal(fresh.focus(), 1);
  fresh.editor.publishAt = "2090-01-01 10:00:00";
  fresh.editor.onPlatformNext();
  assert.equal(fresh.editor.attrsVisible, true);
  assert.deepEqual(fresh.editor.expandedAttrIds, []);
  fresh.editor.toggleAttrRow("ks");
  assert.equal(fresh.editor.isAttrExpanded("ks"), true);
  fresh.editor.toggleAttrRow("ks");
  assert.equal(fresh.editor.isAttrExpanded("ks"), false);
  fresh.editor.goBackToPlatform();
  fresh.editor.setPlatformVideoLinkType("sph", "视频号", "official_article");
  fresh.editor.onPlatformNext();
  assert.deepEqual(fresh.editor.expandedAttrIds, ["sph"]);
  fresh.editor.goBackToPlatform();
  fresh.editor.checkedPlatformIds = ["ks"];
  fresh.editor.onPlatformNext();
  assert.deepEqual(fresh.editor.expandedAttrIds, []);

  fresh.editor.accountSearch = "乙组";
  fresh.editor.accountPlatformFilter = "快手";
  fresh.editor.accountStatusFilter = "defaultDraft";
  fresh.editor.expandedAttrIds = ["sph"];
  fresh.editor.platformExtraVisible = false;
  fresh.editor.resetState(filePath, { shortTitle: "六个字的短标题", coverPath: cover });
  assert.equal(fresh.editor.platformExtraVisible, true);
  assert.equal(fresh.editor.accountSearch, "");
  assert.equal(fresh.editor.accountPlatformFilter, "all");
  assert.equal(fresh.editor.accountStatusFilter, "all");
  assert.deepEqual(fresh.editor.expandedAttrIds, []);
  fresh.editor.resetState(filePath);
  assert.equal(fresh.editor.platformExtraVisible, false);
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
  scheduled.form.preferNativeSchedule = false;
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
  wizardLayoutFlow();
  await submissionFlow();
  await directorySubmissionFlow();
  assert.deepEqual(warnings, []);
  console.log("test-video-edit-flow: 编辑与取消、先登记后提交、原生排期、软件定时和目录失败重试通过");
})().catch((error) => { console.error(error); process.exitCode = 1; });
