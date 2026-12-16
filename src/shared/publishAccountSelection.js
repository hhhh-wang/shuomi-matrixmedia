import {
  buildAccountPartitionOf,
  recordAccountKeyOf,
  recordGroupOf,
} from "./accountIdentity.js";
import { canonicalAccountPartition } from "./accountPartition.js";

// 历史可能只留有分区、accountKey 或旧 phone。分组改名不影响发布身份。
function publishIdentity(account) {
  const pt = String(account?.pt || "").trim();
  if (!pt) return "";
  const partition = String(account.partition || "").trim();
  if (!partition && !recordAccountKeyOf(account)) return "";
  const key = partition
    ? canonicalAccountPartition(partition, pt)
    : buildAccountPartitionOf(account, pt);
  return key === `persist:${pt}` ? "" : `${pt}\0${key}`;
}

// 手动勾选另一个分组中的同一账号时，使用本次点选的节点和该节点的设置。
export function uniquePublishAccounts(accounts, preferredAccounts = []) {
  const preferred = new Set(preferredAccounts);
  const selected = new Map();
  for (const account of accounts) {
    const identity = publishIdentity(account);
    if (identity && (!selected.has(identity) || preferred.has(account))) {
      selected.set(identity, account);
    }
  }
  return Array.from(selected.values());
}

export function failedPublishAccountIds(groups, targets) {
  if (!Array.isArray(targets) || !targets.length) return [];
  const failed = new Map();
  for (const target of targets) {
    const identity = publishIdentity(target);
    if (identity && !failed.has(identity)) failed.set(identity, recordGroupOf(target));
  }
  const ids = new Map();
  for (const group of groups) {
    for (const account of group.children || []) {
      const identity = publishIdentity(account);
      if (!account.url || !failed.has(identity)) continue;
      if (!ids.has(identity) || recordGroupOf(account) === failed.get(identity)) {
        ids.set(identity, account.id);
      }
    }
  }
  return Array.from(ids.values());
}

// 同一身份在历史中可能有多条明细。重发优先关联失败项，避免覆盖已成功的记录。
export function findPublishAccountRecord(records, account) {
  if (!Array.isArray(records)) return null;
  const identity = publishIdentity(account);
  if (!identity) return null;
  const matches = records.filter((item) => publishIdentity(item) === identity);
  const failed = matches.filter((item) => item.failed);
  const candidates = failed.length ? failed : matches;
  const group = recordGroupOf(account);
  return candidates.find((item) => recordGroupOf(item) === group) || candidates[0] || null;
}
