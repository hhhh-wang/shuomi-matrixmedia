"use strict";

// 以隔离目录和本地采集结果贯穿渲染层、统计 IPC、磁盘与 CLI。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { transformSync } = require("esbuild");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mm-stats-identity-"));
const handlers = new Map();
const electron = {
  app: { getPath: (key) => path.join(root, key) },
  ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
  ipcRenderer: {
    invoke: (name, args) => handlers.get(name)({ sender: { send() {} } }, args),
  },
};
require.cache[require.resolve("electron")] = { loaded: true, exports: electron };

const platform = "抖音";
const legacy = { phone: "甲组-旧号", pt: platform, id: "old" };
const shared = { phone: "甲组-共享号", group: "甲组", pt: platform, accountKey: "共享号", id: "a" };
const alias = { ...shared, group: "乙组", phone: "乙组-共享号", id: "b" };
const records = [legacy, shared, alias];
const tree = {
  甲组: { children: [{ meta: legacy }, { meta: shared }] },
  乙组: { children: [{ meta: alias }] },
};
const localStorage = { getItem: () => JSON.stringify(tree) };

function loadModule(file, mocks = {}) {
  const content = fs.readFileSync(file, "utf8");
  const source = file.endsWith(".vue") ? content.match(/<script>([\s\S]*?)<\/script>/)[1] : content;
  const { code } = transformSync(source, { format: "cjs" });
  const mod = { exports: {} };
  const localRequire = createRequire(file);
  const load = (name) => mocks[name] || localRequire(name);
  new Function("require", "module", "localStorage", code)(load, mod, localStorage);
  return mod.exports;
}

const store = require("../src/main/services/dataStats/store.js");
const { resolveStatsAccount } = require("../src/main/services/dataStats/identity.js");
const api = loadModule(require.resolve("../src/renderer/utils/statsApi.js"));
const calls = [];
const collector = require("../src/main/services/dataStats/collector.js");
collector.collectAccount = async ({ partition }) => {
  calls.push(partition);
  const fans = partition === "persist:共享号抖音" ? 40 : 10;
  return { overview: { fans }, works: [{ workId: String(fans), title: `作品${fans}` }], fansHistory: [] };
};
const { registerDataStatsIpc } = require("../src/main/services/dataStats/index.js");
registerDataStatsIpc();

function checkGroupRows(accounts) {
  const routers = Object.entries(tree).map(([group, { children }]) => ({
    path: `/data-stats/group/${group}`,
    meta: { phone: group },
    children: children.map(({ meta }, index) => ({
      meta, path: index ? `${platform}-${meta.accountKey}` : platform,
    })),
  }));
  const component = loadModule(require.resolve("../src/renderer/views/dataStats/components/GroupStatsTable.vue"), {
    "../ptIcons": { PT_ICONS: {} },
    "@/store/permission": { usePermissionStore: () => ({ routers }) },
  }).default;
  const rows = component.computed.rows.call({
    accounts,
    ...component.data(),
    platformFilter: "",
  });
  assert.deepEqual(rows.map((row) => row.group), ["甲组", "乙组"]);
  assert.deepEqual(rows.map((row) => row.fans), [50, 40]);
  assert.deepEqual(rows[0].children.map((row) => row.fans), [10, 40]);
  assert.deepEqual(rows[1].children.map((row) => row.fans), [40]);
  assert.equal(rows[0].children[1].path, "/data-stats/group/甲组/抖音-共享号");
  assert.equal(rows[1].children[0].path, "/data-stats/group/乙组/抖音");
  const filteredRows = component.computed.rows.call({
    accounts,
    ...component.data(),
    platformFilter: "视频号",
  });
  assert.equal(filteredRows.length, 0, "平台筛选应排除不匹配的平台账号");
}

async function checkHttp(phone) {
  const express = require("express");
  const app = express();
  app.use(express.json(), require("../src/main/server/routes/index.js"));
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.on("error", reject);
  });
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const headers = { origin, "content-type": "application/json" };
    const params = new URLSearchParams({ phone, pt: "dy", title: "旧作品" });
    const response = await fetch(`${origin}/stats?${params}`, { headers });
    assert.equal((await response.json()).latest.fans, 40);
    const work = await fetch(`${origin}/stats/work?${params}`, { headers });
    assert.equal((await work.json()).work.workId, "before");
    const sync = await fetch(`${origin}/stats/sync`, {
      method: "POST", headers, body: JSON.stringify({ phone: "甲组", pt: "dy" }),
    });
    assert.equal(sync.status, 400);
  } finally {
    server.close();
  }
}

