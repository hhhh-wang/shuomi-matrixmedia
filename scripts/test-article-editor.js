"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { loadPublishForm } = require("./load-publish-form");

const account = { id: "a", group: "甲组", pt: "掘金", accountKey: "投稿号", url: "local" };
const other = { ...account, id: "b", accountKey: "备选号" };
const raw = { 甲组: { children: [{ meta: account }, { meta: other }] } };
const writes = [];
const sent = [];
const messages = [];
const ipcRenderer = { send: (...args) => sent.push(args), invoke: async () => undefined };
const component = loadPublishForm("LocalArticlePublish", {
  document: { cookie: "", activeElement: { focus() {} } },
  localStorage: { getItem: () => JSON.stringify(raw) },
  mocks: {
    electron: { ipcRenderer },
    "@/utils/configUrl": { 掘金: { articleUpload: "local", useragent: "test" } },
    "@/utils/openLoginWindow": () => assert.fail("不应打开登录窗口"),
    "@/utils/accountLoginFlag": { isAccountLoginFlagSet: () => false },
    "@/components/ai/AiGenerateButton.vue": {},
    "@/utils/dataRequest": async (request) => {
      writes.push(request);
      if (request.item.accountKey === other.accountKey) return { success: false };
      return { success: true, data: [{ ...request.item, id: request.item.id || `article-${writes.length}` }] };
    },
  },
});

let checked = [];
const tree = {
  $el: { querySelector: () => null },
  setCheckedKeys(ids) {
    checked = editor.treeData.flatMap((group) => group.children).filter((item) => ids.includes(item.id));
  },
  getCheckedNodes: () => checked,
};
const message = (text) => messages.push(text);
const editor = {
  ...component.data(),
  ...component.methods,
  $message: { warning: message, error: message, success: message },
  $refs: { tree },
  $emit() {},
  $nextTick: (callback) => callback(),
};
for (const [name, get] of Object.entries(component.computed)) Object.defineProperty(editor, name, { get });

function cancel() {
  editor.platformVisible = false;
  editor.metaVisible = false;
  editor.handleClose();
}

async function run() {
  const coverPath = path.resolve("样本 封面.png");
  const articleFilePath = path.resolve("稿件.md");
  const sample = { ...account, bt: "历史标题", content: "# 原文", bq: "旧标签", coverPath, articleFilePath };
  editor.openRepublish({ sample, records: [sample], failedTargets: [account] });
  assert.deepEqual(checked.map((item) => item.id), [account.id]);
  editor.backToEditor();
  assert.equal(editor.form.title, sample.bt);
  editor.onMetaNext();
  assert.deepEqual(checked.map((item) => item.id), [account.id]);
  cancel();
  editor.open();
  assert.equal(editor.republishContext, null);
  assert.equal(editor.coverPath, "");
  assert.equal(editor.articleFilePath, "");
  assert.deepEqual(editor.tags, ["前端", "Electron"]);
  assert.equal(editor.selectedAccounts.length, 0);
  editor.onMetaNext();
  assert.equal(editor.metaVisible, true);
  assert.match(messages.at(-1), /标题/);

  editor.replaceArticleFile(articleFilePath);
  editor.replaceArticleFile(path.resolve("替换.txt"));
  assert.equal(editor.form.title, "替换");
  editor.form.title = "手填标题";
  editor.replaceArticleFile(articleFilePath);
  await editor.selectArticleFile();
  assert.equal(editor.form.title, "手填标题");
  assert.equal(editor.articleFilePath, articleFilePath);
  let finish;
  ipcRenderer.invoke = () => new Promise((resolve) => { finish = resolve; });
  const pending = editor.selectCoverImage();
  cancel();
  editor.open();
  finish(coverPath);
  await pending;
  assert.equal(editor.coverPath, "");
  cancel();

  editor.openRepublish({ sample, failedTargets: [account] });
  const payload = { platform: "百家号", title: "样本", content: "正文", tags: ["桌面"], summary: "摘要", coverPath };
  assert.equal(editor.openCanvasArticle({ ...payload, publishAt: "旧排期", saveAsDraft: true }), true);
  assert.equal(editor.republishContext, null);
  assert.equal(editor.publishAt, "");
  assert.equal(editor.saveAsDraft, false);
  assert.equal(editor.selectedAccounts.length, 0);
  assert.equal(editor.openCanvasArticle({ ...payload, platform: "头条" }), false);
  assert.equal(editor.form.content, "正文");
  await editor.insertBodyImage(coverPath);
  assert.ok(editor.form.content.includes(`![图片](<${coverPath}>)`));
  editor.articleFilePath = path.resolve("样本.pdf");
  editor.onMetaNext();
  assert.match(messages.at(-1), /清空正文框/);
  assert.equal(editor.metaVisible, true);
  editor.articlePlatform = "头条";
  editor.onArticlePlatformChange();
  editor.onMetaNext();
  assert.match(messages.at(-1), /文档/);
  const file = path.resolve("文章.txt");
  ipcRenderer.invoke = async () => file;
  await editor.selectArticleFile();
  assert.deepEqual(editor.buildArticlePayload().data, {
    title: "文章.txt", content: "", articleFilePath: file, coverPath: "", category: "", tags: "", summary: "",
  });
  editor.onMetaNext();
  await editor.handleBatchPublish();
  assert.equal(editor.platformVisible, true);
  assert.equal(writes.length, 0);
  assert.equal(sent.length, 0);
  cancel();

  editor.openCanvasArticle({ ...payload, platform: "掘金" });
  assert.deepEqual(editor.buildArticlePayload().data, {
    title: "样本", content: "正文", articleFilePath: "", coverPath, category: "前端", tags: "桌面", summary: "摘要",
  });
  editor.scheduledPublish = true;
  editor.publishAt = "2099-01-01 00:00:00";
  editor.onMetaNext();
  tree.setCheckedKeys([account.id, other.id]);
  editor.onTreeCheck(editor.treeData[0]);
  await Promise.all([editor.handleBatchPublish(), editor.handleBatchPublish()]);
  assert.equal(writes.length, 2);
  assert.deepEqual(sent, [["scheduledPublish:refresh"]]);
  assert.deepEqual(checked.map((item) => item.id), [other.id]);
  assert.equal(editor.platformVisible, true);
  console.log("文章表单通过：重发、新建、文件替换、预填、切换平台、校验与重复提交");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
