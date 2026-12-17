"use strict";

/**
 * 数据统计本地存储（userData/data-stats/<账号分区摘要>/<平台>/）。旧分组目录保留原文件。
 *   daily.json  每日总量快照 { "YYYY-MM-DD": { fans, plays, likes, comments, favorites, shares } }
 *   works.json  作品列表 + 发布增长封闭记录
 *   meta.json   { lastCollectAt, lastError, workCount }
 *
 * 日趋势口径：所有平台统一为「当日总量快照」；抖音/视频号额外回填粉丝历史（只补缺日期）。
 */

const fs = require("fs");
const { createHash } = require("crypto");
const path = require("path");
const { app } = require("electron");
const { writeJsonAtomic: writeJson } = require("../publishReconcile.js");

const METRIC_KEYS = ["fans", "plays", "likes", "comments", "favorites", "shares"];

function baseDir() {
  return path.join(app.getPath("userData"), "data-stats");
}

function safeSeg(name) {
  const segment = String(name || "未命名").replace(/[\\/:*?"<>|]/g, "_");
  return /^\.{1,2}$/.test(segment) ? "未命名" : segment;
}

function accountDir(group, platform) {
  // 字符串仍可按原目录读取。新快照用分区摘要，不受分组改名、特殊字符或文件系统大小写影响。
  const key = group && group.partition
    ? "@" + createHash("sha256").update(group.partition).digest("hex")
    : safeSeg(group);
  return path.join(baseDir(), key, safeSeg(platform));
}

function readMeta(account, platform) {
  return readJson(path.join(accountDir(account, platform), "meta.json"), {});
}

function sourceDirs(account, platform) {
  const dirs = [];
  if (account && account.partition) {
    const { legacyGroups = [] } = readMeta(account, platform);
    for (const group of legacyGroups) dirs.push(accountDir(group, platform));
  }
  dirs.push(accountDir(account, platform));
  return dirs;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_) {
    return fallback;
  }
}

function todayStr(now = Date.now()) {
  const d = new Date(now + 8 * 3600e3);
  return d.toISOString().slice(0, 10);
}

/* ---------------- daily ---------------- */

function readDaily(group, platform) {
  const daily = {};
  for (const dir of sourceDirs(group, platform)) {
    const snapshots = readJson(path.join(dir, "daily.json"), {});
    for (const [date, snap] of Object.entries(snapshots)) {
      daily[date] = { ...daily[date], ...snap };
    }
  }
  return daily;
}

function writeDaily(group, platform, daily) {
  writeJson(path.join(accountDir(group, platform), "daily.json"), daily);
}

/**
 * 合并一次采集到 daily：写入当日总量快照；fansHistory 只回填缺失日期。
 */
function mergeDaily(group, platform, overview, fansHistory, now = Date.now()) {
  const daily = readDaily(group, platform);
  const today = todayStr(now);
  const snap = {};
  for (const k of METRIC_KEYS) {
    const v = Number(overview && overview[k]);
    if (Number.isFinite(v)) snap[k] = v;
  }
  daily[today] = { ...daily[today], ...snap };
  for (const point of fansHistory || []) {
    if (!point || !point.date) continue;
    if (!daily[point.date]) daily[point.date] = {};
    if (daily[point.date].fans == null) {
      daily[point.date].fans = Number(point.value) || 0;
    }
  }
  writeDaily(group, platform, daily);
  return daily;
}

/* ---------------- works（发布增长） ---------------- */

function readWorks(group, platform) {
  const byId = new Map();
  for (const dir of sourceDirs(group, platform)) {
    const { works = [] } = readJson(path.join(dir, "works.json"), {});
    for (const work of works) {
      const prev = byId.get(work.workId);
      if (!prev || (work.updatedAt || 0) >= (prev.updatedAt || 0)) byId.set(work.workId, work);
    }
  }
  return { works: [...byId.values()].sort((a, b) => (b.publishTime || 0) - (a.publishTime || 0)) };
}

function writeWorks(group, platform, data) {
  writeJson(path.join(accountDir(group, platform), "works.json"), data);
}

const WORK_STAT_KEYS = ["play", "like", "comment", "share", "favorite", "fansDelta"];

function pickStats(w) {
  const out = {};
  for (const k of WORK_STAT_KEYS) out[k] = w[k] == null ? null : w[k];
  return out;
}

/**
 * 合并作品列表，实现「发布增长」口径：
 * - 新出现的作品：登记基线（首次见到时的值），并封闭「比它早且尚未封闭」的最近一条
 * - 已有作品：更新当前累计值
 * - 展示时优先用封闭值（closedStats），未封闭用当前值
 */
function mergeWorks(group, platform, newWorks, now = Date.now()) {
  const data = readWorks(group, platform);
  const byId = new Map(data.works.map((w) => [w.workId, w]));
  // 首次全量导入时不做封闭：封闭语义是「两次采集之间出现了新发布」，
  // 首次导入没有历史基线，全部登记为未封闭
  const isFirstImport = data.works.length === 0;

  // 接口返回按发布时间倒序；先升序处理，便于「上一条」封闭逻辑
  const sorted = [...(newWorks || [])]
    .filter((w) => w && w.workId)
    .sort((a, b) => (a.publishTime || 0) - (b.publishTime || 0));

  for (const w of sorted) {
    const existing = byId.get(w.workId);
    if (existing) {
      Object.assign(existing, pickStats(w), { updatedAt: now });
      if (w.title) existing.title = w.title;
      if (w.url) existing.url = w.url;
      continue;
    }
    // 新作品：封闭比它早的最近一条未封闭作品（仅非首次导入时）
    if (!isFirstImport) {
      const earlier = data.works
        .filter((x) => !x.closedStats && (x.publishTime || 0) < (w.publishTime || 0))
        .sort((a, b) => (b.publishTime || 0) - (a.publishTime || 0))[0];
      if (earlier) {
        earlier.closedStats = pickStats(earlier);
        earlier.closedAt = now;
      }
    }
    const row = {
      workId: w.workId,
      title: w.title || "(无标题)",
      url: w.url || "",
      publishTime: w.publishTime || 0,
      ...pickStats(w),
      baselineStats: pickStats(w),
      closedStats: null,
      closedAt: null,
      firstSeenAt: now,
      updatedAt: now,
    };
    data.works.push(row);
    byId.set(row.workId, row);
  }

  // 展示按发布时间倒序
  data.works.sort((a, b) => (b.publishTime || 0) - (a.publishTime || 0));
  writeWorks(group, platform, data);
  return data;
}

/* ---------------- meta ---------------- */

function writeMeta(group, platform, patch) {
  const file = path.join(accountDir(group, platform), "meta.json");
  const meta = readJson(file, {});
  const identity = group && group.partition
    ? { partition: group.partition, group: group.group, accountName: group.accountName || meta.accountName }
    : {};
  writeJson(file, { ...meta, ...patch, ...identity });
}

function saveCollection(account, data) {
  const { platform } = account;
  // 首次采集先落身份。即使采集中断，重启时也能区分新快照和旧分组目录。
  if (!readMeta(account, platform).partition) writeMeta(account, platform, {});
  mergeDaily(account, platform, data.overview, data.fansHistory);
  mergeWorks(account, platform, data.works);
  writeMeta(account, platform, {
    lastCollectAt: Date.now(),
    lastError: "",
    workCount: data.works.length,
  });
}

/* ---------------- 采集日志 ---------------- */

const MAX_COLLECT_LOGS = 100;

function collectLogFile() {
  return path.join(baseDir(), "collect-logs.json");
}

/** 追加一次采集任务记录（新记录在前，最多保留 100 次） */
function appendCollectLog(taskLog) {
  const logs = readJson(collectLogFile(), []);
  logs.unshift(taskLog);
  writeJson(collectLogFile(), logs.slice(0, MAX_COLLECT_LOGS));
}

function readCollectLogs() {
  const logs = readJson(collectLogFile(), []);
  if (!logs.some((log) => (log.results || []).some((result) => !result.partition))) return logs;
  const owners = new Map();
  for (const { meta, platform, partition } of listAccounts()) {
    for (const group of meta.legacyGroups || []) {
      owners.set(accountDir(group, platform), { partition, accountName: meta.accountName });
    }
  }
  for (const log of logs) {
    for (const result of log.results || []) {
      if (!result.partition) Object.assign(result, owners.get(accountDir(result.group, result.platform)));
    }
  }
  return logs;
}

/* ---------------- 读取与聚合 ---------------- */

/** 单账号完整数据（平台页用） */
function readAccount(group, platform) {
  if (group && group.ambiguous) group = group.group;
  if (group && group.legacyDirectory && !readMeta(group, platform).partition) {
    group = group.legacyDirectory;
  }
  return {
    group: group && group.partition ? group.group : group,
    platform,
    daily: readDaily(group, platform),
    works: readWorks(group, platform).works,
    meta: readMeta(group, platform),
  };
}

/** 列出已采集的账号 */
function listSnapshots() {
  const out = [];
  const root = baseDir();
  if (!fs.existsSync(root)) return out;
  for (const group of fs.readdirSync(root)) {
    const gDir = path.join(root, group);
    if (!fs.statSync(gDir).isDirectory()) continue;
    for (const platform of fs.readdirSync(gDir)) {
      const pDir = path.join(gDir, platform);
      if (!fs.statSync(pDir).isDirectory()) continue;
      out.push({
        group,
        platform,
        meta: readMeta(group, platform),
      });
    }
  }
  return out;
}

/** 已绑定的旧目录只作为来源参与读取，避免在总览里再计算一次。 */
function listAccounts() {
  const snapshots = listSnapshots();
  const sources = new Set();
  for (const { meta, platform } of snapshots) {
    for (const group of meta.legacyGroups || []) sources.add(accountDir(group, platform));
  }
  return snapshots
    .filter(({ group, platform }) => !sources.has(accountDir(group, platform)))
    .map(({ group, platform, meta }) => ({
      group: meta.group || group,
      platform,
      partition: meta.partition,
      meta,
    }));
}

/** 每个旧快照只绑定一次。保留原目录和数据，改名或跨组后仍通过相同分区读取。 */
function bindLegacySnapshots(records) {
  const { resolveStatsAccount } = require("./identity.js");
  const snapshots = listAccounts().filter((item) => !item.partition);
  snapshots.sort((a, b) => (a.meta.lastCollectAt || 0) - (b.meta.lastCollectAt || 0));
  for (const { group, platform, meta } of snapshots) {
    // 后来删掉同组的另一个账号，不能证明旧版的分组快照属于剩下的账号。
    const unassigned = path.join(accountDir(group, platform), "unassigned.json");
    if (fs.existsSync(unassigned)) continue;
    const account = resolveStatsAccount(group, platform, records);
    if (account.ambiguous || account.legacyDirectory) {
      writeJson(unassigned, { reason: account.ambiguous ? "multiple_accounts" : "unknown_owner" });
      continue;
    }
    const current = readMeta(account, platform);
    const legacyGroups = [...(current.legacyGroups || []), group];
    const latest = (current.lastCollectAt || 0) > (meta.lastCollectAt || 0) ? current : meta;
    writeMeta(account, platform, { ...latest, legacyGroups });
  }
}

/** 全账号按日聚合（所有账号总览页用）；accounts 附最新快照供平台分布/分组表使用 */
function readOverview(partitions) {
  const merged = {};
  const platformDaily = {};
  const selected = Array.isArray(partitions) ? new Set(partitions) : null;
  // GUI 只汇总当前账号。旧分组内无法确定归属的快照仍可由旧分组名称单独查询。
  const visible = listAccounts().filter((acc) => !selected || selected.has(acc.partition));
  const addDaily = (target, daily) => {
    for (const [date, snap] of Object.entries(daily)) {
      if (!target[date]) target[date] = {};
      for (const k of METRIC_KEYS) {
        if (snap[k] == null) continue;
        target[date][k] = (target[date][k] || 0) + (Number(snap[k]) || 0);
      }
    }
  };
  const accounts = visible.map((acc) => {
    const daily = readDaily(acc.partition ? acc : acc.group, acc.platform);
    const dates = Object.keys(daily).sort();
    const latest = dates.length ? daily[dates[dates.length - 1]] : null;
    if (!platformDaily[acc.platform]) platformDaily[acc.platform] = {};
    addDaily(merged, daily);
    addDaily(platformDaily[acc.platform], daily);
    return { ...acc, latest };
  });
  return { daily: merged, platformDaily, accounts };
}

module.exports = {
  METRIC_KEYS,
  mergeDaily,
  mergeWorks,
  readDaily,
  readWorks,
  readAccount,
  readOverview,
  listAccounts,
  bindLegacySnapshots,
  writeMeta,
  saveCollection,
  appendCollectLog,
  readCollectLogs,
  todayStr,
};
