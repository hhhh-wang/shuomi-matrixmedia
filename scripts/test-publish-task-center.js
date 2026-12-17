"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildSync } = require("esbuild");
const compiler = require("vue-template-compiler");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "test/.cache");
fs.mkdirSync(outDir, { recursive: true });
const outfile = path.join(outDir, "publishTaskCenter.cjs");
buildSync({
  entryPoints: [path.join(root, "src/renderer/views/videoManager/publishTaskUtils.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile,
});

const {
  buildPublishTasks,
  collectPublishTaskDeleteItems,
  collectPublishTaskOptions,
  dateRangeStart,
  filterPublishTasks,
  findPublishTaskByRecord,
  publishStatusGroup,
  sortPublishTasks,
  summarizePublishDeleteResults,
  summarizePublishTasks,
  TASK_DATE_RANGES,
  taskToExportGroups,
} = require(outfile);

function detail(file, status, overrides = {}) {
  const title = overrides.title || file.replace(".mp4", "");
  return {
    textType: overrides.textType || "local",
    pt: "抖音",
    group: "甲组",
    accountKey: "甲组",
    accountName: "账号A",
    phone: "甲组-账号A",
    bt: title,
    title,
    textOtherName: title,
    selectedFile: file,
    publishStatus: status,
    lastPublishAt: 100,
    ...overrides,
  };
}

function row(file, status, overrides = {}) {
  const value = detail(file, status, overrides);
  return { ...value, showAlltype: [value] };
}

const records = {
  "2026-12-17": [
    row("one.mp4", "success", { id: "r1", lastPublishAt: 100 }),
    row("one.mp4", "failed", {
      id: "r2",
      pt: "快手",
      accountName: "账号B",
      phone: "甲组-账号B",
      lastPublishAt: 200,
      lastPublishMessage: "快手发布失败",
    }),
    row("two.mp4", "draft_unverified", {
      id: "r3",
      title: "视频二",
      lastPublishAt: 300,
    }),
  ],
  "2026-12-16": [
    row("one.mp4", "success", { id: "r4", lastPublishAt: 400 }),
  ],
  "2026-12-15": [
    row("article.md", "success", {
      id: "r5",
      textType: "article",
      title: "文章一",
      bt: "文章一",
      bookName: "文章一",
      content: "完整正文",
      lastPublishAt: 500,
    }),
  ],
};
const originalSnapshot = JSON.stringify(records);
const tasks = buildPublishTasks(records);

assert.equal(tasks.length, 4, "同一内容跨平台合并，不同日期与内容不误合并");
assert.equal(JSON.stringify(records), originalSnapshot, "构建任务不能修改原记录");
const combined = tasks.find((task) => task.date === "2026-12-17" && task.title === "one");
assert.ok(combined, "应存在跨平台合并任务");
assert.equal(combined.recordCount, 2);
assert.equal(combined.accountCount, 2);
assert.equal(combined.statusGroup, "attention", "混合状态优先进入待处理");
assert.equal(combined.statusLabel, "待处理");
assert.deepEqual(combined.details.map((item) => item.id), ["r1", "r2"]);
assert.deepEqual(combined.detailViews.map((item) => item.statusGroup), [
  "attention",
  "completed",
]);
assert.equal(
  buildPublishTasks(JSON.parse(originalSnapshot))[0].key,
  tasks[0].key,
  "任务 key 应稳定"
);

const videoGrouping = buildPublishTasks({
  "2026-12-17": [
    row("same.mp4", "success", {
      id: "v1",
      bt: "标题甲",
      bookName: "文件名甲",
      filePath: "C:\\旧目录\\same.mp4",
    }),
    row("same.mp4", "failed", {
      id: "v2",
      pt: "快手",
      accountName: "账号B",
      phone: "甲组-账号B",
      bt: "标题乙",
      bookName: "文件名乙",
      filePath: "D:\\新目录\\same.mp4",
    }),
  ],
});
assert.equal(
  videoGrouping.length,
  1,
  "视频任务只按标题标识、文件名、日期和类型聚合，不因展示字段或本地路径变化拆开"
);
assert.equal(videoGrouping[0].recordCount, 2);

const articleGrouping = buildPublishTasks({
  "2026-12-17": [
    row("article.md", "success", {
      id: "a1",
      textType: "article",
      pt: "掘金",
      bt: "同一篇文章",
      bookName: "同一篇文章",
      textOtherName: "同一篇文章",
      content: "相同正文",
    }),
    row("article.md", "failed", {
      id: "a2",
      textType: "article",
      pt: "百家号",
      accountName: "账号B",
      phone: "甲组-账号B",
      bt: "同一篇文章",
      bookName: "同一篇文章",
      textOtherName: "同一篇文章",
      content: "相同正文",
    }),
    row("article.md", "success", {
      id: "a3",
      textType: "article",
      pt: "掘金",
      accountName: "账号C",
      phone: "甲组-账号C",
      bt: "同一篇文章",
      bookName: "同一篇文章",
      textOtherName: "同一篇文章",
      content: "不同正文",
    }),
  ],
});
const sameArticle = articleGrouping.find((task) => task.recordCount === 2);
assert.ok(sameArticle, "同一篇文章跨平台应合并为一个任务");
assert.equal(sameArticle.platforms.length, 2);
assert.ok(sameArticle.platforms.includes("掘金"));
assert.ok(sameArticle.platforms.includes("百家号"));
assert.equal(articleGrouping.length, 2, "正文不同的文章不能误合并");

const documentGrouping = buildPublishTasks({
  "2026-12-17": [
    row("same-doc.docx", "success", {
      id: "d1",
      textType: "article",
      pt: "掘金",
      bt: "自定义标题",
      bookName: "自定义标题",
      textOtherName: "自定义标题",
      selectedFile: "same-doc.docx",
      articleFilePath: "C:\\docs\\same-doc.docx",
      content: "",
      category: "前端",
    }),
    row("same-doc.docx", "failed", {
      id: "d2",
      textType: "article",
      pt: "头条",
      accountName: "账号B",
      phone: "甲组-账号B",
      bt: "same-doc",
      bookName: "same-doc",
      textOtherName: "same-doc",
      selectedFile: "same-doc.docx",
      articleFilePath: "C:/docs/same-doc.docx",
      content: "",
      coverPath: "",
      category: "",
      tags: "",
      summary: "",
    }),
  ],
});
assert.equal(
  documentGrouping.length,
  1,
  "同一文档发布到头条和其他平台时应按文档路径合并"
);
assert.equal(documentGrouping[0].recordCount, 2);
assert.deepEqual(
  documentGrouping[0].detailViews.map((item) => item.pt).sort(),
  ["掘金", "头条"].sort()
);

const typedContentGrouping = buildPublishTasks({
  "2026-12-17": [
    row("same-doc.docx", "success", {
      id: "t1",
      textType: "article",
      pt: "掘金",
      articleFilePath: "C:\\docs\\same-doc.docx",
      content: "手动正文一",
    }),
    row("same-doc.docx", "success", {
      id: "t2",
      textType: "article",
      pt: "百家号",
      accountName: "账号B",
      phone: "甲组-账号B",
      articleFilePath: "C:\\docs\\same-doc.docx",
      content: "手动正文二",
    }),
  ],
});
assert.equal(
  typedContentGrouping.length,
  2,
  "同路径但使用不同手动正文时不能误合并"
);

for (const status of [
  "failed",
  "fail",
  "abnormal",
  "publish_abnormal",
  "login_required",
  "draft_unverified",
  "needs_attention",
  "expired",
]) {
  assert.equal(publishStatusGroup({ publishStatus: status }), "attention", status);
}
for (const status of ["publishing", "drafting", "queued", "submitted", "running"]) {
  assert.equal(publishStatusGroup({ publishStatus: status }), "running", status);
}
for (const status of ["scheduled", "native_scheduled"]) {
  assert.equal(publishStatusGroup({ publishStatus: status }), "scheduled", status);
}
for (const status of ["success", "draft", "skipped"]) {
  assert.equal(publishStatusGroup({ publishStatus: status }), "completed", status);
}

const scheduleRecords = {
  "2026-12-18": [
    row("late.mp4", "scheduled", {
      id: "s1",
      scheduledPublishAt: 3000,
      scheduledPublishAtText: "2026-12-18 20:00",
    }),
    row("early.mp4", "scheduled", {
      id: "s2",
      scheduledPublishAt: 1000,
      scheduledPublishAtText: "2026-12-18 08:00",
    }),
    row("native.mp4", "native_scheduled", {
      id: "s3",
      scheduleMode: "native",
      nativeScheduleAt: "2026-12-20 09:30",
    }),
  ],
};
const scheduled = buildPublishTasks(scheduleRecords);
assert.equal(scheduled.find((task) => task.title === "native").schedule.mode, "native");
assert.equal(
  scheduled.find((task) => task.title === "native").schedule.text,
  "2026-12-20 09:30"
);
assert.equal(
  sortPublishTasks(scheduled, "scheduled")[0].title,
  "early",
  "定时任务应按计划时间升序"
);

const filtered = filterPublishTasks(tasks, {
  contentType: "local",
  platform: "快手",
  group: "甲组",
  keyword: "账号b",
  dateFrom: "2026-12-17",
});
assert.deepEqual(filtered.map((task) => task.key), [combined.key]);
const withoutStatus = filterPublishTasks(tasks, {
  contentType: "local",
  platform: "抖音",
  keyword: "one",
  dateFrom: "2026-12-16",
});
const counts = summarizePublishTasks(withoutStatus);
assert.equal(counts.total, 2);
assert.equal(counts.attention, 1);
assert.equal(counts.completed, 1);
assert.equal(
  filterPublishTasks(withoutStatus, { statusGroup: "attention" }).length,
  counts.attention,
  "状态数量应与筛选后的实际任务数一致"
);
assert.deepEqual(
  collectPublishTaskOptions(tasks),
  { platformOptions: ["抖音", "快手"], groupOptions: ["甲组"] },
  "筛选项应去重并保持中文排序"
);

assert.equal(findPublishTaskByRecord(tasks, "r4", "2026-12-16").date, "2026-12-16");
assert.equal(findPublishTaskByRecord(tasks, "r4", "2026-12-17"), null);
const exported = taskToExportGroups([combined]);
assert.deepEqual(Object.keys(exported), ["2026-12-17"]);
assert.equal(exported["2026-12-17"][0].showAlltype.length, 2, "导出应保留全部平台明细");

const deleteItems = collectPublishTaskDeleteItems({
  date: "2026-12-17",
  details: [
    { id: "r1", date: "2026-12-17" },
    { id: "r1", date: "2026-12-17" },
    { id: "r2", date: "2026-12-16" },
  ],
});
assert.deepEqual(
  deleteItems,
  [
    { id: "r1", date: "2026-12-17" },
    { id: "r2", date: "2026-12-16" },
  ],
  "删除任务应去重收集跨日期平台记录"
);
assert.deepEqual(
  summarizePublishDeleteResults([
    { success: true },
    { success: false, message: "未找到记录" },
  ]),
  {
    total: 2,
    deleted: 1,
    failed: 1,
    message: "未找到记录",
  },
  "部分删除失败不能被提示为全部成功"
);

const localNow = new Date(2026, 11, 17, 12, 0, 0);
assert.equal(dateRangeStart("today", localNow), "2026-12-17");
assert.equal(dateRangeStart("7d", localNow), "2026-12-11");
assert.equal(dateRangeStart("all", localNow), "");
assert.equal(
  TASK_DATE_RANGES.some((item) => item.value === "30d"),
  false,
  "页面只加载最近 10 天，不应展示无法覆盖的近 30 天筛选"
);

for (const file of [
  "src/renderer/views/videoManager/index.vue",
  "src/renderer/views/videoManager/components/PublishTaskList.vue",
  "src/renderer/views/videoManager/components/PublishTaskDrawer.vue",
]) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  const component = compiler.parseComponent(source);
  assert.ok(component.template, `${file} 缺少模板`);
  const result = compiler.compile(component.template.content);
  assert.deepEqual(result.errors, [], `${file} 模板应编译通过`);
}

const drawerSource = fs.readFileSync(
  path.join(
    root,
    "src/renderer/views/videoManager/components/PublishTaskDrawer.vue"
  ),
  "utf8"
);
assert.match(
  drawerSource,
  /multiPlatformArticle\s*&&\s*detail\.canRepublish/,
  "跨平台文章应在明细内分别重发"
);
assert.match(
  drawerSource,
  /task\.canRepublish\s*&&\s*!multiPlatformArticle/,
  "跨平台文章不应使用任务级重发覆盖其他平台"
);
assert.match(
  drawerSource,
  /closeWithoutFocusRestore\(\)[\s\S]*drawer\.prevActiveElement\s*=\s*null/,
  "重发关闭抽屉前应清除 Element UI 的焦点恢复目标"
);

const managerSource = fs.readFileSync(
  path.join(root, "src/renderer/views/videoManager/index.vue"),
  "utf8"
);
assert.match(
  managerSource,
  /["']\$route\.query\.recordId["']\s*\(\)\s*\{\s*this\.focusActivityRecord\(\);/,
  "已在发布管理页时应监听活动中心深链参数"
);

assert.ok(
  drawerSource.includes(".el-drawer.rtl.publish-task-drawer") &&
    drawerSource.includes("top: $titleBarHeight") &&
    drawerSource.includes("height: calc(100% - #{$titleBarHeight})"),
  "抽屉应避让固定标题栏且不覆盖窗口控制区"
);

console.log("test-publish-task-center: 全部断言通过");
