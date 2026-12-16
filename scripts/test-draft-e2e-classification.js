"use strict";

const assert = require("assert");
const { classify } = require("../e2e/lib/classify");

const completed = { code: 0, timedOut: false };
const verifiedReceipt = { id: "run-1", draftVerified: true, publishMode: "draft" };
const unverifiedReceipt = { id: "run-1", draftVerified: false, draftUnverified: true, publishMode: "draft" };

assert.strictEqual(
  classify({ r: completed, receipt: verifiedReceipt, hasVerifyLogic: true }),
  "PASS_VERIFIED",
  "含核验字段的已核验草稿在无历史快照时保持兼容"
);
assert.strictEqual(
  classify({ r: completed, receipt: unverifiedReceipt, hasVerifyLogic: true }),
  "NEEDS_ATTENTION",
  "显式未核验回执不能通过"
);
assert.strictEqual(
  classify({ r: completed, receipt: { id: "legacy", publishMode: "draft" }, hasVerifyLogic: false }),
  "LEGACY_SUCCESS",
  "旧版无核验字段时保留旧分类"
);

const verifiedHistory = [{ file: "today.json", record: { id: "run-1", publishStatus: "draft" } }];
const unverifiedHistory = [{ file: "today.json", record: { id: "run-1", publishStatus: "draft_unverified" } }];
const otherIdHistory = [{ file: "today.json", record: { id: "older", publishStatus: "draft_unverified" } }];

assert.strictEqual(
  classify({ r: completed, receipt: verifiedReceipt, hasVerifyLogic: true, pushRecords: verifiedHistory }),
  "PASS_VERIFIED",
  "已核验回执与同 ID draft 历史一致时通过"
);
assert.strictEqual(
  classify({ r: completed, receipt: verifiedReceipt, hasVerifyLogic: true, pushRecords: unverifiedHistory }),
  "NEEDS_ATTENTION",
  "同 ID 历史为 draft_unverified 时不能被 draftVerified=true 覆盖"
);
assert.strictEqual(
  classify({ r: completed, receipt: { ...verifiedReceipt, draftVerified: false }, hasVerifyLogic: true, pushRecords: verifiedHistory }),
  "NEEDS_ATTENTION",
  "draftVerified=false 与同 ID draft 历史冲突时需核对"
);
assert.strictEqual(
  classify({ r: completed, receipt: { id: "run-1", publishMode: "draft" }, hasVerifyLogic: false, pushRecords: unverifiedHistory }),
  "NEEDS_ATTENTION",
  "同 ID 未核验历史不受旧版回执字段缺失影响"
);
assert.strictEqual(
  classify({ r: completed, receipt: verifiedReceipt, hasVerifyLogic: true, pushRecords: otherIdHistory }),
  "PASS_VERIFIED",
  "不同 ID 的历史记录不得污染本次分类"
);

console.log("test-draft-e2e-classification passed");
