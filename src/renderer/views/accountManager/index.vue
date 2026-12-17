<template>
  <!-- 页面改造标签：媒体平台管理 · 方案A · 2026-12-17 -->
  <div
    class="page-shell account-manager-page"
    data-page-redesign="媒体平台管理-方案A-20261217"
  >
    <div class="account-page-header">
      <div class="account-identity">
        <div class="account-avatar" aria-hidden="true">
          <i class="el-icon-s-platform"></i>
        </div>
        <div class="account-identity-copy">
          <div class="account-page-kicker">媒体平台管理</div>
          <h1 class="account-page-title">{{ accountDisplayName || title }}</h1>
          <div class="account-meta">
            <span class="account-meta-item platform-meta">
              <i class="el-icon-s-platform" aria-hidden="true"></i>
              {{ title }}
            </span>
            <span class="account-meta-item">
              <i class="el-icon-folder" aria-hidden="true"></i>
              {{ groupName }}
            </span>
          </div>
        </div>
      </div>
      <div class="account-header-actions">
        <el-button
          type="primary"
          icon="el-icon-monitor"
          :loading="opening"
          :disabled="openingChrome"
          @click="openLoginWindow"
        >
          打开登录窗口
        </el-button>
        <el-button
          v-if="title === '视频号'"
          icon="el-icon-connection"
          :loading="openingChrome"
          :disabled="opening"
          @click="openSphChromeLogin"
        >
          使用 Chrome 登录
        </el-button>
        <el-dropdown trigger="click" @command="handleAccountMenuCommand">
          <el-button class="account-more-button" aria-label="更多账号操作">
            更多<i class="el-icon-arrow-down el-icon--right" aria-hidden="true"></i>
          </el-button>
          <el-dropdown-menu slot="dropdown">
            <el-dropdown-item command="delete">
              <i class="el-icon-delete"></i>
              删除账号
            </el-dropdown-item>
          </el-dropdown-menu>
        </el-dropdown>
      </div>
    </div>

    <el-tabs v-model="activeTab" class="account-tabs">
      <el-tab-pane label="素材库" name="assets">
        <CanvasAssetGallery requester-key="gallery-account-manager" />
      </el-tab-pane>

      <el-tab-pane label="账号设置" name="settings">
        <div class="account-settings-grid">
          <el-card class="section-card login-card" shadow="never">
            <div slot="header" class="card-header">
              <span>登录信息</span>
              <el-tag size="mini" type="success">独立窗口</el-tag>
            </div>
            <div class="login-url-label">平台登录页面</div>
            <code class="login-url">{{ ptConfig[title] && ptConfig[title].index }}</code>
            <p v-if="title === '视频号'" class="section-muted login-hint">
              若内置窗口扫码后提示「没有可登录的视频号」，可使用页头的 Chrome 登录。鉴权通过后会自动同步到该账号，无需重复添加账号。
            </p>
          </el-card>

          <el-card class="section-card publish-card" shadow="never">
            <div slot="header" class="card-header">
              <span>发布设置</span>
              <el-tag v-if="isXhsPlatform && useRealBrowser" size="mini" type="success"
                >真实浏览器</el-tag
              >
              <el-tag v-else-if="defaultPublishToDraft" size="mini" type="warning"
                >默认草稿</el-tag
              >
            </div>
            <!-- 小红书平台：使用真实浏览器开关 -->
            <template v-if="isXhsPlatform">
              <p class="section-tip">
                开启后将使用本机安装的 Chrome 浏览器代替内置窗口进行发布，从根源上避免小红书 AI 自动化检测。
              </p>
              <el-form label-width="120px" class="form-block">
                <el-form-item label="使用真实浏览器">
                  <el-switch
                    v-model="useRealBrowser"
                    active-text="开启"
                    inactive-text="关闭"
                    @change="onUseRealBrowserChange"
                  />
                </el-form-item>

                <!-- Chrome 浏览器配置（开启真实浏览器后显示） -->
                <template v-if="useRealBrowser">
                  <el-form-item label="选择浏览器">
                    <div class="chrome-path-row">
                      <div v-if="chromeDisplayName" class="chrome-selected-app">
                        <span class="chrome-app-name">{{ chromeDisplayName }}</span>
                        <el-button size="mini" type="text" @click="browseChromePath">更换</el-button>
                      </div>
                      <el-button v-else size="small" icon="el-icon-folder-opened" @click="browseChromePath">
                        选择 Chrome 浏览器
                      </el-button>
                      <el-button size="small" type="info" plain @click="autoDetectChrome">自动检测</el-button>
                      <el-button
                        v-if="chromePath"
                        size="small"
                        type="success"
                        plain
                        :loading="testingChrome"
                        @click="testChromeConnection"
                      >
                        测试连接
                      </el-button>
                    </div>
                    <div v-if="chromeTestResult" class="chrome-test-row">
                      <span class="chrome-test-result" :class="chromeTestResult.ok ? 'test-ok' : 'test-fail'">
                        {{ chromeTestResult.ok ? '✅ 连接成功 ' + (chromeTestResult.version || '') : '❌ ' + chromeTestResult.error }}
                      </span>
                    </div>
                    <p v-if="chromePath" class="chrome-path-detail">{{ chromePath }}</p>
                  </el-form-item>
                  <el-form-item>
                    <p class="section-help">
                      点击「自动检测」自动查找本机浏览器，或手动「选择」应用程序。配置后可测试连接。
                    </p>
                  </el-form-item>
                </template>

                <el-form-item>
                  <el-button
                    type="primary"
                    :loading="savingPublishSettings"
                    @click="savePublishSettings"
                  >
                    保存发布设置
                  </el-button>
                </el-form-item>
              </el-form>
            </template>
            <!-- 其他平台：默认发布到草稿 -->
            <template v-else>
              <p class="section-tip">开启后，该账号在视频发布时会优先保存到草稿。</p>
              <el-form label-width="120px" class="form-block">
                <el-form-item label="默认发布到草稿">
                  <el-switch
                    v-model="defaultPublishToDraft"
                    active-text="开启"
                    inactive-text="关闭"
                  />
                </el-form-item>
                <el-form-item>
                  <el-button
                    type="primary"
                    :loading="savingPublishSettings"
                    @click="savePublishSettings"
                  >
                    保存发布设置
                  </el-button>
                </el-form-item>
              </el-form>
            </template>
          </el-card>
        </div>
      </el-tab-pane>

      <el-tab-pane label="代理配置" name="proxy">
        <el-card class="section-card proxy-card" shadow="never">
          <div slot="header" class="card-header">
            <span>发布代理</span>
            <span v-if="proxyDisplay" class="card-sub proxy-display">{{ proxyDisplay }}</span>
          </div>
          <p class="section-tip proxy-summary">
            已启用的第一个代理将用于此账号的登录窗口与视频发布。
          </p>
          <details class="proxy-help">
            <summary>代理格式与配置说明</summary>
            <div class="proxy-help-content">
              <p>
                支持 <code>http://host:port</code>、<code>http://user:pass@host:port</code>、
                <code>socks5://host:port</code>、<code>socks5://user:pass@host:port</code>。
                带认证的代理会自动走本地代理桥。
              </p>
              <p>
                也支持直接粘贴<b>悟空代理</b>的「IP|端口|账号|密码」格式，保存时自动转换。还没有代理时，可在
                <el-link
                  type="primary"
                  :underline="false"
                  href="https://www.wukongdaili.com/register?code=W2DGT7"
                  target="_blank"
                >
                  悟空代理
                </el-link>
                的「隧道代理」中复制配置。
              </p>
            </div>
          </details>

          <div class="proxy-list-heading">
            <span>代理列表</span>
            <el-button type="primary" plain size="small" icon="el-icon-plus" @click="addProxy">
              添加代理配置
            </el-button>
          </div>
          <div v-if="proxyList.length" class="proxy-list">
            <div
              v-for="(item, index) in proxyList"
              :key="index"
              class="proxy-row"
            >
              <el-switch
                v-model="item.enabled"
                active-text="启用"
                inactive-text="关闭"
              />
              <el-input
                v-model="item.url"
                class="proxy-input"
                placeholder="输入代理地址或 IP|端口|账号|密码"
                clearable
              />
              <el-button
                type="text"
                class="proxy-remove"
                icon="el-icon-delete"
                @click="removeProxy(index)"
              >
                删除
              </el-button>
            </div>
          </div>
          <div v-else class="proxy-empty">
            尚未添加代理配置
          </div>
          <div class="proxy-footer">
            <el-button
              type="primary"
              :loading="savingProxy"
              @click="saveProxyConfig"
            >
              保存代理配置
            </el-button>
          </div>
        </el-card>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import { ipcRenderer } from "electron";
