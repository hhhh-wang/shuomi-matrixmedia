"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const compiler = require("vue-template-compiler");

const source = fs.readFileSync(path.join(__dirname,
  "../src/renderer/views/videoManager/components/PublishTaskDrawer.vue"), "utf8");
const component = compiler.parseComponent(source);
const compiled = compiler.compile(component.template.content);
assert.deepStrictEqual(compiled.errors, [], "发布任务详情模板应编译通过");
const buttons = [...component.template.content.matchAll(
  /<button(?:(?!<\/?button\b)[\s\S])*?@click="\$emit\('screenshot', detail\)"(?:(?!<\/?button\b)[\s\S])*?<\/button>/g
)].map((match) => match[0]);
assert.strictEqual(buttons.length, 2, "应覆盖失败次数和异常次数两个入口");
const conditions = buttons.map((button) => {
  const match = button.match(/v-if="([^"]+)"/);
  assert.ok(match, "截图入口应带有显示条件");
  return match[1];
});
assert.ok(
  conditions[0].includes("detail.failCount") &&
    conditions[0].includes("detail.hasFailScreenshot"),
  "失败次数入口应同时校验次数和截图"
);
assert.ok(
  conditions[1].includes("detail.abnormalCount") &&
    conditions[1].includes("detail.hasFailScreenshot"),
  "异常次数入口应同时校验次数和截图"
);
for (const condition of conditions) {
  const evaluate = new Function("detail", `return Boolean(${condition})`);
  assert.equal(
    evaluate({ failCount: 1, abnormalCount: 1, hasFailScreenshot: true }),
    true,
    "有截图时应允许查看"
  );
  assert.equal(
    evaluate({ failCount: 1, abnormalCount: 1, hasFailScreenshot: false }),
    false,
    "没有截图时不应显示截图入口"
  );
}
console.log("test-history-screenshot-click: 全部断言通过");
