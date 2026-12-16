import router from "./router";
import Performance from "@/tools/performance";
import { usePermissionStore } from "@/store/permission";
import dataRequest from "@/utils/dataRequest";
import { Message } from "element-ui";
import { useAppStore } from "@/store/app";
import { resolveRouteModuleKey } from "../shared/routeModuleKey.js";
let addRoute = false;
export function usePermission() {
  router.afterEach((to) => {
    const key = resolveRouteModuleKey(to);
    const hasSidebar = key === "accountManager" || key === "dataStats";
    useAppStore().setData("isRoute", hasSidebar ? key : "/");
    if (hasSidebar) {
      const store = usePermissionStore();
      const { id, date } = to.meta;
      store.lastWorkspace = {
        ...store.lastWorkspace,
        [key]: { path: to.path, meta: { id, date } },
      };
    }
  });
  router.beforeEach(async (to, from, next) => {
    const end = Performance.startExecute(`${from.path} => ${to.path} 路由耗时`);
    if (!addRoute) {
      const { GenerateRoutes } = usePermissionStore();
      try {
        await GenerateRoutes();
        addRoute = true;
      } catch (error) {
        Message.error(error.message || "读取媒体账号失败");
      }
      dataRequest({
        fileName: "config",
        type: "config",
        item: {
          action: "get",
        },
      }).then(res => {
        localStorage.setItem("config", JSON.stringify(res.data));
      });
      // 刷新分组页时，第一次匹配只加载了静态路由。
      const original = to.redirectedFrom;
      if (addRoute && original && /^\/(accountManager|data-stats\/group)\//.test(original)) {
        const { route } = router.resolve(original);
        if (!route.redirectedFrom && route.meta.pt) {
          end();
          next({ path: route.path, query: route.query, hash: route.hash, replace: true });
          return;
        }
      }
    }
    next();
    setTimeout(() => {
      end();
    }, 0);
  });
}