import ptConfig from "@/utils/configUrl";
import dataRequest from "@/utils/dataRequest";
import openLoginWindow from "@/utils/openLoginWindow";
import CanvasAssetGallery from "@/components/canvas/CanvasAssetGallery.vue";
import { usePermissionStore } from "@/store/permission";
import {
  normalizeAccountProxy,
  getAccountProxyDisplay,
} from "../../../shared/accountProxy.js";
import {
  normalizeAccountPublishSettings,
  updateAccountTreePublishSettings,
} from "../../../shared/accountPublishSettings.js";
import {
  buildAccountPartitionOf,
  recordGroupOf,
  recordAccountNameOf,
  recordAccountKeyOf,
} from "../../../shared/accountIdentity.js";
import { isXhsPlatform } from "../../../shared/xhsPublishPolicy.js";

export default {
  components: { CanvasAssetGallery },
  data() {
    return {
      ptConfig,
      activeTab: "assets",
      partition: "persist:",
      title: "",
      urldata: {},
      opening: false,
      openingChrome: false,
      proxyList: [],
      savingProxy: false,
      defaultPublishToDraft: false,
      useRealBrowser: false,
      savingPublishSettings: false,
      // Chrome 路径配置
      chromePath: "",
      chromeDisplayName: "",
      testingChrome: false,
      chromeTestResult: null,
    };
  },

  computed: {
    isXhsPlatform() {
      return isXhsPlatform(this.title);
    },
    proxyDisplay() {
      const display = getAccountProxyDisplay({ proxies: this.proxyList });
      return display ? "当前：" + display : "";
    },
    // 新分组模型：分组名与账号显示名（老数据回退历史 phone 规则）
    groupName() {
      return recordGroupOf(this.urldata || {});
    },
    accountDisplayName() {
      return recordAccountNameOf(this.urldata || {});
    },
  },

  mounted() {
    this.syncRouteMeta(this.$route);
  },
  methods: {
    handleAccountMenuCommand(command) {
      if (command === "delete") this.deleteData();
    },
    syncRouteMeta(route) {
      this.urldata = route.meta;
      // partition 按账号记录的 accountKey 拼装（老数据回退历史 phone 前缀）
      this.partition = buildAccountPartitionOf(route.meta, route.meta.title);
      this.title = route.meta.title;
      this.loadProxyFromMeta();
      this.loadPublishSettingsFromMeta();
    },
    loadProxyFromMeta() {
      const proxy = (this.urldata && this.urldata.proxy) || {};
      const source = Array.isArray(proxy.proxies)
        ? proxy.proxies
        : proxy && (proxy.enabled || proxy.url)
        ? [proxy]
        : [];
      this.proxyList = source.map((item) => ({
        enabled: Boolean(item && item.enabled),
        url: String((item && item.url) || ""),
      }));
    },
    loadPublishSettingsFromMeta() {
      const settings = normalizeAccountPublishSettings(this.urldata || {});
      this.defaultPublishToDraft = settings.defaultPublishToDraft;
      this.useRealBrowser = settings.useRealBrowser;
      this.chromeTestResult = null;
      // 异步加载全局 Chrome 路径配置
      ipcRenderer.invoke("chrome:getPath").then((res) => {
        this.chromePath = (res && res.path) || "";
        this.chromeDisplayName = (res && res.displayName) || "";
      }).catch(() => {});
    },
    async savePublishSettings() {
      if (this.savingPublishSettings) return;
      // 保存期间可能切换工作区。保留提交时的记录和表单值，避免回写新页面。
      const account = this.urldata;
      const settings = normalizeAccountPublishSettings({
        defaultPublishToDraft: this.defaultPublishToDraft,
        useRealBrowser: this.useRealBrowser,
      });
      if (!account.id || !account.date) {
        this.$message.error("账号记录缺少 id/date，无法保存发布设置");
        return;
      }
      // 开启真实浏览器时，必须先配置并测试 Chrome 路径
      if (this.useRealBrowser && !this.chromePath) {
        this.$message.warning("请先配置 Chrome 浏览器路径");
        return;
      }
      this.savingPublishSettings = true;
      try {
        // 保存全局 Chrome 路径（所有账号共用）
        if (this.chromePath) {
          await ipcRenderer.invoke("chrome:setPath", this.chromePath);
        }
        const res = await dataRequest({
          type: "update",
          fileName: "account",
          item: {
            id: account.id,
            date: account.date,
            ...settings,
          },
        });
        if (!res || res.success === false) {
          this.$message.error((res && res.message) || "保存发布设置失败");
          return;
        }
        Object.assign(account, settings);
        this.syncAccountTreePublishSettings(account, settings);
        this.$message.success("发布设置已保存");
      } catch (e) {
        this.$message.error(
          "保存发布设置失败：" + (e && e.message ? e.message : e)
        );
      } finally {
        this.savingPublishSettings = false;
      }
    },
    syncAccountTreePublishSettings(account, settings) {
      try {
        const raw = localStorage.getItem("accountTree");
        const tree = raw ? JSON.parse(raw) : {};
        const nextTree = updateAccountTreePublishSettings(tree, {
          phone: account.phone,
          accountKey: recordAccountKeyOf(account),
          pt: account.pt,
          ...settings,
        });
        localStorage.setItem("accountTree", JSON.stringify(nextTree));
      } catch (e) {
        console.warn("同步账号树发布设置失败:", e && e.message);
      }
    },

    // ── Chrome 浏览器配置 ──────────────────────────────────────
    /** 开启真实浏览器开关时，自动检测 Chrome 路径（仅当尚未配置时） */
    async onUseRealBrowserChange(enabled) {
      if (enabled && !this.chromePath) {
        await this.autoDetectChrome();
      }
    },
    _setChromeResult(res) {
      if (!res) return;
      this.chromePath = res.path || "";
      this.chromeDisplayName = res.displayName || "";
      this.chromeTestResult = null;
    },
    async browseChromePath() {
      try {
        const result = await ipcRenderer.invoke("chrome:browse");
        if (result && result.path) {
          if (result.error) {
            this.$message.warning(result.error);
          }
          this._setChromeResult(result);
        }
      } catch (e) {
        this.$message.error("选择失败: " + (e.message || e));
      }
    },
    async autoDetectChrome() {
      try {
        const result = await ipcRenderer.invoke("chrome:autoDetect");
        if (result && result.path) {
          this._setChromeResult(result);
          this.$message.success("已检测到: " + (result.displayName || result.path));
        } else {
          this.$message.warning("未能自动检测到 Chrome，请手动选择应用程序");
        }
      } catch (e) {
        this.$message.error("自动检测失败: " + (e.message || e));
      }
    },
    async testChromeConnection() {
      if (!this.chromePath) {
        this.$message.warning("请先选择 Chrome 浏览器");
        return;
      }
      this.testingChrome = true;
      this.chromeTestResult = null;
      try {
        const result = await ipcRenderer.invoke("chrome:test", this.chromePath);
        this.chromeTestResult = result;
        if (result.ok) {
          this.$message.success("Chrome 连接成功: " + (result.version || ""));
        } else {
          this.$message.error("连接失败: " + result.error);
        }
      } catch (e) {
        this.chromeTestResult = { ok: false, error: e.message || String(e) };
        this.$message.error("测试失败: " + (e.message || e));
      } finally {
        this.testingChrome = false;
      }
    },
    async saveProxyConfig() {
      if (this.savingProxy) return;
      const account = this.urldata;
      const normalized = normalizeAccountProxy({
        proxies: this.proxyList,
      });
      if (!normalized.ok) {
        this.$message.warning(normalized.error || "代理配置无效");
        return;
      }
      if (!account.id || !account.date) {
        this.$message.error("账号记录缺少 id/date，无法保存代理");
        return;
      }
      this.savingProxy = true;
      try {
        const res = await dataRequest({
          type: "update",
          fileName: "account",
          item: {
            id: account.id,
            date: account.date,
            proxy: normalized.value,
          },
        });
        if (!res || res.success === false) {
          this.$message.error((res && res.message) || "保存代理失败");
          return;
        }
        account.proxy = normalized.value;
        if (this.urldata === account) {
          this.proxyList = normalized.value.proxies.map((item) => ({ ...item }));
          this.warnSharedLoginProxyConflict(normalized.value);
        }
        this.$message.success("代理配置已保存");
        await usePermissionStore().GenerateRoutes();
      } catch (e) {
        this.$message.error(
          "保存代理失败：" + (e && e.message ? e.message : e)
        );
      } finally {
        this.savingProxy = false;
      }
    },
    /**
     * 挤掉线防线：同一平台账号（accountKey 相同）跨分组共享登录态，
     * 若各分组的代理出口不一致，平台会看到同一会话双 IP，触发风控互踢。
     * 保存代理后做一次只读巡检，发现冲突仅提示、不阻断。
     */
    warnSharedLoginProxyConflict(proxy) {
      try {
        const raw = localStorage.getItem("accountTree");
        const tree = raw ? JSON.parse(raw) : {};
        const myKey = recordAccountKeyOf(this.urldata || {});
        const myPt = this.title;
        if (!myKey || !myPt) return;
        const myDisplay = getAccountProxyDisplay(proxy);
        Object.keys(tree).forEach((groupName) => {
          ((tree[groupName] && tree[groupName].children) || []).forEach(
            (child) => {
              const meta = (child && child.meta) || {};
              if (String(meta.pt || "") !== myPt) return;
              if (recordAccountKeyOf(meta) !== myKey) return;
              if (recordGroupOf(meta) === this.groupName) return;
              const otherDisplay = getAccountProxyDisplay(meta.proxy);
              if (otherDisplay !== myDisplay) {
                this.$message({
                  type: "warning",
                  duration: 8000,
                  message: `该账号在分组「${groupName}」的代理为「${otherDisplay || "直连"}」，与当前「${myDisplay || "直连"}」不一致：共享登录态会因出口 IP 变化被平台风控互踢，建议两处配置相同代理`,
                });
              }
            }
          );
        });
      } catch (e) {
        /* 巡检失败不影响保存 */
      }
    },

    addProxy() {
      this.proxyList.push({ enabled: true, url: "" });
    },
    removeProxy(index) {
      this.proxyList.splice(index, 1);
    },
    async openSphChromeLogin() {
      if (this.opening || this.openingChrome || this.title !== "视频号") return;
      this.openingChrome = true;
      try {
        const result = await ipcRenderer.invoke("open-sph-chrome-login", {
          partition: this.partition, phone: this.urldata.phone,
        });
        if (result && result.ok) this.$message.success(result.message);
        else this.$message.error((result && result.message) || "Chrome 登录未完成");
      } catch (_) {
        this.$message.error("Chrome 登录未完成，请重试");
      } finally {
        this.openingChrome = false;
      }
    },
    async openLoginWindow() {
      if (this.opening || this.openingChrome) return;
      if (!this.ptConfig[this.title]) {
        this.$message.error("未找到平台配置：" + this.title);
        return;
      }

      // 小红书 + 开启真实浏览器：通过 puppeteer-core 启动本机 Chrome，
      // 与发布流程共享同一个 userDataDir，登录态自动复用到发布
      if (this.isXhsPlatform && this.useRealBrowser) {
        this.opening = true;
        try {
          const result = await ipcRenderer.invoke("open-xhs-real-chrome-login", {
            url: this.ptConfig[this.title].index,
          });
          if (!result || result.ok === false) {
            this.$message.error((result && result.message) || "打开真实浏览器失败");
          } else if (result.reused) {
            this.$message.info("已切换到已打开的 Chrome 窗口");
          } else {
            this.$message.success("已在真实浏览器中打开小红书");
          }
        } catch (e) {
          this.$message.error(
            "打开真实浏览器失败：" + (e && e.message ? e.message : e)
          );
        } finally {
          this.opening = false;
        }
        return;
      }

      this.opening = true;
      try {
        const result = await openLoginWindow({
          partition: this.partition,
          url: this.ptConfig[this.title].index,
          pt: this.title,
          phone: this.urldata.phone,
        });
        if (!result || result.ok === false) {
          this.$message.error((result && result.message) || "打开登录窗口失败");
        } else if (result.reused) {
          this.$message.info("已切换到已打开的登录窗口");
        }
      } catch (e) {
        this.$message.error(
          "打开登录窗口失败：" + (e && e.message ? e.message : e)
        );
      } finally {
        this.opening = false;
      }
    },
    deleteData() {
      const account = this.urldata;
      this.$confirm("此操作将永久删除该数据, 是否继续?", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning",
      }).then(async () => {
        const result = await dataRequest({
          type: "delete",
          fileName: "account",
          item: account,
        });
        if (!result || result.success === false) {
          this.$message.error((result && result.message) || "删除账号失败");
          return;
        }
        await usePermissionStore().GenerateRoutes();
        this.$message.success("删除成功!");
      }).catch((error) => {
        if (error !== "cancel" && error !== "close") this.$message.error(error.message || "更新账号列表失败");
      });
    },
  },
};
</script>

