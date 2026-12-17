"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const babel = require("@babel/core");
const identity = require("../src/shared/accountIdentity.js");
const selection = require("../src/shared/publishAccountSelection.js");
const { normalizeVideoRecordMetadata } = require("../src/shared/videoMetadata.js");

// 从真实组件执行账号树映射和历史重发入口，文件选择、账号状态和表单打开均在本地模拟。
function methodsOf(file, names) {
  const vue = fs.readFileSync(path.resolve(__dirname, "../src/renderer", file), "utf8");
  const source = vue.match(/<script>([\s\S]*?)<\/script>/)[1];
  const ast = babel.parseSync(source, { configFile: false, babelrc: false });
  const component = ast.program.body.find((part) => part.type === "ExportDefaultDeclaration");
  const methods = component.declaration.properties.find((prop) => prop.key.name === "methods");
  const selected = methods.value.properties.filter((item) => names.includes(item.key.name));
  const script = selected.map((item) => source.slice(item.start, item.end)).join(",\n");
  return vm.runInNewContext(`({${script}})`, {
    ...identity,
    ...selection,
    normalizeVideoRecordMetadata,
    getAccountProxyDisplay: () => "",
    isAccountProxyEnabled: () => false,
    isAccountLoginFlagSet: () => false,
    document: { cookie: "" },
    ipcRenderer: { invoke: async (channel) => {
      assert.equal(channel, "fs:existsSync");
      return true;
    } },
  });
}

async function checkForm(textType, pt, component) {
  const shared = { accountKey: "共享号", pt, url: "local" };
  const primary = { ...shared, id: "a", group: "甲组", phone: "甲组-共享号" };
  const alias = { ...shared, id: "b", group: "乙组", phone: "乙组-共享号" };
  const legacy = { id: "old", phone: "甲组-旧号", pt, url: "local" };
  const raw = {
    甲组: { children: [{ meta: primary }, { meta: legacy }] },
    乙组: { children: [{ meta: alias }] },
  };
  const form = methodsOf(`components/${component}.vue`, [
    "formatAccountTree", "resolveRepublishCheckedKeys", "findRepublishRecord", "onTreeCheck",
    "handleCheckAllPlatforms",
  ]);
  form.articlePlatform = pt;
  form.treeData = form.formatAccountTree(raw);
  const leaves = form.treeData.flatMap((group) => group.children);
  const partition = `persist:共享号${pt}`;
  assert.equal(leaves[0].partition, partition);
  assert.equal(leaves[1].partition, `persist:甲组${pt}`);

  const manager = methodsOf("views/videoManager/index.vue", ["handleRepublish", "openHistoryEditor", "isPublishFailed"]);
  manager.$confirm = async () => { throw "cancel"; }; // 沿用原视频
  const ref = textType === "article" ? "articlePublishRef" : "localPublishRef";
  manager.$refs = { [ref]: { openRepublish(payload) {
    form.republishContext = payload;
    return true;
  } } };
  await manager.handleRepublish({ textType, showAlltype: [
    { ...primary, partition, id: "success", publishStatus: "success", filePath: "A.mp4" },
    { ...alias, partition, id: "retry", publishStatus: "failed", filePath: "A.mp4" },
  ] });
  const failed = form.republishContext.failedTargets;
  assert.deepEqual(form.resolveRepublishCheckedKeys(failed), ["b"]);
  assert.equal(form.findRepublishRecord(pt, primary).id, "retry");
  assert.equal(form.findRepublishRecord(pt, legacy), null);
  assert.equal(form.findRepublishRecord("其他平台", primary), null);
  assert.deepEqual(form.resolveRepublishCheckedKeys([{ ...alias, group: "改名前" }]), ["a"]);
  assert.deepEqual(form.resolveRepublishCheckedKeys([{ pt, phone: "甲组-旧备注" }]), ["old"]);
  assert.deepEqual(form.resolveRepublishCheckedKeys([{ pt, partition: `甲组-备注${pt}` }]), ["old"]);
  assert.deepEqual(form.resolveRepublishCheckedKeys([{ ...primary, partition: `persist:另一号${pt}` }]), []);

  let checked = leaves;
  form.$refs = { tree: {
    getCheckedNodes: () => checked,
    setCheckedKeys(ids) { checked = leaves.filter((node) => ids.includes(node.id)); },
  } };
  form.initPlatformStatementsForLeaves = () => {};
  form.getAllPlatformLeafNodes = () => leaves;
  form.onTreeCheck(form.treeData[1]);
  assert.deepEqual(Array.from(checked, (node) => node.id), ["old", "b"]);
  if (textType === "local") {
    assert.equal(form.checkAllPlatforms, true);
    form.checkedPlatformNodes = [leaves[2]];
    form.handleCheckAllPlatforms(true);
    assert.deepEqual(Array.from(checked, (node) => node.id), ["old", "b"]);
    form.handleCheckAllPlatforms(false);
    assert.equal(checked.length, 0);
  }
  checked = leaves;
  form.onTreeCheck(leaves[0]);
  assert.deepEqual(Array.from(checked, (node) => node.id), ["a", "old"]);
}

