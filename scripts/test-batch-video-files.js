"use strict";

require("@babel/register")({ plugins: ["@babel/plugin-transform-modules-commonjs"] });

const assert = require("assert").strict;
const fs = require("fs");
const os = require("os");
const path = require("path");
const xlsx = require("xlsx");
const { readBatchVideoRows, resolveBatchFiles } = require("../src/main/services/batchVideoFiles");

function writeSheet(filePath, rows) {
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet(rows), "Sheet1");
  xlsx.writeFile(workbook, filePath);
}

async function main() {
  const dirPath = fs.mkdtempSync(path.join(os.tmpdir(), "matrix-batch-"));
  try {
    const sheet = path.join(dirPath, "missing.xlsx");
    const cover = path.join(dirPath, "封面.png");
    for (const name of ["A.MP4", "A.jpg", "B.mov", "B.mp4", "测试 1.MKV", "封面.png"]) {
      fs.writeFileSync(path.join(dirPath, name), "sample");
    }
    fs.mkdirSync(path.join(dirPath, "folder.mp4"));
    writeSheet(sheet, [
      ["\uFEFF文件名", "标题", "简介", "标签", "视频号短标题", "封面"],
      [" a.mp4\u200B", "标题 1", "简介", "甲,乙", "短标题", "封面.png"],
      [" ", "\t"],
      ["Missing.mp4"],
    ]);
    const rows = readBatchVideoRows(sheet);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
      fileName: "a.mp4", title: "标题 1", description: "简介", tags: "甲,乙",
      shortTitle: "短标题", coverPath: "封面.png",
    });
    const batch = await resolveBatchFiles({
      dirPath,
      fileNames: rows.map((row) => row.fileName),
      coverPaths: rows.map((row) => row.coverPath),
    });
    assert.equal(batch.ok, true);
    const [first, missing] = batch.results;
    assert.equal(first.exists, true);
    assert.equal(first.matchedFileName, "A.MP4");
    assert.equal(first.resolvedPath, path.join(dirPath, "A.MP4"));
    assert.equal(first.coverResolved, cover);
    assert.equal(missing.exists, false, "missing.xlsx 不能当作 Missing.mp4");
    assert.equal(missing.resolvedPath, "");
    assert.match(missing.error, /未找到/);

    const names = ["测试 1", "A.mov", "B", "B.mov", "A.jpg", "folder.mp4", "子目录/A.mp4"];
    const { results } = await resolveBatchFiles({ dirPath, fileNames: names });
    assert.deepEqual(results.map((row) => row.matchedFileName), [
      "测试 1.MKV", "A.MP4", "", "B.mov", "", "", "",
    ]);
    assert.match(results[2].error, /多个/);

    const covers = await resolveBatchFiles({
      dirPath,
      fileNames: ["A", "A", "A", "A"],
      coverPaths: [cover, "", "不存在.png", "folder.mp4"],
    });
    assert.deepEqual(covers.results.map((row) => row.coverResolved), [cover, "", "", ""]);
    assert.deepEqual(covers.results.map((row) => !!row.coverError), [false, false, true, true]);
    await assert.rejects(resolveBatchFiles({ dirPath: sheet, fileNames: ["A"] }), /目录/);

    writeSheet(sheet, [[" FileName ", "TITLE", "CoverPath"], [0, 0, "a.jpg"]]);
    assert.deepEqual(readBatchVideoRows(sheet), [{
      fileName: "0", title: "0", description: "", tags: "", shortTitle: "", coverPath: "a.jpg",
    }]);
    writeSheet(sheet, [["文件名", "标题"], ["A", "标题 1"], [], ["", "缺视频"]]);
    assert.throws(() => readBatchVideoRows(sheet), /第 4 行缺少文件名/);
    writeSheet(sheet, [["标题"], ["标题 1"]]);
    assert.throws(() => readBatchVideoRows(sheet), /缺少「文件名」列/);
    writeSheet(sheet, [["文件名"]]);
    assert.throws(() => readBatchVideoRows(sheet), /没有视频记录/);
    console.log("test-batch-video-files passed");
  } finally {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
