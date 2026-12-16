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

(async () => {
  await checkForm("local", "抖音", "LocalVideoPublish");
  await checkForm("article", "掘金", "LocalArticlePublish");
  console.log("test-publish-account-selection: 视频与文章的历史重发、旧账号和跨组选择通过");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
