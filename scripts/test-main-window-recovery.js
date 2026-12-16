"use strict";

const assert = require("assert");
const { EventEmitter } = require("events");
const {
  createMainWindowRecovery,
  registerMainWindowRecoveryEvents,
} = require("../src/main/services/mainWindowRecovery");

function createWindow({ visible = true, minimized = false, destroyed = false } = {}) {
  const calls = [];
  const win = {
    isDestroyed: () => destroyed,
    isMinimized: () => minimized,
    isVisible: () => visible,
    restore() {
      calls.push("restore");
      minimized = false;
      visible = true;
    },
    show() {
      calls.push("show");
      visible = true;
    },
    focus() {
      calls.push("focus");
    },
  };
  return {
    win,
    calls,
    setDestroyed(value) { destroyed = value; },
    setVisible(value) { visible = value; },
  };
}

function run() {
  {
    const recovery = createMainWindowRecovery();
    const target = createWindow({ visible: false });
    assert.strictEqual(recovery.requestRestore(), false, "未创建主窗时只登记待恢复请求");
    assert.deepStrictEqual(target.calls, [], "等待主窗期间不应创建窗口或触发窗口操作");
    assert.strictEqual(recovery.setMainWindow(target.win), false);
    assert.deepStrictEqual(target.calls, [], "主窗已创建但尚未显示时不应提前唤起");
    target.setVisible(true);
    assert.strictEqual(recovery.markMainWindowShown(target.win), true);
    assert.deepStrictEqual(target.calls, ["focus"], "主窗首次显示后消费一次待恢复请求");
  }

  {
    const recovery = createMainWindowRecovery();
    const target = createWindow({ visible: true, minimized: true });
    recovery.setMainWindow(target.win);
    recovery.markMainWindowShown(target.win);
    assert.strictEqual(recovery.requestRestore(), true);
    assert.deepStrictEqual(target.calls, ["restore", "focus"], "最小化窗口应先还原再聚焦");
  }

  {
    const recovery = createMainWindowRecovery();
    const target = createWindow({ visible: true });
    recovery.setMainWindow(target.win);
    recovery.markMainWindowShown(target.win);
    assert.strictEqual(recovery.requestRestore(), true);
    assert.deepStrictEqual(target.calls, ["focus"], "可见窗口只需聚焦");
  }

  {
    const recovery = createMainWindowRecovery();
    const target = createWindow({ visible: true });
    recovery.setMainWindow(target.win);
    recovery.markMainWindowShown(target.win);
    target.setVisible(false);
    assert.strictEqual(recovery.requestRestore(), true);
    assert.deepStrictEqual(target.calls, ["show", "focus"], "已显示过的隐藏窗口应重新显示并聚焦");
  }

  {
    const recovery = createMainWindowRecovery();
    const target = createWindow();
    recovery.setMainWindow(target.win);
    recovery.markMainWindowShown(target.win);
    target.setDestroyed(true);
    assert.strictEqual(recovery.requestRestore(), false, "已销毁窗口不可恢复");
    assert.deepStrictEqual(target.calls, [], "已销毁窗口上不调用 show、restore 或 focus");
  }

  {
    const recovery = createMainWindowRecovery();
    const first = createWindow({ visible: false });
    const replacement = createWindow({ visible: false });
    recovery.setMainWindow(first.win);
    recovery.markMainWindowShown(first.win);
    assert.strictEqual(recovery.clearMainWindow(first.win), true);
    assert.strictEqual(recovery.requestRestore(), false, "主窗关闭后不能把请求排成启动待办");
    assert.strictEqual(recovery.setMainWindow(replacement.win), false, "关闭后不应把旧请求施加到后来窗口");
    assert.deepStrictEqual(replacement.calls, []);
  }

  {
    const app = new EventEmitter();
    let restoreRequests = 0;
    const recovery = {
      requestRestore() {
        restoreRequests++;
      },
    };
    const restore = registerMainWindowRecoveryEvents(app, recovery);
    assert.strictEqual(app.listeners("second-instance")[0], restore);
    assert.strictEqual(app.listeners("activate")[0], restore);
    app.emit("second-instance");
    app.emit("activate");
    assert.strictEqual(restoreRequests, 2, "第二实例与 macOS activate 共用恢复请求");
  }

  console.log("main-window-recovery: 7 场景通过");
}

run();
