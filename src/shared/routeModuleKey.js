export function resolveRouteModuleKey(route) {
  const path = route && typeof route.path === "string" ? route.path : "";

  if (path === "/data-stats" || path.startsWith("/data-stats/")) {
    return "dataStats";
  }
  if (path === "/accountManager" || path.startsWith("/accountManager/")) {
    return "accountManager";
  }

  return (route && route.redirect) || (route && route.meta && route.meta.navModule);
}

/** 分组改名或同平台账号换序后，原路径可能已指向别的账号。按记录定位到原来的行。 */
export function workspacePath(routes, moduleKey, previous) {
  const isStats = moduleKey === "dataStats";
  const meta = (previous && previous.meta) || {};
  const previousPath = previous && previous.path;
  if (isStats && (!previousPath || previousPath === "/data-stats")) {
    return "/data-stats";
  }

  let firstAccount = "";
  for (const group of routes) {
    if (resolveRouteModuleKey(group) !== moduleKey) continue;
    for (const child of group.children || []) {
      if (!child.meta || !child.meta.pt) continue;
      const path = `${group.path}/${child.path}`;
      if (!firstAccount) firstAccount = path;
      if (meta.id != null) {
        if (child.meta.id === meta.id && child.meta.date === meta.date) return path;
      } else if (path === previousPath) {
        return path;
      }
    }
  }
  return isStats ? "/data-stats" : firstAccount;
}
