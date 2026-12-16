import { ipcRenderer } from "electron";

async function invoke(name, ...args) {
  const result = await ipcRenderer.invoke(`canvas:${name}`, ...args);
  if (result.ok) return result.data;
  throw Object.assign(new Error(result.message), { code: result.code });
}

function listen(name, update) {
  const listener = (_event, value) => update(value);
  ipcRenderer.on(`canvas:${name}`, listener);
  return () => ipcRenderer.removeListener(`canvas:${name}`, listener);
}

export const canvasApi = {
  settings: () => invoke("settings"),
  save: ({ siteUrl, apiUrl }) => invoke("save", { siteUrl, apiUrl }),
  check: () => invoke("check"),
  login: () => invoke("login"),
  logout: () => invoke("logout"),
  openCache: () => invoke("openCache"),
  list: ({ kind, page, pageSize, q }) => invoke("list", { kind, page, pageSize, q }),
  detail: (id) => invoke("detail", id),
  download: (id) => invoke("download", id),
  cancel: () => invoke("cancel"),
  onChange: (update) => listen("changed", update),
  onProgress: (update) => listen("progress", update),
};
