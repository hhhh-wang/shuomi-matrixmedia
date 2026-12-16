"use strict";

import { app } from "electron";
import { changeData } from "../server/utils.js";
import { normalizeAccountRecordFields } from "../../shared/accountIdentity.js";
import statsStore from "./dataStats/store.js";

/**
 * 账号记录「分组新模型」一次性迁移。
 *
 * 给存量账号记录补齐 group / accountName / accountKey 三个新字段：
 *   group       = phone "-" 前缀
 *   accountName = phone "-" 后缀（无后缀 = 分组名）
 *   accountKey  = phone "-" 前缀（保证存量登录态 partition 逐字节不变）
 *
 * 统计快照在分组改名前按平台账号绑定，保留旧版的 phone 全值和分组目录。
 *
 * 每进程只执行一次（幂等：字段已存在时不改写）。在主进程启动、CLI 入口、
 * 内置服务 changeData 入口三处调用，覆盖 GUI / CLI / HTTP 三条链路。
 */

let migrated = false;

/**
 * @returns {{ changed: number, skipped: boolean }}
 */
export function ensureAccountRecordsMigrated() {
  if (migrated) return { changed: 0, skipped: true };
  migrated = true;
  let changed = 0;
  try {
    const result = changeData({
      fileName: "account",
      type: "get",
      item: { page: 1, pageSize: 9999 },
    });
    const data = (result && result.data) || {};
    for (const dateKey of Object.keys(data)) {
      const rows = data[dateKey] || [];
      for (const row of rows) {
        if (!normalizeAccountRecordFields(row)) continue;
        const res = changeData({
          fileName: "account",
          type: "update",
          item: {
            id: row.id,
            date: row.date || dateKey,
            group: row.group,
            accountName: row.accountName,
            accountKey: row.accountKey,
          },
        });
        if (res && res.success !== false) changed += 1;
      }
    }
    if (app && result && result.data) {
      statsStore.bindLegacySnapshots(Object.values(data).flat());
    }
  } catch (e) {
    // 迁移失败不阻断启动：所有读取路径对缺新字段的记录都有 phone 前缀回退
    console.warn(
      "[account-migration] 账号记录迁移失败（按历史规则回退运行）:",
      e && e.message
    );
  }
  return { changed, skipped: false };
}
