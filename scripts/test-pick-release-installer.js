"use strict";

const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { buildSync } = require("esbuild");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "test/.cache");
fs.mkdirSync(outDir, { recursive: true });
const bundle = path.join(outDir, "pickReleaseInstaller.cjs");

buildSync({
  entryPoints: [path.join(root, "src/main/services/pickReleaseInstaller.js")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: bundle,
});

const { preferMacArm, pickReleaseInstaller } = require(bundle);
const buildConfig = require(path.join(root, "package.json")).build;
assert.strictEqual(
  buildConfig.artifactName,
  "硕米矩阵-${version}-${os}-${arch}-ShuomiMatrix.${ext}"
);
assert.strictEqual(
  buildConfig.appImage.artifactName,
  "硕米矩阵-${version}-${os}-${arch}-ShuomiMatrix.AppImage"
);

const assets = [
  { name: "硕米矩阵-0.16.1-win-x64-ShuomiMatrix.exe" },
  { name: "硕米矩阵-0.16.1-mac-x64-ShuomiMatrix.dmg" },
  { name: "硕米矩阵-0.16.1-mac-arm64-ShuomiMatrix.dmg" },
  { name: "MatrixMedia-0.12.0-win-x64.exe" },
  { name: "MatrixMedia-0.12.0-mac-x64.dmg" },
  { name: "MatrixMedia-0.12.0-mac-arm64.dmg" },
];

assert.strictEqual(preferMacArm({ arch: "arm64" }), true);
assert.strictEqual(preferMacArm({ arch: "x64", translated: true }), true);
assert.strictEqual(preferMacArm({ arch: "x64", translated: false }), false);

assert.strictEqual(
  pickReleaseInstaller(assets, { platform: "darwin", arch: "arm64" }).name,
  "硕米矩阵-0.16.1-mac-arm64-ShuomiMatrix.dmg"
);
assert.strictEqual(
  pickReleaseInstaller(assets, {
    platform: "darwin",
    arch: "x64",
    translated: true,
  }).name,
  "硕米矩阵-0.16.1-mac-arm64-ShuomiMatrix.dmg"
);
assert.strictEqual(
  pickReleaseInstaller(assets, { platform: "darwin", arch: "x64" }).name,
  "硕米矩阵-0.16.1-mac-x64-ShuomiMatrix.dmg"
);
assert.strictEqual(
  pickReleaseInstaller(assets, { platform: "win32", arch: "x64" }).name,
  "硕米矩阵-0.16.1-win-x64-ShuomiMatrix.exe"
);

const previousAssets = [
  { name: "硕米矩阵-0.16.0-win-x64.exe" },
  { name: "硕米矩阵-0.16.0-mac-x64.dmg" },
  { name: "硕米矩阵-0.16.0-mac-arm64.dmg" },
];
assert.strictEqual(
  pickReleaseInstaller(previousAssets, { platform: "darwin", arch: "arm64" }).name,
  "硕米矩阵-0.16.0-mac-arm64.dmg"
);
assert.strictEqual(
  pickReleaseInstaller(previousAssets, { platform: "win32", arch: "x64" }).name,
  "硕米矩阵-0.16.0-win-x64.exe"
);

const legacyAssets = [
  { name: "MatrixMedia-0.12.0-win-x64.exe" },
  { name: "MatrixMedia-0.12.0-mac-x64.dmg" },
  { name: "MatrixMedia-0.12.0-mac-arm64.dmg" },
];
assert.strictEqual(
  pickReleaseInstaller(legacyAssets, { platform: "darwin", arch: "arm64" }).name,
  "MatrixMedia-0.12.0-mac-arm64.dmg"
);
assert.strictEqual(
  pickReleaseInstaller(legacyAssets, {
    platform: "darwin",
    arch: "x64",
    translated: true,
  }).name,
  "MatrixMedia-0.12.0-mac-arm64.dmg"
);
assert.strictEqual(
  pickReleaseInstaller(legacyAssets, { platform: "darwin", arch: "x64" }).name,
  "MatrixMedia-0.12.0-mac-x64.dmg"
);
assert.strictEqual(
  pickReleaseInstaller(legacyAssets, { platform: "win32", arch: "x64" }).name,
  "MatrixMedia-0.12.0-win-x64.exe"
);

console.log("test-pick-release-installer: all assertions passed");
