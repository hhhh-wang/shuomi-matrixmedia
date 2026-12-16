#!/usr/bin/env node
"use strict";

const path = require("node:path");
const { spawnSync } = require("node:child_process");

if (process.platform !== "win32") {
  console.log("test-nsis-user-path: Windows-only integration test skipped");
  process.exit(0);
}

const powershell = path.join(
  process.env.SystemRoot || process.env.WINDIR || "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe"
);
const result = spawnSync(
  powershell,
  [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    path.join(__dirname, "test-nsis-user-path.ps1"),
  ],
  { stdio: "inherit", windowsHide: true, timeout: 30000 }
);

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
