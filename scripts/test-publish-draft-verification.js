"use strict";

/**
 * 草稿回执的信号语义回归：
 * - 显式不可核验平台不能把上传页跳转或通用成功 toast 当作已核验；
 * - 有真实保存提示时，通用平台仍可标记 verified；
 * - 明确失败继续抛错，未知信号继续请求人工核对。
 */

const assert = require("assert");
const path = require("path");
const { buildSync } = require("esbuild");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "test/.cache");
const outcomeBundle = path.join(outDir, "publishOutcome-draft-verification.cjs");
const resultBundle = path.join(outDir, "publishResult-draft-verification.cjs");

require("fs").mkdirSync(outDir, { recursive: true });
buildSync({
  entryPoints: [path.join(root, "src/main/services/upLoad/publishOutcome.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: outcomeBundle,
  external: ["electron"],
});
buildSync({
  entryPoints: [path.join(root, "src/shared/publishResult.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: resultBundle,
});

const { replyPublishOutcome } = require(outcomeBundle);
const { resolvePublishCompletion } = require(resultBundle);

function createPage(url, text = "") {
  return {
    url: () => url,
    waitForTimeout: async () => {},
    evaluate: async () => text,
  };
}

function createEvent() {
  const calls = [];
  return {
    calls,
    reply: (channel, payload) => calls.push({ channel, payload }),
  };
}

async function sendDraft({ url, text = "", extraPayload = {}, waitMs = 0 }) {
  const event = createEvent();
  await replyPublishOutcome({
    page: createPage(url, text),
    data: { pt: "抖音", publishMode: "draft", closeWindowAfterPublish: false },
    window: null,
    event,
    urlBefore: "https://creator.example.com/publish",
    textBefore: "",
    isDraftMode: true,
    successMessage: "存草稿成功",
    extraPayload,
    waitMs,
  });
  return { event, payload: event.calls[0] && event.calls[0].payload };
}

(async () => {
  // 抖音无草稿箱：返回上传页只说明页面回到了表单，不代表草稿已保存。
  {
    const { event, payload } = await sendDraft({
      url: "https://creator.example.com/content/upload?enter_from=publish",
      extraPayload: { draftUnverified: true },
    });
    assert.strictEqual(event.calls.length, 1);
    assert.strictEqual(payload.status, true);
    assert.strictEqual(payload.draftVerified, false);
    assert.strictEqual(payload.outcome, "draft_unverified");
    assert.strictEqual(payload.draftUnverified, true);

    const completion = resolvePublishCompletion(payload);
    assert.strictEqual(completion.recordStatus, "draft_unverified");
    assert.strictEqual(completion.exitCode, 0, "显式不可核验草稿保持退出码 0 契约");
  }

  // 显式不可核验平台出现通用“保存成功”toast 也不能越过平台限制。
  {
    const { event, payload } = await sendDraft({
      url: "https://creator.example.com/publish",
      text: "保存成功",
      extraPayload: { draftUnverified: true },
    });
    assert.strictEqual(event.calls.length, 1);
    assert.strictEqual(payload.status, true);
    assert.strictEqual(payload.draftVerified, false);
    assert.strictEqual(payload.outcome, "draft_unverified");
    assert.strictEqual(resolvePublishCompletion(payload).exitCode, 0);
  }

  // 普通可核验平台出现新的草稿成功 toast 时仍判定 verified。
  {
    const { payload } = await sendDraft({
      url: "https://creator.example.com/publish",
      text: "草稿已保存",
    });
    assert.strictEqual(payload.status, true);
    assert.strictEqual(payload.draftVerified, true);
    assert.strictEqual(payload.outcome, undefined);
    assert.strictEqual(resolvePublishCompletion(payload).recordStatus, "draft");
  }

  // 明确失败不能被“平台无草稿箱”标记吞掉，也不能发送成功回执。
  {
    const event = createEvent();
    let thrown;
    try {
      await replyPublishOutcome({
        page: createPage("https://creator.example.com/publish", "保存失败，请稍后重试"),
        data: { pt: "抖音", publishMode: "draft", closeWindowAfterPublish: false },
        window: null,
        event,
        urlBefore: "https://creator.example.com/publish",
        isDraftMode: true,
        extraPayload: { draftUnverified: true },
        waitMs: 0,
      });
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown, "明确失败文案应沿失败路径抛错");
    assert.match(thrown.message, /保存草稿失败.*保存失败/);
    assert.strictEqual(event.calls.length, 0, "失败时不得发送成功回执");
  }

  // 没有成功或失败信号且平台可核验：保留待人工核对状态，不触发重试。
  {
    const { event, payload } = await sendDraft({
      url: "https://creator.example.com/publish",
      text: "",
    });
    assert.strictEqual(event.calls.length, 1, "不确定结果只回执一次，不触发重试");
    assert.strictEqual(payload.status, true);
    assert.strictEqual(payload.draftVerified, false);
    assert.strictEqual(payload.needsAttention, true);
    assert.strictEqual(payload.outcome, "draft_unverified");
    const completion = resolvePublishCompletion(payload);
    assert.strictEqual(completion.status, "needs_attention");
    assert.strictEqual(completion.exitCode, 4);
  }

  console.log("test-publish-draft-verification: 全部断言通过");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
