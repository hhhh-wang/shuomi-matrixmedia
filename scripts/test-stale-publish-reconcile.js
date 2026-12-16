"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { buildSync } = require("esbuild");

const root = path.join(__dirname, "..");
const cache = path.join(root, "test/.cache");
fs.mkdirSync(cache, { recursive: true });

const reconcile = require(path.join(root, "src/main/services/publishReconcile.js"));
const shutdownBundle = path.join(cache, "cliShutdownGuard.cjs");
buildSync({
  entryPoints: [path.join(root, "src/main/services/cliShutdownGuard.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: shutdownBundle,
});

const registryBundle = path.join(cache, "publishWindowRegistry-reconcile.cjs");
buildSync({
  entryPoints: [path.join(root, "src/main/services/publishWindowRegistry.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: registryBundle,
});
const {
  listActivePublishWindows,
  cleanupCurrentProcessRegistry,
  registerPublishWindow,
} = require(registryBundle);

function formatDate(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function stopPublishChild(markerFile, { force }) {
  const childCode = `
    const fs = require("node:fs");
    const { registerCliPublishShutdown } = require(${JSON.stringify(shutdownBundle)});
    registerCliPublishShutdown((reason, sig) => {
      fs.writeFileSync(${JSON.stringify(markerFile)}, sig + ":" + reason, "utf8");
    });
    process.once("message", () => process.emit("SIGTERM"));
    process.send("READY");
  `;
  const child = spawn(process.execPath, ["-e", childCode], {
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    timeout: 10000,
    killSignal: "SIGKILL",
  });
  // Windows 的 child.kill("SIGTERM") 会直接终止进程。协作式用例在子进程内
  // 触发已注册的事件监听器，POSIX 仍由父进程发送真正的 SIGTERM。
  const windows = process.platform === "win32";
  const signal = force && !windows ? "SIGKILL" : "SIGTERM";
  let ready = false;
  child.once("message", (message) => {
    ready = message === "READY";
    if (windows && !force) child.send("SIGTERM");
    else child.kill(signal);
  });
  const [code, exitSignal] = await once(child, "close");
  assert.ok(ready, "子进程应先注册退出钩子");
  if (force) {
    assert.equal(code, null);
    assert.equal(exitSignal, signal);
    assert.equal(fs.existsSync(markerFile), false, "强制终止时退出钩子无法执行");
  } else {
    assert.equal(code, 143);
    assert.equal(exitSignal, null);
    assert.ok(fs.existsSync(markerFile), "SIGTERM cleanup hook must execute synchronously");
    assert.match(fs.readFileSync(markerFile, "utf8"), /^SIGTERM:.*发布已中断/);
  }
  return child.pid;
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mm-reconcile-"));
  const userDataDir = path.join(tmp, "userData");
  const pushDataDir = path.join(tmp, "docs/MatrixMedia/data/pushData");
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(pushDataDir, { recursive: true });

  const now = Date.now();
  const today = formatDate(now);
  const yesterday = formatDate(now - 24 * 60 * 60 * 1000);
  const deadPid = 999999; // non-existent PID

  try {
    // 1) Dead PID reconciles matching publishing record, skips retried newer record & alive record,
    //    and resolves midnight-crossing entry without recordDate.
    fs.writeFileSync(
      path.join(pushDataDir, `${today}.json`),
      JSON.stringify([
        {
          id: "rec-dead",
          pt: "抖音",
          publishStatus: "publishing",
          publishFailCount: 0,
          lastPublishAt: now - 60000,
        },
        {
          id: "rec-retried",
          pt: "抖音",
          publishStatus: "publishing",
          publishFailCount: 0,
          // Newer retry started 60s after dead entry's startedAt -> must NOT be clobbered
          lastPublishAt: now - 5000,
        },
        {
          id: "rec-alive",
          pt: "抖音",
          publishStatus: "publishing",
          publishFailCount: 0,
          lastPublishAt: now - 60000,
        },
        {
          id: "rec-orphan-old",
          pt: "快手",
          publishStatus: "publishing",
          publishFailCount: 0,
          lastPublishAt: now - 5 * 60 * 60 * 1000,
        },
        {
          id: "rec-fresh",
          pt: "快手",
          publishStatus: "publishing",
          publishFailCount: 0,
          lastPublishAt: now - 10 * 60 * 1000,
        },
        {
          // Matches test-history-status.js timestamp-less fixture -> must stay drafting
          id: "rec-no-ts",
          pt: "抖音",
          publishStatus: "drafting",
        },
      ])
    );

    fs.writeFileSync(
      path.join(pushDataDir, `${yesterday}.json`),
      JSON.stringify([
        {
          id: "rec-midnight",
          pt: "抖音",
          publishStatus: "publishing",
          publishFailCount: 0,
          lastPublishAt: now - 23 * 60 * 60 * 1000,
        },
      ])
    );

    fs.writeFileSync(
      path.join(userDataDir, "active-publish-windows.json"),
      JSON.stringify([
        {
          key: "dead-1",
          pid: deadPid,
          recordId: "rec-dead",
          recordDate: today,
          startedAt: now - 60000,
        },
        {
          key: "dead-retried",
          pid: deadPid,
          recordId: "rec-retried",
          recordDate: today,
          startedAt: now - 120000,
        },
        {
          key: "dead-alive-id",
          pid: deadPid,
          recordId: "rec-alive",
          recordDate: today,
          startedAt: now - 60000,
        },
        {
          key: "alive-owner",
          pid: process.pid,
          recordId: "rec-alive",
          recordDate: today,
          startedAt: now - 30000,
        },
        {
          key: "dead-midnight",
          pid: deadPid,
          recordId: "rec-midnight",
          // No recordDate -> should search startedAt +/- 1 day
          startedAt: now - 20 * 60 * 60 * 1000,
        },
      ])
    );

    const res = reconcile.reconcileStalePushData({
      userDataDir,
      pushDataDir,
      nowMs: now,
    });
    assert.equal(res.deadReconciled, 2, "rec-dead and rec-midnight should reconcile");
    assert.equal(res.orphanReconciled, 1, "rec-orphan-old should reconcile");
    assert.equal(res.prunedRegistry, 4, "all 4 dead PID entries pruned");

    const todayList = JSON.parse(
      fs.readFileSync(path.join(pushDataDir, `${today}.json`), "utf8")
    );
    const byId = Object.fromEntries(todayList.map((r) => [r.id, r]));
    assert.equal(byId["rec-dead"].publishStatus, "failed");
    assert.equal(byId["rec-dead"].publishFailCount, 1);
    assert.match(byId["rec-dead"].lastPublishMessage, /异常退出/);
    assert.equal(byId["rec-retried"].publishStatus, "publishing");
    assert.equal(byId["rec-alive"].publishStatus, "publishing");
    assert.equal(byId["rec-orphan-old"].publishStatus, "failed");
    assert.equal(byId["rec-fresh"].publishStatus, "publishing");
    assert.equal(byId["rec-no-ts"].publishStatus, "drafting");

    const yList = JSON.parse(
      fs.readFileSync(path.join(pushDataDir, `${yesterday}.json`), "utf8")
    );
    assert.equal(yList[0].publishStatus, "failed");

    const regAfter = JSON.parse(
      fs.readFileSync(path.join(userDataDir, "active-publish-windows.json"), "utf8")
    );
    assert.equal(regAfter.length, 1);
    assert.equal(regAfter[0].key, "alive-owner");

    // 定时记录可提前多日创建。旧尝试在 15 秒内退出也不能覆盖同一历史行的新尝试。
    const earlier = formatDate(now - 21 * 24 * 60 * 60 * 1000);
    const scheduledFile = path.join(pushDataDir, `${earlier}.json`);
    const scheduledRecords = [
      { id: "scheduled-crash", taskId: 123, publishStatus: "publishing", lastPublishAt: now - 1000 },
      { id: "immediate-retry", taskId: "new", publishStatus: "publishing", lastPublishAt: now - 1000 },
      { id: "scheduled-skip", taskId: "closed", publishStatus: "skipped", lastPublishAt: now - 1000 },
      { id: "native", taskId: "native", publishStatus: "native_scheduled", lastPublishAt: now - 1000 },
    ];
    fs.writeFileSync(scheduledFile, JSON.stringify(scheduledRecords));
    const deadEntries = scheduledRecords.map(({ id, taskId }) => ({
      recordId: id, recordDate: earlier, pid: deadPid,
      taskId: id === "immediate-retry" ? "old" : String(taskId),
      startedAt: id === "immediate-retry" ? now - 2000 : now - 60000,
    }));
    const options = { deadEntries, pushDataDir, nowMs: now };
    assert.equal(reconcile.reconcileDeadEntriesToPushData(options).reconciled, 1);
    assert.equal(reconcile.reconcileDeadEntriesToPushData(options).reconciled, 0);
    const restored = JSON.parse(fs.readFileSync(scheduledFile, "utf8"));
    assert.equal(restored[0].publishStatus, "failed");
    assert.equal(restored[0].publishFailCount, 1);
    assert.deepEqual(restored.slice(1), scheduledRecords.slice(1));

    // 2) publishWindowRegistry listActivePublishWindows reconciles dead PID before pruning
    const forcedPid = await stopPublishChild(path.join(tmp, "forced-marker.txt"), { force: true });
    fs.writeFileSync(
      path.join(pushDataDir, `${today}.json`),
      JSON.stringify([
        {
          id: "rec-gui-poll",
          pt: "抖音",
          publishStatus: "publishing",
          publishFailCount: 0,
          lastPublishAt: now - 10000,
        },
      ])
    );
    fs.writeFileSync(
      path.join(userDataDir, "active-publish-windows.json"),
      JSON.stringify([
        {
          key: "dead-gui",
          pid: forcedPid,
          recordId: "rec-gui-poll",
          recordDate: today,
          startedAt: now - 10000,
        },
      ])
    );
    const activeList = listActivePublishWindows({ userDataDir, pushDataDir });
    assert.equal(activeList.length, 0);
    const afterPoll = JSON.parse(
      fs.readFileSync(path.join(pushDataDir, `${today}.json`), "utf8")
    );
    assert.equal(afterPoll[0].publishStatus, "failed");
    assert.equal(afterPoll[0].publishFailCount, 1);
    assert.ok(afterPoll[0].lastPublishMessage.includes(`PID ${forcedPid}`));
    const secondPoll = reconcile.reconcileStalePushData({ userDataDir, pushDataDir });
    assert.equal(secondPoll.prunedRegistry, 0, "首次巡检已清理强制终止的 PID");
    assert.equal(secondPoll.deadReconciled, 0, "再次巡检不应重复计入失败");

    // 强杀发生在开窗前时，任务尚未登记窗口。存活的长队列与新尝试仍须保留。
    const pidFile = path.join(pushDataDir, `${today}.json`);
    const claimed = [
      { id: "queue", taskId: "a", publishStatus: "publishing", publishRunPid: forcedPid, lastPublishAt: now },
      { id: "draft", taskId: "b", publishStatus: "drafting", publishRunPid: forcedPid, lastPublishAt: now },
      { id: "live", taskId: "c", publishStatus: "publishing", publishRunPid: process.pid, lastPublishAt: now - 86400000 },
      { id: "done", taskId: "d", publishStatus: "success", publishRunPid: forcedPid, lastPublishAt: now },
    ];
    fs.writeFileSync(pidFile, JSON.stringify(claimed));
    fs.writeFileSync(path.join(userDataDir, "active-publish-windows.json"), JSON.stringify([
      { key: "prior", pid: forcedPid, recordDate: today, recordId: "live", startedAt: now },
    ]));
    const pidOptions = { userDataDir, pushDataDir, nowMs: now };
    const recovery = reconcile.reconcileStalePushData(pidOptions);
    assert.equal(recovery.deadReconciled, 2);
    assert.equal(recovery.orphanReconciled, 0);
    assert.equal(reconcile.reconcileStalePushData(pidOptions).deadReconciled, 0);
    const afterRecovery = JSON.parse(fs.readFileSync(pidFile, "utf8"));
    assert.deepEqual(afterRecovery.slice(2), claimed.slice(2));
    for (const record of afterRecovery.slice(0, 2)) {
      assert.equal(record.publishStatus, "failed");
      assert.equal(record.publishFailCount, 1);
      assert.equal(record.publishRunPid, null);
    }

    // 3) registerPublishWindow persists recordDate and cleanupCurrentProcessRegistry removes PID
    const unregister = registerPublishWindow(
      { isDestroyed: () => false },
      { recordId: "rec-self", recordDate: today, taskId: "t-self", pt: "抖音" },
      { userDataDir, pushDataDir }
    );
    await new Promise((r) => setTimeout(r, 80));
    const regSelf = JSON.parse(
      fs.readFileSync(path.join(userDataDir, "active-publish-windows.json"), "utf8")
    );
    assert.equal(regSelf.length, 1);
    assert.equal(regSelf[0].recordDate, today);
    cleanupCurrentProcessRegistry(userDataDir);
    const regCleared = JSON.parse(
      fs.readFileSync(path.join(userDataDir, "active-publish-windows.json"), "utf8")
    );
    assert.equal(regCleared.length, 0);
    unregister();

    // 4) Subprocess SIGTERM triggers cooperative CLI publish shutdown guard synchronously
    await stopPublishChild(path.join(tmp, "sigterm-marker.txt"), { force: false });

    console.log("test-stale-publish-reconcile: 全部断言通过");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
