"use strict";

function restoreMainWindow(win) {
  if (!win) return false;

  try {
    if (typeof win.isDestroyed === "function" && win.isDestroyed()) {
      return false;
    }
    if (typeof win.isMinimized === "function" && win.isMinimized()) {
      win.restore();
    }
    if (typeof win.isVisible === "function" && !win.isVisible()) {
      win.show();
    }
    if (typeof win.focus === "function") {
      win.focus();
    }
    return true;
  } catch (_) {
    // 第二实例到达时窗口可能正处于销毁过程；不阻断主进程生命周期。
    return false;
  }
}

function createMainWindowRecovery() {
  let mainWindow = null;
  let windowWasCreated = false;
  let mainWindowShown = false;
  let pendingRestore = false;

  return {
    requestRestore() {
      if (mainWindow && typeof mainWindow.isDestroyed === "function" && mainWindow.isDestroyed()) {
        return false;
      }
      if (!mainWindow || !mainWindowShown) {
        // app ready 前或主窗首次显示前可能收到第二实例/activate；等窗口可见后恢复一次。
        if (mainWindow || !windowWasCreated) pendingRestore = true;
        return false;
      }
      return restoreMainWindow(mainWindow);
    },

    setMainWindow(win) {
      if (!win) return false;
      mainWindow = win;
      windowWasCreated = true;
      mainWindowShown = false;
      return false;
    },

    markMainWindowShown(win) {
      if (mainWindow !== win) return false;
      if (typeof win.isDestroyed === "function" && win.isDestroyed()) {
        pendingRestore = false;
        return false;
      }
      mainWindowShown = true;
      if (!pendingRestore) return false;
      pendingRestore = false;
      return restoreMainWindow(mainWindow);
    },

    clearMainWindow(win) {
      if (mainWindow !== win) return false;
      mainWindow = null;
      windowWasCreated = true;
      mainWindowShown = false;
      pendingRestore = false;
      return true;
    },
  };
}

function registerMainWindowRecoveryEvents(app, recovery) {
  const restore = () => recovery.requestRestore();
  app.on("second-instance", restore);
  app.on("activate", restore);
  return restore;
}

module.exports = {
  createMainWindowRecovery,
  registerMainWindowRecoveryEvents,
  restoreMainWindow,
};
