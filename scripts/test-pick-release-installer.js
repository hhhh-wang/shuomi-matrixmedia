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
const nsisPath = fs.readFileSync(path.join(root, "scripts/nsis-path.nsh"), "utf8");
assert.match(nsisPath, /!define APP_FILENAME "ShuomiMatrix"/);
assert.match(nsisPath, /MUI_PAGE_CUSTOMFUNCTION_LEAVE mmNormalizeInstallDirectory/);
assert.doesNotMatch(nsisPath, /MUI_PAGE_CUSTOMFUNCTION_SHOW mmNormalizeInstallDirectory/);
assert.match(nsisPath, /StrCpy \$0 \$INSTDIR "" -12/);
assert.match(nsisPath, /StrCmp \$0 "\\matrixmedia"/);
assert.match(nsisPath, /IntOp \$1 \$1 - 12/);
assert.match(nsisPath, /StrCpy \$INSTDIR "\$2\\ShuomiMatrix"/);

// 保证 electron-builder 的安装模式 LEAVE 在恢复注册表路径后运行，并先于目录页。
const appBuilderLibRoot = path.dirname(require.resolve("app-builder-lib/package.json"));
const nsisTemplatesDir = path.join(appBuilderLibRoot, "templates/nsis");
const multiUserUi = fs.readFileSync(path.join(nsisTemplatesDir, "multiUserUi.nsh"), "utf8");
const normalizeHookIndex = multiUserUi.indexOf("!insertmacro MUI_PAGE_FUNCTION_CUSTOM LEAVE");
const installModeLeaveStart = multiUserUi.lastIndexOf("\tFunction ", normalizeHookIndex);
const installModeLeaveEnd = multiUserUi.indexOf("FunctionEnd", normalizeHookIndex);
assert.ok(installModeLeaveStart >= 0 && installModeLeaveEnd > normalizeHookIndex);
const installModeLeave = multiUserUi.slice(installModeLeaveStart, installModeLeaveEnd);
const pathRestoreIndex = installModeLeave.indexOf("!insertmacro setInstallModePerUser");
const normalizeIndex = installModeLeave.indexOf("!insertmacro MUI_PAGE_FUNCTION_CUSTOM LEAVE");
assert.ok(pathRestoreIndex >= 0 && normalizeIndex > pathRestoreIndex);
const assistedInstaller = fs.readFileSync(path.join(nsisTemplatesDir, "assistedInstaller.nsh"), "utf8");
assert.ok(assistedInstaller.indexOf("!insertmacro PAGE_INSTALL_MODE") < assistedInstaller.indexOf("!insertmacro MUI_PAGE_DIRECTORY"));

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
