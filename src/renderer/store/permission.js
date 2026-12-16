import { defineStore } from "pinia";
import Layout from "@/layout";
import { ipcRenderer } from "electron";
import router from "@/router";
import VueRouter from "vue-router";

import { constantRouterMap } from "@/router";
import dataRequest from "@/utils/dataRequest";
import {
  setAccountLoginFlag,
  clearAccountLoginFlag,
} from "@/utils/accountLoginFlag";
import {
  buildGroupOrderMap,
  sortGroupRoutes,
} from "../../shared/accountGroupOrder.js";
import {
  buildAccountPartitionOf,
  accountLoginFlagNameOf,
  recordGroupOf,
  recordAccountKeyOf,
} from "../../shared/accountIdentity.js";
import { safeRouteSegment } from "@/utils/safeRouteSegment";
import { resolveRouteModuleKey, workspacePath } from "../../shared/routeModuleKey.js";

const getCookieTaskHandlers = new Map();
let getCookieListenerBound = false;

function ensureGetCookieDoneListener() {
  if (getCookieListenerBound) return;
  getCookieListenerBound = true;
  ipcRenderer.on("getCookie-done", (event, data) => {
    const { taskId } = data;
    const handler = getCookieTaskHandlers.get(taskId);
    if (handler) {
      handler(data);
      getCookieTaskHandlers.delete(taskId);
    }
  });
}

/**
 * 拉取账号数据，失败自动重试。
 *
 * 窗口刚启动时内置服务（30088）可能尚未就绪，首次请求会失败；
 * 不重试会导致读到空列表、整个会话都无法进入媒体平台管理。
 * 统一走 dataRequest（自动附内置服务令牌），重试只是包在它外面。
 */
function fetchAccountsWithRetry(retryLeft = 10, intervalMs = 800) {
  return dataRequest({
    type: "get",
    fileName: "account",
    item: { page: 1, pageSize: 10000 },
  }).then((r) => {
    const ok = r && typeof r === "object" && r.data != null;
    if (!ok && retryLeft > 0) {
      return new Promise((resolve) =>
        setTimeout(resolve, intervalMs)
      ).then(() => fetchAccountsWithRetry(retryLeft - 1, intervalMs));
    }
    return r;
  });
}

function addFetchRoute(routes) {
  return fetchAccountsWithRetry()
      .then((r) => {
        if (!r || !r.data || typeof r.data !== "object" || Array.isArray(r.data) || r.success === false) {
          throw new Error((r && r.message) || "读取媒体账号失败");
        }
        const endData = Object.create(null);
        const raw = r.data;
        const groupOrderMap = buildGroupOrderMap(raw);

        for (const item in raw) {
          const v = raw[item];
          if (!Array.isArray(v)) continue;
          v.forEach((i) => {
            if (!i || !i.phone) return;
            // 新分组模型：侧边栏分组 = group 字段（回退历史 phone "-" 前缀），
            // 同一分组可挂多个同平台账号（各自独立登录分区）
            const group = recordGroupOf(i);
            if (!group) return;
            if (!endData[group]) {
              endData[group] = {
                path: "/accountManager/" + safeRouteSegment(group),
                name: `accountManager-${group}`,
                component: Layout,
                redirect: "accountManager",
                meta: {
                  title: group,
                  phone: group,
                  groupOrder: groupOrderMap[group],
                },
                children: [],
              };
            }
            // 子路由 path：同分组首个该平台账号保留纯平台 path（兼容旧链接），
            // 后续同平台多账号按 accountKey 追加，避免路径冲突
            const groupNode = endData[group];
            const hasSamePt = groupNode.children.some(
              (child) => (child.meta && child.meta.pt) === i.pt
            );
            const accountKey = recordAccountKeyOf(i);
            const childPath = safeRouteSegment(
              hasSamePt ? `${i.pt}-${accountKey || i.id}` : i.pt
            );
            groupNode.children.push({
              path: childPath,
              name: `accountManager-${group}-${i.id || accountKey}-${i.pt}`,
              component: () => import("@/views/accountManager/index"),
              // group 放在展开之后：保证 meta.group 恒为派生分组名
              meta: { title: i.pt, ...i, group, date: item },
            });
            const taskId = Date.now() + Math.random();
            const partition = buildAccountPartitionOf(i, i.pt);

            ensureGetCookieDoneListener();
            ipcRenderer.send("getCookie", {
              taskId,
              partition,
              url: i.url,
              pt: i.pt,
              name: accountLoginFlagNameOf(i, i.pt),
            });
            getCookieTaskHandlers.set(taskId, (data) => {
              const flagName =
                data.flagName || accountLoginFlagNameOf(i, i.pt);
              if (data.success) {
                if (data.result) {
                  setAccountLoginFlag(flagName, data.loginExpiresAtMs);
                  try {
                    document.cookie = data.result;
                  } catch (e) {
                    /* file:// 下 document.cookie 常不可用 */
                  }
                } else {
                  clearAccountLoginFlag(flagName);
                }
              } else {
                clearAccountLoginFlag(flagName);
                console.error(`[${accountKey}${i.pt}] 登录状态失败:`, data.error);
              }
            });
          });
        }

        const sortedRoutes = sortGroupRoutes(
          Object.values(endData),
          groupOrderMap
        );
        sortedRoutes.forEach((route) => {
          routes.push(route);
        });
        // 与媒体管理复用子路径和账号身份，同组同平台的不同账号各有统计页。
        sortedRoutes.forEach((route) => {
          const phone = route.meta && route.meta.phone;
          if (!phone) return;
          const statsChildren = (route.children || []).map((child) => ({
            path: child.path,
            name: `dataStats-${phone}-${child.path}`,
            component: () => import("@/views/dataStats/group"),
            meta: { ...child.meta, navModule: "dataStats" },
          }));
          routes.push({
            path: "/data-stats/group/" + safeRouteSegment(phone),
            name: `dataStats-${phone}`,
            component: Layout,
            meta: {
              navModule: "dataStats",
              title: phone,
              phone,
              groupOrder: route.meta.groupOrder,
            },
            children: statsChildren,
          });
        });
        return { routes, endData };
      });
}

export const usePermissionStore = defineStore({
  id: "permission",
  state: () => ({
    routers: [],
    lastWorkspace: {},
    routeRequest: 0,
  }),
  actions: {
    async GenerateRoutes() {
      const request = ++this.routeRequest;
      const { routes, endData } = await addFetchRoute([]);
      if (request !== this.routeRequest) return this.routers;

      // addRoute 会逐条重匹配当前地址，旧组可能在新组注册前就被通配路由重定向。
      const nextRoutes = constantRouterMap.concat(routes);
      const nextRouter = new VueRouter({ routes: nextRoutes });
      localStorage.setItem("accountTree", JSON.stringify(endData));
      router.matcher = nextRouter.matcher;
      this.routers = nextRoutes;

      const current = router.currentRoute;
      const moduleKey = resolveRouteModuleKey(current);
      if (current.meta.pt && (moduleKey === "accountManager" || moduleKey === "dataStats")) {
        const path = workspacePath(routes, moduleKey, current) || "/data-stats";
        await router.replace({ path, query: current.query, hash: current.hash }).catch((error) => {
          if (!VueRouter.isNavigationFailure(error)) throw error;
        });
      }
      return this.routers;
    },
  },
});