<style scoped lang="scss">
.account-page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 22px;
  padding: 18px 20px;
  border: 1px solid var(--line, #e4e7ed);
  border-radius: 14px;
  background: var(--card, #ffffff);
}

.account-identity {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.account-avatar {
  display: flex;
  width: 48px;
  height: 48px;
  align-items: center;
  justify-content: center;
  flex: 0 0 48px;
  border-radius: 14px;
  color: var(--acc, #409eff);
  background: var(--acc-soft, #ecf5ff);
  font-size: 22px;
}

.account-identity-copy {
  min-width: 0;
}

.account-page-kicker {
  margin-bottom: 3px;
  color: var(--text-2, #909399);
  font-size: 12px;
}

.account-page-title {
  margin: 0;
  overflow: hidden;
  color: var(--text, #303133);
  font-size: 20px;
  font-weight: 650;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.account-meta-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 280px;
  overflow: hidden;
  padding: 4px 9px;
  border: 1px solid var(--line, #e4e7ed);
  border-radius: 999px;
  color: var(--text-2, #606266);
  background: var(--bg-soft, #f5f7fa);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.platform-meta {
  color: var(--acc, #409eff);
  border-color: var(--acc-soft, #d9ecff);
  background: var(--acc-soft, #ecf5ff);
}

.account-header-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 8px;
}

.account-more-button {
  color: var(--text-2, #606266);
  border-color: var(--line, #dcdfe6);
  background: var(--card, #ffffff);
}

.account-tabs {
  min-width: 0;

  ::v-deep .el-tabs__header {
    margin: 0 0 18px;
    border-bottom: 1px solid var(--line, #e4e7ed);
  }

  ::v-deep .el-tabs__nav-wrap::after {
    height: 1px;
    background: var(--line, #e4e7ed);
  }

  ::v-deep .el-tabs__item {
    height: 48px;
    padding: 0 20px;
    color: var(--text-2, #606266);
    font-size: 14px;
    line-height: 48px;
  }

  ::v-deep .el-tabs__item:hover,
  ::v-deep .el-tabs__item.is-active {
    color: var(--acc, #409eff);
  }

  ::v-deep .el-tabs__item.is-active {
    font-weight: 600;
  }

  ::v-deep .el-tabs__active-bar {
    height: 3px;
    border-radius: 3px 3px 0 0;
    background: var(--acc, #409eff);
  }

  ::v-deep .el-tabs__content {
    overflow: visible;
  }

  ::v-deep .canvas-asset-gallery {
    margin-top: 0;
  }
}

.account-settings-grid {
  display: grid;
  grid-template-columns: minmax(240px, 0.8fr) minmax(0, 1.5fr);
  align-items: start;
  gap: 16px;
}

.account-manager-page ::v-deep .section-card {
  margin-bottom: 0;
  overflow: hidden;
  border-color: var(--line, #e4e7ed);
  border-radius: 12px;
  background: var(--card, #ffffff);
}

.account-manager-page ::v-deep .section-card .el-card__header {
  padding: 14px 18px;
  border-bottom-color: var(--line, #e4e7ed);
  background: var(--bg-soft, #fafafa);
}

.account-manager-page ::v-deep .section-card .el-card__body {
  padding: 18px;
}

.account-manager-page ::v-deep .card-header {
  color: var(--text, #303133);
  font-size: 14px;
}

.section-tip {
  margin: 0 0 12px;
  color: var(--text-2, #606266);
  font-size: 13px;
  line-height: 1.6;
}

.section-help {
  margin: 0;
  color: var(--text-2, #909399);
  font-size: 12px;
  line-height: 1.6;
}

.section-muted {
  margin: 0;
  color: var(--text-2, #909399);
  font-size: 12px;
  line-height: 1.6;
}

.login-url-label {
  margin-bottom: 8px;
  color: var(--text-2, #606266);
  font-size: 12px;
}

.login-url {
  display: block;
  overflow-wrap: anywhere;
  padding: 9px 11px;
  border: 1px solid var(--line, #e4e7ed);
  border-radius: 8px;
  color: var(--text, #303133);
  background: var(--bg-soft, #f5f7fa);
  font-size: 12px;
}

.login-hint {
  margin-top: 12px;
}

.form-block {
  margin-top: 4px;
}

.chrome-path-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.chrome-selected-app {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border: 1px solid var(--line, #e1f3d8);
  border-radius: 8px;
  background: var(--bg-soft, #f0f9eb);
}

.chrome-app-name {
  color: var(--ok, #67c23a);
  font-size: 13px;
  font-weight: 600;
}

.chrome-path-detail {
  margin: 6px 0 0;
  overflow-wrap: anywhere;
  color: var(--text-2, #909399);
  font-size: 11px;
}

.chrome-test-row {
  margin-top: 8px;
}

.chrome-test-result {
  font-size: 13px;
}

.chrome-test-result.test-ok {
  color: var(--ok, #67c23a);
}

.chrome-test-result.test-fail {
  color: var(--err, #f56c6c);
}

.proxy-display {
  max-width: 50%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.proxy-summary {
  margin-bottom: 14px;
}

.proxy-help {
  margin-bottom: 22px;
  padding: 11px 14px;
  border: 1px solid var(--line, #e4e7ed);
  border-radius: 9px;
  color: var(--text-2, #606266);
  background: var(--bg-soft, #f5f7fa);
  font-size: 13px;
}

.proxy-help summary {
  cursor: pointer;
  color: var(--text, #303133);
  font-weight: 500;
}

.proxy-help-content {
  padding-top: 10px;
  line-height: 1.7;
}

.proxy-help-content p {
  margin: 0 0 8px;
}

.proxy-help-content p:last-child {
  margin-bottom: 0;
}

code {
  overflow-wrap: anywhere;
  padding: 2px 5px;
  border-radius: 4px;
  color: var(--text, #303133);
  background: var(--bg-soft, #f4f4f5);
  font-size: 12px;
}

.proxy-list-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  color: var(--text, #303133);
  font-size: 13px;
  font-weight: 600;
}

.proxy-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.proxy-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--line, #e4e7ed);
  border-radius: 9px;
  background: var(--card, #ffffff);
}

.proxy-input {
  flex: 1;
  min-width: 260px;
}

.proxy-remove {
  color: var(--err, #f56c6c);
}

.proxy-empty {
  padding: 26px 16px;
  border: 1px dashed var(--line, #dcdfe6);
  border-radius: 9px;
  color: var(--text-2, #909399);
  background: var(--bg-soft, #fafafa);
  font-size: 13px;
  text-align: center;
}

.proxy-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

@media (max-width: 1100px) {
  .account-settings-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 760px) {
  .account-page-header {
    align-items: flex-start;
    flex-direction: column;
    gap: 16px;
    padding: 16px;
  }

  .account-header-actions {
    justify-content: flex-start;
    width: 100%;
  }

  .account-meta-item {
    max-width: 220px;
  }

  .account-tabs ::v-deep .el-tabs__item {
    padding: 0 14px;
  }

  .account-manager-page ::v-deep .section-card .el-card__body {
    padding: 15px;
  }

  .proxy-row {
    align-items: stretch;
  }

  .proxy-input {
    min-width: min(100%, 220px);
  }
}
</style>
