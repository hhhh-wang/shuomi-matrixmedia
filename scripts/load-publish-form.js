"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { transformSync } = require("esbuild");
const compiler = require("vue-template-compiler");

// 测试执行真实组件的方法，仅替换桌面环境、网络和文件选择等边界。
function loadPublishForm(name, { mocks = {}, document, localStorage } = {}) {
  const renderer = path.resolve(__dirname, "../src/renderer");
  const file = path.join(renderer, "components", `${name}.vue`);
  const component = compiler.parseComponent(fs.readFileSync(file, "utf8"));
  assert.deepEqual(compiler.compile(component.template.content).errors, []);
  const { code } = transformSync(component.script.content, { format: "cjs" });
  const mod = { exports: {} };
  const localRequire = createRequire(file);
  function load(request) {
    if (Object.hasOwn(mocks, request)) return mocks[request];
    if (request.endsWith(".vue")) return {};
    if (request.startsWith("@/")) return localRequire(path.join(renderer, request.slice(2)));
    return localRequire(request);
  }
  new Function("require", "module", "document", "localStorage", code)(load, mod, document, localStorage);
  return mod.exports.default;
}

module.exports = { loadPublishForm };
