import fs from "fs";
import path from "path";
import xlsx from "xlsx";

export const LOCAL_VIDEO_EXTENSIONS = ["mp4", "mov", "mkv", "avi", "webm", "m4v"];

// 复制到表格的文件名和列名可能带 BOM、零宽字符或不换行空格。
function cleanCell(value) {
  return String(value ?? "")
    .replace(/[\uFEFF\u200B-\u200D\u00A0\r\n\t]/g, "")
    .trim();
}

export function readBatchVideoRows(filePath) {
  const workbook = xlsx.readFile(filePath);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = xlsx.utils.sheet_to_json(sheet, { defval: "" });
  const result = [];
  for (const row of rows) {
    const cells = Object.create(null);
    for (const [key, value] of Object.entries(row)) {
      cells[cleanCell(key).toLowerCase()] = cleanCell(value);
    }
    if (!Object.values(cells).some(Boolean)) continue;
    const fileName = cells["文件名"] ?? cells.filename ?? cells.file;
    if (fileName == null) throw new Error("声明表缺少「文件名」列");
    if (!fileName) throw new Error(`声明表第 ${row.__rowNum__ + 1} 行缺少文件名`);
    result.push({
      fileName,
      title: cells["标题"] ?? cells.title ?? "",
      description: cells["简介"] ?? cells.description ?? "",
      shortTitle: cells["视频号短标题"] ?? cells.shorttitle ?? "",
      tags: cells["标签"] ?? cells.tags ?? "",
      coverPath: cells["封面"] ?? cells.cover ?? cells.coverpath ?? "",
    });
  }
  if (!result.length) throw new Error("声明表中没有视频记录");
  return result;
}

function isVideo(name) {
  return LOCAL_VIDEO_EXTENSIONS.includes(path.extname(name).slice(1).toLowerCase());
}

function addCandidate(index, key, name) {
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(name);
}

async function resolveCover(dirPath, value) {
  const raw = cleanCell(value);
  if (!raw) return { coverResolved: "", coverError: "" };
  const coverResolved = path.resolve(dirPath, raw);
  const stat = await fs.promises.stat(coverResolved).catch(() => null);
  if (!stat || !stat.isFile()) {
    return { coverResolved: "", coverError: "封面文件不存在或无法读取" };
  }
  return { coverResolved, coverError: "" };
}

export async function resolveBatchFiles({ dirPath, fileNames = [], coverPaths = [] }) {
  if (!dirPath) throw new Error("缺少目录路径");
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true }).catch(() => {
    throw new Error("视频目录不存在或无法读取，请重新选择目录");
  });
  const byName = new Map();
  const byStem = new Map();
  for (const entry of entries) {
    if (!entry.isFile() || !isVideo(entry.name)) continue;
    const name = cleanCell(entry.name).toLowerCase();
    addCandidate(byName, name, entry.name);
    addCandidate(byStem, path.parse(name).name, entry.name);
  }

  const results = await Promise.all(fileNames.map(async (fileName, index) => {
    const name = cleanCell(fileName).toLowerCase();
    // 先核对完整文件名，再补全扩展名。旧表中写了另一种视频后缀时也只接受唯一候选。
    const stem = isVideo(name) ? name.slice(0, -path.extname(name).length) : name;
    const matches = byName.get(name) || byStem.get(name) || byStem.get(stem) || [];
    let matchedFileName = "";
    let error = "";
    if (matches.length === 1) matchedFileName = matches[0];
    else if (matches.includes(fileName)) matchedFileName = fileName;
    else if (matches.length) error = "同名视频有多个，请填写含后缀的完整文件名";
    else error = "未找到视频文件";
    return {
      fileName,
      matchedFileName,
      resolvedPath: matchedFileName ? path.join(dirPath, matchedFileName) : "",
      exists: Boolean(matchedFileName),
      error,
      ...await resolveCover(dirPath, coverPaths[index]),
    };
  }));
  return { ok: true, results };
}
