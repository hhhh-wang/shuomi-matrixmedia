"use strict";

/**
 * 与当前 CI 产物命名规则一致：
 *   Win x64:      硕米矩阵-0.16.1-win-x64-ShuomiMatrix.exe
 *   Mac x64:      硕米矩阵-0.16.1-mac-x64-ShuomiMatrix.dmg
 *   Mac arm64:    硕米矩阵-0.16.1-mac-arm64-ShuomiMatrix.dmg
 *
 * 兼容 MatrixMedia 产物名和旧版命名（已有 Release 包仍可正常升级）：
 *   MatrixMedia-0.12.0-win-x64.exe / MatrixMedia-0.12.0-mac-x64.dmg
 *   旧 Win: Setup-0.6.0-win-x64.exe
 *   旧 Mac: 矩媒-0.6.0-arm64.dmg / 矩媒-0.6.0.dmg
 *
 * x64 经 Rosetta 跑时 process.arch 仍是 x64，必须用 translated 判断真实芯片。
 */
export function preferMacArm({ arch, translated } = {}) {
  return arch === "arm64" || Boolean(translated);
}

export function pickReleaseInstaller(assets, env = {}) {
  const list = assets || [];
  const platform = env.platform || process.platform;
  const arch = env.arch || process.arch;
  const translated = env.translated;

  if (platform === "win32") {
    return (
      list.find((a) => /-win-x64(?:-ShuomiMatrix)?\.exe$/i.test(a.name)) ||
      list.find((a) => /\.exe$/i.test(a.name))
    );
  }
  if (platform === "darwin") {
    const dmgs = list.filter((a) => /\.dmg$/i.test(a.name));
    const x64Dmg = dmgs.find((a) => /-(mac-)?x64(?:-ShuomiMatrix)?\.dmg$/i.test(a.name));
    const universalDmg = dmgs.find((a) => /-universal(?:-ShuomiMatrix)?\.dmg$/i.test(a.name));
    const armDmg = dmgs.find((a) => /-arm64(?:-ShuomiMatrix)?\.dmg$/i.test(a.name));
    const plainDmg = dmgs.find(
      (a) =>
        !/-arm64(?:-ShuomiMatrix)?\.dmg$/i.test(a.name) &&
        !/-(mac-)?x64(?:-ShuomiMatrix)?\.dmg$/i.test(a.name) &&
        !/-universal(?:-ShuomiMatrix)?\.dmg$/i.test(a.name)
    );

    if (preferMacArm({ arch, translated })) {
      return armDmg || universalDmg || x64Dmg || plainDmg || null;
    }
    return x64Dmg || universalDmg || plainDmg || armDmg || null;
  }
  return null;
}