async function checkArticlePlatformScoping() {
  const manager = methodsOf("views/videoManager/index.vue", [
    "openHistoryEditor",
    "isPublishFailed",
  ]);
  let captured = null;
  manager.$message = { warning() {}, info() {} };
  manager.$refs = {
    articlePublishRef: {
      openRepublish(payload) {
        captured = payload;
        return true;
      },
    },
  };
  const row = {
    textType: "article",
    showAlltype: [
      {
        id: "juejin",
        pt: "掘金",
        textType: "article",
        group: "甲组",
        accountKey: "juejin-a",
        phone: "甲组-juejin-a",
        publishStatus: "success",
      },
      {
        id: "baijia-failed",
        pt: "百家号",
        textType: "article",
        group: "甲组",
        accountKey: "baijia-a",
        phone: "甲组-baijia-a",
        publishStatus: "failed",
        publishFailCount: 1,
      },
      {
        id: "baijia-ok",
        pt: "百家号",
        textType: "article",
        group: "乙组",
        accountKey: "baijia-b",
        phone: "乙组-baijia-b",
        publishStatus: "success",
      },
    ],
  };
  assert.equal(
    await manager.openHistoryEditor(row, {}, { platform: "百家号" }),
    true
  );
  assert.equal(captured.sample.id, "baijia-failed");
  assert.deepEqual(
    captured.records.map((item) => item.id),
    ["baijia-failed", "baijia-ok"],
    "指定平台重发时不能混入其他平台的样本和记录"
  );
  assert.deepEqual(
    captured.failedTargets.map((item) => item.id),
    ["baijia-failed"],
    "应只预选当前平台的失败账号"
  );
}

async function checkDrawerRepublishFocus() {
  const manager = methodsOf("views/videoManager/index.vue", [
    "republishSelectedTask",
    "republishSelectedTaskFromDetail",
  ]);
  const taskButton = { isConnected: true };
  const drawerButton = { isConnected: true };
  let captured = null;
  let closeWithoutFocusRestore = 0;
  manager.selectedTask = { key: "task-a", row: { textType: "article" } };
  manager.$refs = {
    taskList: {
      taskButton(key) {
        return key === "task-a" ? taskButton : null;
      },
    },
    taskDrawer: {
      closeWithoutFocusRestore() {
        closeWithoutFocusRestore += 1;
        manager.taskDrawerVisible = false;
      },
    },
  };
  manager.handleRepublish = async (row, returnFocus, options) => {
    captured = { row, returnFocus, options };
    return true;
  };
  manager.taskDrawerVisible = true;
  manager.skipDrawerFocusRestore = false;

  assert.equal(
    await manager.republishSelectedTaskFromDetail({
      detail: { pt: "百家号" },
      returnFocus: drawerButton,
    }),
    true
  );
  assert.equal(captured.returnFocus, drawerButton, "取消时应回到抽屉按钮");
  assert.equal(
    captured.options.editorReturnFocus,
    taskButton,
    "发布弹窗关闭后应回到仍存在于列表中的任务按钮"
  );
  assert.equal(captured.options.platform, "百家号");
  assert.equal(manager.taskDrawerVisible, false);
  assert.equal(closeWithoutFocusRestore, 1);
  assert.equal(
    manager.skipDrawerFocusRestore,
    true,
    "重发成功关闭抽屉时不能让抽屉动画抢走发布弹窗焦点"
  );
  const drawer = methodsOf(
    "views/videoManager/components/PublishTaskDrawer.vue",
    ["closeWithoutFocusRestore"]
  );
  drawer.$refs = { drawer: { prevActiveElement: drawerButton } };
  Object.defineProperty(drawer, "internalVisible", {
    configurable: true,
    set(value) {
      this.closedBySetter = value;
    },
  });
  drawer.closeWithoutFocusRestore();
  assert.equal(
    drawer.$refs.drawer.prevActiveElement,
    null,
    "关闭重发抽屉时应清除 Element UI 的旧焦点目标"
  );
  assert.equal(drawer.closedBySetter, false);
}

(async () => {
  await checkForm("local", "抖音", "LocalVideoPublish");
  await checkForm("article", "掘金", "LocalArticlePublish");
  await checkArticlePlatformScoping();
  await checkDrawerRepublishFocus();
  console.log("test-publish-account-selection: 视频与文章的历史重发、跨平台范围、焦点回收及旧账号选择通过");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
