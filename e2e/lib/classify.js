"use strict";

/** 根据 CLI 回执、退出码和同次运行的历史记录分类草稿 e2e 结果。 */
function matchingHistoryRecord(receipt, pushRecords) {
  if (!receipt || receipt.id == null || !Array.isArray(pushRecords)) return null;
  const receiptId = String(receipt.id);
  for (let i = pushRecords.length - 1; i >= 0; i--) {
    const entry = pushRecords[i];
    const record = entry && entry.record && typeof entry.record === "object"
      ? entry.record
      : entry;
    if (record && record.id != null && String(record.id) === receiptId) {
      return record;
    }
  }
  return null;
}

/** 根据回执、退出码和同 ID 历史记录分类（详见 e2e README）。 */
function classify({ r, receipt, hasVerifyLogic, pushRecords = [] }) {
  if (r.timedOut) return "TIMEOUT";
  // CLI 对用户关窗跳过统一返回退出码 6，且回执带 skipped / resultStatus: "skipped"。
  if (
    r.code === 6 ||
    (receipt && (receipt.skipped || receipt.resultStatus === "skipped"))
  ) {
    return "SKIPPED_USER_CLOSE";
  }
  if (r.code === 0 && receipt) {
    const history = matchingHistoryRecord(receipt, pushRecords);
    const historyStatus = history && history.publishStatus;

    // 显式标为不可核验，或同一次运行的历史状态显示未核验时，
    // 不允许单独的 draftVerified=true 把结果升级为通过。
    if (receipt.draftUnverified === true || historyStatus === "draft_unverified") {
      return "NEEDS_ATTENTION";
    }

    // 回执和同 ID 历史都存在时必须一致：true 对应 draft，false 对应 draft_unverified。
    if (history && receipt.draftVerified === true && historyStatus !== "draft") {
      return "NEEDS_ATTENTION";
    }
    if (history && receipt.draftVerified === false && historyStatus !== "draft_unverified") {
      return "NEEDS_ATTENTION";
    }

    if (receipt.draftVerified === true) return "PASS_VERIFIED";
    if (!hasVerifyLogic) return "LEGACY_SUCCESS";
    if (receipt.draftVerified === false) return "NEEDS_ATTENTION";
    return "PASS_VERIFIED";
  }
  if (r.code === 4) return "NEEDS_ATTENTION";
  if (r.code === 3 || r.code === 5) return "FAIL";
  return "ERROR";
}

module.exports = { classify, matchingHistoryRecord };