async function run() {
  const folder = path.join(root, "documents/MatrixMedia/data/account");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "2026-12-15.json");
  fs.writeFileSync(file, JSON.stringify(records));
  const today = store.todayStr();
  const yesterday = store.todayStr(Date.now() - 86400000);
  const oldDate = Date.now() - 86400000;
  store.mergeDaily("甲组", platform, { fans: 55 }, [], oldDate);
  store.mergeDaily("甲组-旧号", platform, { fans: 9 }, [], oldDate);
  store.mergeDaily("乙组", platform, { fans: 33 }, [], oldDate);
  store.mergeDaily("缺少账号", platform, { fans: 7 }, [], oldDate);
  store.mergeWorks("乙组", platform, [{ workId: "before", title: "旧作品" }]);
  store.appendCollectLog({ results: [{ group: "乙组", platform, success: true }] });
  const { ensureAccountRecordsMigrated } = loadModule(require.resolve("../src/main/services/accountMigration.js"));
  ensureAccountRecordsMigrated();
  store.bindLegacySnapshots(records);
  const accounts = api.buildCollectAccounts();
  assert.deepEqual(accounts.map((a) => a.partition), ["persist:甲组抖音", "persist:共享号抖音"]);
  const [old, current] = accounts;
  const read = (acc) => api.getAccountStats(acc.group, acc.platform, acc.partition);
  assert.equal((await read(old)).daily[yesterday].fans, 9);
  assert.equal((await read(current)).daily[yesterday].fans, 33);
  assert.equal(store.readCollectLogs()[0].results[0].partition, current.partition);
  assert.equal(store.readAccount(resolveStatsAccount("甲组", platform), platform).daily[yesterday].fans, 55);
  assert.equal(store.readAccount(resolveStatsAccount("缺少账号", platform), platform).daily[yesterday].fans, 7);
  assert.equal(store.listAccounts().filter((a) => !a.partition).length, 2);
  // 模拟下次启动时旧号已被删除。不能把甲组的历史 55 人移给剩下的共享号。
  store.bindLegacySnapshots([shared, alias]);
  assert.deepEqual((await read(current)).meta.legacyGroups, ["乙组"]);
  assert.equal(store.readAccount("甲组", platform).daily[yesterday].fans, 55);

  const selected = api.buildCollectAccounts((group, pt, key) =>
    group === "乙组" && pt === platform && key === current.partition
  );
  assert.equal(selected.length, 1);
  await api.collectAccounts(selected);
  await api.collectAccounts([old]);
  assert.deepEqual(calls, [current.partition, old.partition]);
  assert.equal((await read(current)).daily[today].fans, 40);
  assert.equal((await read(selected[0])).daily[today].fans, 40);
  assert.equal((await read(old)).daily[today].fans, 10);
  const overview = await api.getOverviewStats();
  assert.equal(overview.daily[today].fans, 50);
  assert.equal(overview.daily[yesterday].fans, 42, "旧分组和未匹配快照不能二次计入");
  assert.equal(overview.accounts.length, 2);
  checkGroupRows(overview.accounts);
  assert.equal((await read(current)).works.length, 2);
  assert.equal((await read(old)).works.length, 1);

  const renamed = { ...alias, phone: "新组-共享号", group: "新组" };
  fs.writeFileSync(file, JSON.stringify([legacy, shared, renamed]));
  const after = resolveStatsAccount(renamed.phone, platform);
  assert.equal(after.partition, current.partition);
  assert.equal((await read(after)).daily[yesterday].fans, 33);
  assert.equal((await read(after)).daily[today].fans, 40);
  assert.deepEqual((await read(after)).meta.legacyGroups, ["乙组"]);

  const { runStatsCli } = loadModule(require.resolve("../src/main/cli/runStatsCli.js"));
  const print = console.log;
  const replies = [];
  try {
    console.log = (text) => replies.push(JSON.parse(text));
    assert.equal(await runStatsCli({ action: "get", phone: renamed.phone, platform }), 0);
    assert.equal(await runStatsCli({ action: "work", phone: shared.phone, platform, title: "旧作品" }), 0);
    assert.equal(await runStatsCli({ action: "sync", phone: "甲组", platform }), 2);
  } finally {
    console.log = print;
  }
  assert.equal(replies[0].latest.fans, 40);
  assert.equal(replies[1].work.workId, "before");
  await checkHttp(renamed.phone);
  assert.equal(calls.length, 2, "分组不唯一时不应触发采集");
  console.log("统计账号测试通过：旧快照、分组表、跨组去重、改名、单账号采集、CLI 和 HTTP 查询");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => fs.rmSync(root, { recursive: true, force: true }));
