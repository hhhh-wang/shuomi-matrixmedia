<template>
  <!-- 页面调整标记：硕米TV连接设置 · 默认站点与隐藏API · 2026-12-17 -->
  <el-card
    class="section-card canvas-settings"
    data-page-redesign="硕米TV连接设置-默认站点-隐藏API-20261217"
    shadow="never"
  >
    <div slot="header" class="card-header">
      <span>素材来源</span>
      <span class="canvas-status" role="status" :class="{ connected: connected && !busy && !dirty }">
        {{ statusText }}
      </span>
    </div>
    <el-form label-width="96px" size="small" :disabled="busy" @submit.native.prevent="run('save')">
      <el-form-item label="网页地址" for="canvas-site">
        <el-input id="canvas-site" ref="site" v-model.trim="siteUrl" placeholder="https://tv.shuomishengda.cn" clearable />
        <p class="hint">API 地址暂不单独配置，默认使用网页站点的 /api。</p>
        <p v-if="dirty && saved.siteUrl" class="hint">保存新地址后将断开原素材来源。</p>
      </el-form-item>
      <el-form-item>
        <el-button v-if="connected && !dirty" ref="identity" class="canvas-switch" :loading="action === 'switch'" @click="run('switch')">
          切换账号
        </el-button>
        <el-button v-else ref="identity" class="canvas-login" type="primary" :disabled="!siteUrl" :loading="loggingIn" @click="run('login')">
          登录硕米TV
        </el-button>
        <el-button class="canvas-save" :disabled="!siteUrl" :loading="action === 'save'" @click="run('save')">
          保存设置
        </el-button>
        <el-button class="canvas-check" :disabled="!saved.siteUrl || dirty" :loading="action === 'check'" @click="run('check')">
          检查连接
        </el-button>
        <el-button v-if="saved.siteUrl && !dirty" class="canvas-logout" type="text" :loading="action === 'logout'" @click="run('logout')">
          退出登录
        </el-button>
        <p v-if="loggingIn" class="hint">请在硕米TV窗口完成登录，关闭登录窗口即可取消。</p>
        <p v-else class="hint">此账号用于读取素材。发布时请在发布管理中选择目标账号。</p>
      </el-form-item>
    </el-form>
    <el-alert v-if="notice" :type="noticeType" :title="notice" show-icon :closable="false" />
    <section v-if="cacheDir" class="cache-info">
      <div class="card-header">
        <span>本机素材缓存</span>
        <el-button class="canvas-cache" size="small" icon="el-icon-folder-opened" :disabled="busy" @click="openCache">打开目录</el-button>
      </div>
      <p class="cache-path">{{ cacheDir }}</p>
      <p v-if="limits" class="hint">
        单个视频上限 {{ size(limits.video) }}，单张图片上限 {{ size(limits.image) }}，总容量上限 {{ size(limits.total) }}。
        手动清理时请保留编辑中、待发布和定时任务使用的文件。
      </p>
    </section>
  </el-card>
</template>

<script>
import { canvasApi } from "@/api/canvasIntegration";

const DEFAULT_CANVAS_SITE_URL = "https://tv.shuomishengda.cn";

