"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { parseArticleBlocks } = require("../src/shared/articleContent.js");
const { loadPublishForm } = require("./load-publish-form");

const videoFile = path.resolve("canvas-imports", "v1", "video.mp4");
const imageFile = path.resolve("canvas-imports", "图片 (1)", "image.png");
const returnFocus = { isConnected: true, focus() {} };

function createEditor(name) {
  const component = loadPublishForm(name, {
    document: { cookie: "", activeElement: returnFocus },
    localStorage: { getItem: () => null },
    mocks: {
      electron: { nativeImage: {}, ipcRenderer: { send: () => assert.fail("导入不能提交任务") } },
      "@/utils/configUrl": {},
      "@/utils/dataRequest": () => assert.fail("导入不能写入历史"),
      "@/utils/openLoginWindow": () => assert.fail("导入不能打开发布账号窗口"),
      "@/components/ai/AiGenerateButton.vue": {},
    },
  });
  const editor = {
    ...component.data(), ...component.methods,
    $refs: {},
    $nextTick: (callback) => callback(),
    $message: { warning: (text) => { editor.warning = text; } },
  };
  for (const [key, get] of Object.entries(component.computed)) {
    Object.defineProperty(editor, key, { get });
  }
  return editor;
}

const video = createEditor("LocalVideoPublish");
assert.equal(video.applyCanvasImage("video-cover", "https://example.test/cover.png"), false);
assert.equal(video.metaVisible, false);
assert.equal(video.applyCanvasImage("video-cover", imageFile, returnFocus), true);
video.form.bt1 = "先选封面";
video.onFileLineDrop({ dataTransfer: { files: [{ path: videoFile }] } });
assert.equal(video.localFilePath, videoFile);
assert.equal(video.form.coverPath, imageFile);
assert.equal(video.form.bt1, "先选封面");
assert.equal(video.openCanvasAsset({ filePath: imageFile }), false);
assert.equal(video.openCanvasAsset({ filePath: videoFile, coverPath: "blob:cover" }), false);
assert.equal(video.form.bt1, "先选封面");
video.republishContext = { records: [{ id: "旧任务" }] };
video.scheduledPublish = true;
video.checkedPlatformIds = ["旧目标"];
assert.equal(video.openCanvasAsset({
  kind: "video", filePath: videoFile, title: "画布标题", description: "简介",
  tags: ["#视频", "视频", "拍摄"], publishAt: "2099-01-01 00:00:00", account: "素材账号",
}), true);
assert.equal(video.metaVisible, true);
assert.equal(video.form.title, "画布标题");
assert.equal(video.form.bt1, "画布标题");
assert.equal(video.form.coverPath, "");
assert.equal(video.republishContext, null);
assert.deepEqual(video.checkedPlatformIds, []);
assert.equal(video.scheduledPublish, false);
assert.equal(video.publishAt, "");
assert.equal(video.applyCanvasImage("video-cover", imageFile), true);
video.form.bt1 = "编辑后";
const { data } = video.buildVideoPayload();
assert.equal(data.title, "编辑后");
assert.equal(data.description, "简介");
assert.equal(data.coverPath, imageFile);
assert.deepEqual(data.tags, ["视频", "拍摄"]);
video.onMetaNext();
assert.equal(video.platformVisible, true);
assert.equal(video.applyCanvasImage("video-cover", imageFile), false);
video.platformVisible = false;
video.handleStepClose();
video.open();
assert.equal(video.form.coverPath, "");
assert.equal(video.localFilePath, "");

const article = createEditor("LocalArticlePublish");
const markdown = {
  kind: "text", platform: "掘金", textFormat: "markdown", title: "素材标题",
  content: "## 小节\n\n**正文**\n\n- 段落", summary: "摘要", tags: ["写作"],
};
assert.equal(article.openCanvasArticle(markdown), true);
assert.equal(article.applyCanvasImage("article-cover", imageFile), true);
assert.equal(article.applyCanvasImage("article-inline", imageFile), false);
const original = article.buildArticlePayload();
assert.deepEqual(original.data, {
  title: markdown.title, content: markdown.content, coverPath: imageFile,
  category: "前端", summary: "摘要", tags: "写作", articleFilePath: "",
});
for (const [fields, message] of [
  [{ content: "  " }, /正文为空/],
  [{ textFormat: "html" }, /纯文本或 Markdown/],
  [{ richText: true }, /纯文本或 Markdown/],
  [{ content: `![图](<${imageFile}>)` }, /本地图片/],
  [{ content: "![图](../other.png)" }, /本地图片/],
  [{ platform: "百家号", content: "![图](https://example.test/p.png)" }, /本地插图/],
  [{ platform: "头条" }, /头条只支持/],
  [{ coverPath: "https://example.test/p.png" }, /本地封面/],
]) {
  assert.equal(article.openCanvasArticle({ ...markdown, ...fields }), false);
  assert.match(article.warning, message);
  assert.deepEqual(article.buildArticlePayload(), original, "失败须保留已编辑内容");
}

assert.equal(article.openCanvasArticle({
  kind: "text", textFormat: "plain", platform: "百家号", title: "纯文本", content: "首段\n尾段",
}), true);
assert.equal(article.coverPath, "");
assert.deepEqual(article.tags, []);
article.$refs.contentInput = { $el: { querySelector: () => ({ selectionStart: 2, selectionEnd: 2 }) } };
assert.equal(article.applyCanvasImage("article-inline", imageFile), true);
const blocks = parseArticleBlocks(article.buildArticlePayload().data.content);
assert.deepEqual(blocks.map((block) => block.text || block.resolvedPath), ["首段", imageFile, "尾段"]);
article.onMetaNext();
assert.equal(article.platformVisible, true);
assert.deepEqual(article.selectedAccounts, []);
article.platformVisible = false;
article.handleClose();
assert.equal(article.applyCanvasImage("article-inline", imageFile), true);
assert.equal(article.articlePlatform, "百家号");
assert.equal(parseArticleBlocks(article.form.content)[0].resolvedPath, imageFile);
article.metaVisible = false;
article.handleClose();
assert.equal(article.applyCanvasImage("article-cover", imageFile), true);
assert.equal(article.articlePlatform, "掘金");
assert.equal(article.form.content, "");
assert.equal(article.coverPath, imageFile);
for (const ext of ["docx", "pdf", "txt"]) {
  const file = path.resolve(`本地文档.${ext}`);
  assert.equal(article.openCanvasArticle({ platform: "头条", articleFilePath: file }), true);
  assert.equal(article.buildArticlePayload().data.articleFilePath, file);
  assert.equal(article.buildArticlePayload().data.content, "");
  assert.equal(article.applyCanvasImage("article-cover", imageFile), false);
}
assert.equal(article.openCanvasArticle({ platform: "头条", articleFilePath: path.resolve("文档.md") }), false);
console.log("test-canvas-publish-prefill 通过，覆盖视频、文本、封面、正文插图、头条文档和取消重开");
