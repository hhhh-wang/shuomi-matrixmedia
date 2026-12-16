import { canvasError } from "./canvasErrors.js";

// 自部署的 OIDC 服务器没有固定域名。只有从本站登录端点发出的授权跳转，
// 且回调仍指向本站时，才在本次窗口中放行该身份提供方。
function loginNavigation({ siteUrl, apiUrl }) {
  const api = new URL(apiUrl);
  const sites = new Set([new URL(siteUrl).origin, api.origin]);
  const providers = new Set();
  const start = new URL(`${apiUrl}/auth/`);
  let pending = "";

  function allowed(raw, redirect = false) {
    try {
      const target = new URL(raw);
      if (target.username || target.password) return false;
      if (sites.has(target.origin)) return true;
      if (target.protocol !== "https:") return false;
      if (providers.has(target.origin)) return true;
      if (!redirect || !pending) return false;
      const service = pending;
      pending = "";
      const callback = new URL(target.searchParams.get("redirect_uri"));
      if (!sites.has(callback.origin) || !target.searchParams.get("state")) return false;
      const expected = new URL(`${service}/callback`, start);
      const legacy = service === "linuxdo" && callback.pathname === "/oauth/linuxdo/callback";
      if (callback.pathname !== expected.pathname && !legacy) return false;
      providers.add(target.origin);
      if (service === "linuxdo" && target.hostname === "connect.linux.do") {
        providers.add("https://linux.do");
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function started(raw) {
    pending = ["oidc", "linuxdo", "wechat"].find((service) =>
      raw.split(/[?#]/)[0] === new URL(`${service}/start`, start).href
    ) || "";
  }
  return { allowed, started };
}

export function createCanvasLoginWindowManager({ BrowserWindow, session, checkSession }) {
  let current;

  function close() {
    if (current && !current.win.isDestroyed()) current.win.destroy();
  }

  function open(config) {
    if (current) {
      const { win, result } = current;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return result;
    }
    const win = new BrowserWindow({
      width: 1040,
      height: 760,
      title: "登录硕米TV",
      autoHideMenuBar: true,
      webPreferences: {
        session,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    });
    const navigation = loginNavigation(config);
    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("did-start-navigation", (_event, url, inPlace, main) => {
      if (main && !inPlace) navigation.started(url);
    });
    wc.on("will-navigate", (event, url) => {
      if (!navigation.allowed(url)) event.preventDefault();
    });
    wc.on("will-redirect", (event, url, _inPlace, main) => {
      if (main && !navigation.allowed(url, true)) event.preventDefault();
    });

    let connected = false;
    let failure;
    const result = new Promise((resolve, reject) => {
      win.once("closed", () => {
        current = null;
        if (failure) reject(failure);
        else resolve({ connected });
      });
    });
    function fail(error) {
      if (current?.win !== win) return;
      failure = error;
      close();
    }
    async function probe() {
      try {
        const status = await checkSession();
        if (current?.win !== win || !status.connected) return;
        connected = true;
        close();
      } catch (error) {
        // 登录过程中站点可能先清旧会话，再设置新会话。
        if (error.code !== "CANCELLED") fail(error);
      }
    }
    current = { win, result, probe };
    wc.once("did-finish-load", probe);
    win.loadURL(`${config.siteUrl}/login`).catch((error) => {
      if (error.code !== "ERR_ABORTED") {
        fail(canvasError("NETWORK", "无法打开硕米TV登录页，请检查网页地址和网络。"));
      }
    });
    return result;
  }

  return { open, close, checkLogin: () => current?.probe() };
}