export default {
  name: "CanvasSettings",
  data() {
    return {
      siteUrl: DEFAULT_CANVAS_SITE_URL,
      apiUrl: "",
      saved: { siteUrl: "", apiUrl: "" },
      cacheDir: "",
      limits: null,
      status: null,
      action: "",
      notice: "",
      noticeType: "info",
    };
  },
  computed: {
    defaultApi() {
      try {
        return new URL("/api", this.siteUrl).href;
      } catch (_) {
        return "";
      }
    },
    dirty() {
      return this.siteUrl !== this.saved.siteUrl || (this.apiUrl || this.defaultApi) !== this.saved.apiUrl;
    },
    busy() {
      return Boolean(this.action);
    },
    loggingIn() {
      return this.action === "login" || this.action === "switch";
    },
    connected() {
      return Boolean(this.status?.connected);
    },
    statusText() {
      if (this.loggingIn) return "等待登录…";
      if (this.action === "logout") return "正在退出…";
      if (this.busy) return "正在检查连接…";
      if (this.dirty) return "地址尚未保存";
      if (!this.siteUrl) return "未配置";
      if (!this.status) return "连接状态待确认";
      if (this.connected) return `已连接 · ${this.status.displayName}`;
      if (this.status.expired) return "登录已过期，请重新登录";
      return "未登录";
    },
  },
  mounted() {
    this.unsubscribe = canvasApi.onChange(() => {
      if (!this.busy) this.run("check");
      else if (this.action === "init" || this.action === "check") this.checkAgain = true;
    });
    this.run("init");
  },
  beforeDestroy() {
    this.unsubscribe();
  },
  methods: {
    size(bytes) {
      return bytes >= 1024 ** 3 ? `${bytes / 1024 ** 3} GiB` : `${bytes / 1024 ** 2} MiB`;
    },
    setAddresses({ siteUrl, apiUrl }) {
      this.saved = { siteUrl, apiUrl };
      this.siteUrl = siteUrl || DEFAULT_CANVAS_SITE_URL;
      // 默认 API 跟随网页地址，输入框只保留手动指定的地址。
      this.apiUrl = apiUrl === this.defaultApi ? "" : apiUrl;
    },
    async openCache() {
      try {
        await canvasApi.openCache();
      } catch (error) {
        this.$message.error(error.message);
      }
    },
    async run(action) {
      if (this.busy) return;
      const previousFocus = document.activeElement;
      const fromSettings = this.$el.contains(previousFocus);
      this.action = action;
      this.notice = "";
      this.noticeType = "info";
      try {
        if (action === "init") {
          const settings = await canvasApi.settings();
          this.cacheDir = settings.cacheDir;
          this.limits = settings.limits;
          this.setAddresses(settings);
          if (!this.saved.siteUrl) return;
        }
        if (action === "save" || this.loggingIn) {
          const saved = await canvasApi.save({ siteUrl: this.siteUrl, apiUrl: this.apiUrl });
          this.setAddresses(saved);
          if (action === "save") this.notice = "连接设置已保存";
        }
        if (this._isDestroyed) return;
        if (action === "logout" || action === "switch") {
          this.status = await canvasApi.logout();
          if (this.status.warning) {
            this.noticeType = "warning";
            this.notice = this.status.warning;
          }
          if (action === "logout" || this._isDestroyed) return;
        }
        this.status = this.loggingIn ? await canvasApi.login() : await canvasApi.check();
        if (this.status.cancelled) this.notice = this.notice || "已取消登录";
      } catch (error) {
        this.status = null;
        this.noticeType = "error";
        this.notice = error.message;
      } finally {
        this.action = "";
        if (this.checkAgain && !this._isDestroyed) {
          this.checkAgain = false;
          this.run("check");
        }
        this.$nextTick(() => {
          if (this._isDestroyed || this.busy) return;
          if (action === "init" && !this.siteUrl) this.$refs.site?.focus();
          else if (fromSettings && document.activeElement === document.body) {
            const target = previousFocus.isConnected && !previousFocus.disabled ? previousFocus : this.$refs.identity?.$el;
            target?.focus();
          }
        });
      }
    },
  },
};
</script>

<style scoped>
.canvas-settings .card-header {
  gap: 16px;
  flex-wrap: wrap;
  color: var(--text);
}
.canvas-settings .el-form {
  max-width: 800px;
}
.canvas-status, .hint {
  color: var(--text-2);
  font-size: 13px;
  font-weight: 400;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.connected {
  color: var(--ok);
}
.hint {
  margin: 6px 0 0;
}
.cache-info {
  border-top: 1px solid var(--line);
  margin-top: 16px;
  padding-top: 16px;
}
.cache-path {
  font-family: var(--font-mono);
  font-size: 13px;
  overflow-wrap: anywhere;
  user-select: text;
}
</style>
