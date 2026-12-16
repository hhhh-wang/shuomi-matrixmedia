"use strict";

require("@babel/register")({
  extensions: [".js"],
  ignore: [/node_modules/],
  presets: [["@babel/preset-env", { targets: { node: "20" }, modules: "commonjs" }]],
});

const assert = require("assert");
const { resolveRouteModuleKey, workspacePath } = require("../src/shared/routeModuleKey.js");

assert.strictEqual(
  resolveRouteModuleKey({ path: "/data-stats", redirect: "/data-stats" }),
  "dataStats"
);
assert.strictEqual(
  resolveRouteModuleKey({ path: "/data-stats/group/group-a", meta: { navModule: "dataStats" } }),
  "dataStats"
);
assert.strictEqual(
  resolveRouteModuleKey({ path: "/accountManager/group-a", redirect: "accountManager" }),
  "accountManager"
);
assert.strictEqual(
  resolveRouteModuleKey({ path: "/reports", meta: { navModule: "reports" } }),
  "reports"
);
assert.strictEqual(
  resolveRouteModuleKey({ path: "/data-stats-archive", meta: { navModule: "archive" } }),
  "archive"
);

// 同平台首个账号删除后，保留下来的那条会从带后缀的路径变成平台主路径。
const previous = {
  path: "/accountManager/运营/抖音-B",
  meta: { id: "b", date: "2026-11-01" },
};
const groups = [
  {
    path: "/accountManager/运营二组",
    children: [{ path: "抖音", meta: { id: "b", date: "2026-11-02", pt: "抖音" } }],
  },
  {
    path: "/accountManager/新组",
    children: [{ path: "抖音", meta: { ...previous.meta, pt: "抖音" } }],
  },
  {
    path: "/data-stats/group/新组",
    children: [{ path: "抖音", meta: { ...previous.meta, pt: "抖音" } }],
  },
];
assert.strictEqual(workspacePath(groups, "accountManager", previous), "/accountManager/新组/抖音");
assert.strictEqual(workspacePath(groups, "dataStats", previous), "/data-stats/group/新组/抖音");
assert.strictEqual(workspacePath(groups, "accountManager"), "/accountManager/运营二组/抖音");
assert.strictEqual(workspacePath([], "accountManager", previous), "");
assert.strictEqual(workspacePath(groups, "dataStats"), "/data-stats");
assert.strictEqual(workspacePath([], "dataStats", previous), "/data-stats");
assert.strictEqual(
  workspacePath(groups, "accountManager", { path: "/accountManager/新组/抖音" }),
  "/accountManager/新组/抖音"
);

console.log("routeModuleKey: ok");
