<template>
  <el-dialog
    class="canvas-picker"
    :title="configuring ? '硕米TV 连接' : '从硕米TV导入'"
    width="min(860px, 94vw)"
    top="6vh"
    append-to-body
    :visible.sync="visible"
    :close-on-click-modal="false"
    @opened="focusPicker"
    @close="leave"
  >
    <CanvasSettings v-if="configuring" />
    <div v-else class="source-row">
      <span role="status">{{ connectionLabel }}</span>
      <div>
        <el-button type="text" :disabled="busy || loading" @click="refresh">重新检查</el-button>
        <el-button ref="settings" type="text" :disabled="busy" @click="configure">连接设置</el-button>
      </div>
    </div>
    <template v-if="!configuring && connection.connected">
      <div class="filters">
        <el-radio-group v-if="!imageOnly" v-model="kind" size="small" :disabled="busy" @change="changeKind">
          <el-radio-button label="video">视频</el-radio-button>
          <el-radio-button label="text">文本</el-radio-button>
          <el-radio-button label="image">图片</el-radio-button>
        </el-radio-group>
        <el-input
          ref="search"
          v-model="query"
          placeholder="搜索素材"
          size="small"
          maxlength="256"
          clearable
          :disabled="busy"
          @clear="search"
          @keyup.enter.native="search"
        >
          <el-button slot="append" :disabled="busy" @click="search">搜索</el-button>
        </el-input>
      </div>
      <div v-if="kind === 'text'" class="destination">
        <span>文章平台</span>
        <el-radio-group v-model="platform" :disabled="busy">
          <el-radio label="掘金">掘金</el-radio>
          <el-radio label="百家号">百家号</el-radio>
        </el-radio-group>
        <span class="muted">头条请从“发布文章”选择本地文档</span>
      </div>
      <div v-if="kind === 'image'" class="destination">
        <span>图片用途</span>
        <span v-if="imageOnly">{{ imageUses[imageTarget] }}</span>
        <el-radio-group v-else v-model="imageTarget" :disabled="busy">
          <el-radio v-for="(label, key) in imageUses" :key="key" :label="key">{{ label }}</el-radio>
        </el-radio-group>
      </div>
      <div ref="results" class="results" :aria-busy="loading">
        <div v-if="loading" class="empty" role="status">正在读取素材…</div>
        <div v-else-if="!rows.length && !error" class="empty">
          {{ keyword ? '没有匹配的素材，请更换搜索词。' : '暂无此类素材，请先在硕米TV完成同步。' }}
        </div>
        <button
          v-for="row in rows"
          :key="row.id"
          type="button"
          class="asset-row"
          :aria-pressed="selected === row"
          :disabled="busy || row.status !== 'ready'"
          @click="select(row)"
        >
          <span class="asset-preview" :aria-label="previewLabel(row)">
            <img
              v-if="row.thumbnailDataUrl && thumbnailStates[assetKey(row)] !== 'failed'"
              :src="row.thumbnailDataUrl"
              alt=""
              loading="lazy"
              @load="setThumbnailState(assetKey(row), 'loaded')"
              @error="setThumbnailState(assetKey(row), 'failed')"
            >
            <i v-else :class="icons[row.kind]" aria-hidden="true" />
            <span v-if="row.thumbnailDataUrl && thumbnailStates[assetKey(row)] !== 'loaded' && thumbnailStates[assetKey(row)] !== 'failed'" class="preview-status">
              预览加载中
            </span>
            <span v-else-if="thumbnailLabel(row)" class="preview-status">{{ thumbnailLabel(row) }}</span>
          </span>
          <span class="name">{{ row.title || '未命名素材' }}</span>
          <span class="muted">{{ facts(row) }}</span>
          <span v-if="row.status !== 'ready'" class="unavailable">{{ row.statusText }}</span>
          <i v-else :class="selected === row ? 'el-icon-success' : 'el-icon-circle-check'" aria-hidden="true" />
        </button>
      </div>
      <el-pagination
        v-if="total"
        small
        layout="total, prev, pager, next"
        :current-page="page"
        :page-size="pageSize"
        :total="total"
        :disabled="busy"
        @current-change="load"
      />
    </template>
    <el-alert v-if="!configuring && error" type="error" :title="error" :closable="false" show-icon />
    <div slot="footer" class="actions">
      <div v-if="!configuring && busy" role="status">
        <span v-if="kind === 'text'">正在读取正文…</span>
        <span v-else>正在下载 {{ bytes(received) }}{{ expected ? ' / ' + bytes(expected) : '' }}</span>
      </div>
      <el-button @click="visible = false">{{ busy && kind !== 'text' ? '取消下载' : '取消' }}</el-button>
      <el-button v-if="configuring" ref="back" type="primary" @click="backToImages">返回选图</el-button>
      <el-button v-else-if="connection.connected" class="canvas-import" type="primary" :loading="busy" :disabled="!selected" @click="useAsset">
        {{ kind === 'text' ? '导入正文' : kind === 'image' ? '使用图片' : '导入视频' }}
      </el-button>
    </div>
  </el-dialog>
</template>

<script>
import { canvasApi } from "@/api/canvasIntegration.js";
import { canvasTextError } from "../../../shared/canvasPublishPrefill.js";
import CanvasSettings from "./CanvasSettings.vue";

export default {
  name: "CanvasAssetPicker",
  components: { CanvasSettings },
  props: { applyAsset: { type: Function, required: true } },
  data() {
    return {
      visible: false,
      connection: {},
      kind: "video",
      platform: "掘金",
      imageOnly: false,
      configuring: false,
      imageTarget: "video-cover",
      imageUses: { "video-cover": "视频封面", "article-cover": "文章封面", "article-inline": "百家号正文插图" },
      icons: { video: "el-icon-video-camera", text: "el-icon-document", image: "el-icon-picture-outline" },
      page: 1,
      pageSize: 20,
      total: 0,
      query: "",
      keyword: "",
      rows: [],
      selected: null,
      thumbnailStates: {},
      received: 0,
      expected: 0,
      loading: false,
      busy: false,
      error: "",
      sequence: 0,
      requesterKey: "asset-picker",
    };
  },
  computed: {
    connectionLabel() {
      if (this.connection.connected) return `素材账号　${this.connection.displayName}`;
      if (this.loading) return "正在检查硕米TV连接…";
      if (this.connection.expired) return "登录已过期，请到连接设置重新登录。";
      if (this.error) return "暂时无法读取素材";
      return this.connection.configured ? "请到连接设置登录硕米TV。" : "请先在连接设置中填写硕米TV地址。";
    },
  },
  deactivated() {
    this.visible = false;
  },
  beforeDestroy() {
    this.leave();
  },
  methods: {
    open(managementKind, target) {
      if (this.visible) return;
      this.opener = document.activeElement;
      this.imageOnly = Boolean(target);
      const article = managementKind === "article";
      this.kind = target ? "image" : article ? "text" : "video";
      this.imageTarget = target || (article ? "article-cover" : "video-cover");
      this.platform = "掘金";
      this.visible = true;
      this.offProgress = canvasApi.onProgress(({ id, received, total }) => {
        if (this.busy && this.selected?.id === id) {
          this.received = received;
          this.expected = total;
        }
      });
      this.offChange = canvasApi.onChange(this.refresh);
      this.refresh();
    },
    focusPicker() {
      if (this.$refs.search) this.$refs.search.focus();
      else this.$refs.settings?.$el.focus();
    },
    leave() {
      if (!this.offChange) return;
      this.sequence++;
      this.offChange();
      this.offProgress?.();
      this.offChange = null;
      this.offProgress = null;
      this.configuring = false;
      if (this.busy || this.loading) canvasApi.cancel(this.requesterKey).catch(() => {});
      this.connection = {};
      this.rows = [];
      this.thumbnailStates = {};
      this.selected = null;
      this.loading = false;
      this.busy = false;
      this.received = 0;
      this.expected = 0;
      this.error = "";
      if (this.opener?.isConnected) this.opener.focus();
      this.opener = null;
    },
    configure() {
      this.configuring = true;
      this.sequence++;
      if (this.loading) canvasApi.cancel(this.requesterKey).catch(() => {});
      this.loading = false;
      this.rows = [];
      this.thumbnailStates = {};
      this.selected = null;
      this.$nextTick(() => this.$refs.back?.$el.focus());
    },
    async backToImages() {
      this.configuring = false;
      await this.refresh();
      if (this.visible) this.$nextTick(this.focusPicker);
    },
    async refresh() {
      if (this.configuring) return;
      const sequence = ++this.sequence;
      this.connection = {};
      this.rows = [];
      this.thumbnailStates = {};
      this.selected = null;
      this.total = 0;
      this.error = "";
      this.query = "";
      this.busy = false;
      this.loading = true;
      try {
        const connection = await canvasApi.check();
        if (sequence !== this.sequence) return;
        this.connection = connection;
        this.loading = false;
        if (connection.connected) this.search();
      } catch (error) {
        if (sequence !== this.sequence) return;
        this.loading = false;
        this.error = error.message;
      }
    },
    changeKind() {
      this.query = "";
      this.search();
    },
    search() {
      this.keyword = this.query.trim();
      this.load(1);
    },
    async load(page) {
      if (this.busy || !this.connection.connected) return;
      const sequence = ++this.sequence;
      this.page = page;
      this.rows = [];
      this.thumbnailStates = {};
      this.selected = null;
      this.error = "";
      this.loading = true;
      try {
        const result = await canvasApi.list({
          kind: this.kind, page, pageSize: this.pageSize, q: this.keyword, requesterKey: this.requesterKey,
        });
        if (sequence !== this.sequence) return;
        this.rows = result.assets;
        this.thumbnailStates = {};
        this.total = result.total;
        if (this.$refs.results) this.$refs.results.scrollTop = 0;
      } catch (error) {
        if (sequence === this.sequence) {
          this.total = 0;
          this.error = error.message;
        }
      } finally {
        if (sequence === this.sequence) this.loading = false;
      }
    },
    select(row) {
      this.error = "";
      this.selected = row;
    },
    async useAsset() {
      if (this.busy || !this.selected) return;
      const sequence = ++this.sequence;
      const { id, kind } = this.selected;
      this.busy = true;
      this.error = "";
      this.received = 0;
      this.expected = this.selected.size;
      try {
        const data = kind === "text"
          ? await canvasApi.detail(id, this.requesterKey)
          : await canvasApi.download(id, this.requesterKey);
        if (sequence !== this.sequence || !this.visible) return;
        if (data.kind !== kind || data.status !== "ready") {
          this.error = "素材已变更，请重新检查后选择。";
          return;
        }
        if (kind === "text") {
          this.error = canvasTextError({ ...data, platform: this.platform });
          if (this.error) return;
        }
        const applied = this.applyAsset({
          ...data, platform: this.platform, returnFocus: this.opener,
          imageTarget: this.imageTarget, fromEditor: this.imageOnly,
        });
        if (!applied) {
          this.error = "无法填入当前编辑器，请检查素材与平台选项。";
          return;
        }
        if (!this.imageOnly) this.opener = null;
        this.visible = false;
      } catch (error) {
        if (sequence === this.sequence) this.error = error.message;
      } finally {
        if (sequence === this.sequence) this.busy = false;
      }
    },
    bytes(size) {
      if (!size) return "0 B";
      const unit = Math.min(Math.floor(Math.log2(size) / 10), 3);
      return `${(size / 1024 ** unit).toFixed(unit ? 1 : 0)} ${["B", "KiB", "MiB", "GiB"][unit]}`;
    },
    facts(asset) {
      const items = [];
      if (asset.width && asset.height) items.push(`${asset.width} × ${asset.height}`);
      if (asset.duration) items.push(`${Math.round(asset.duration)} 秒`);
      if (asset.size) items.push(this.bytes(asset.size));
      return items.join(" · ");
    },
    setThumbnailState(id, state) {
      this.$set(this.thumbnailStates, id, state);
    },
    assetKey(asset) {
      return `${asset.kind}:${asset.id}`;
    },
    thumbnailLabel(asset) {
      if (asset.thumbnailError) return "预览加载失败";
      if (this.thumbnailStates[this.assetKey(asset)] === "failed") return "预览加载失败";
      if (!asset.thumbnailDataUrl) return "暂无缩略图";
      return "";
    },
    previewLabel(asset) {
      if (asset.thumbnailError) return "预览加载失败";
      if (this.thumbnailStates[this.assetKey(asset)] === "failed") return "预览加载失败";
      if (asset.thumbnailDataUrl && this.thumbnailStates[this.assetKey(asset)] !== "loaded") return "预览加载中";
      if (!asset.thumbnailDataUrl) return "暂无缩略图";
      return "素材缩略图";
    },
  },
};
</script>

<style lang="scss" scoped>
.canvas-picker {
  ::v-deep .el-dialog {
    display: flex;
    flex-direction: column;
    max-height: 88vh;
    margin-bottom: 0;
  }
  ::v-deep .el-dialog__body { overflow-y: auto; padding: 0 24px; }
  ::v-deep .el-dialog__footer { padding: 14px 24px 20px; }
  .el-pagination, .el-alert { margin-top: 12px; }
}
.source-row, .filters, .destination, .actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.source-row { justify-content: space-between; overflow-wrap: anywhere; }
.filters, .destination { margin: 8px 0 14px; }
.filters .el-input { flex: 1; min-width: 220px; }
.results {
  max-height: 40vh;
  overflow-y: auto;
  border-top: 1px solid var(--line);
}
.empty { padding: 48px 12px; text-align: center; color: var(--text-2); }
.asset-row {
  width: 100%;
  display: grid;
  grid-template-columns: 72px minmax(120px, 1fr) auto auto auto;
  align-items: center;
  text-align: left;
  gap: 12px;
  padding: 12px;
  font: inherit;
  cursor: pointer;
  background: transparent;
  color: var(--text);
  border: 0;
  border-bottom: 1px solid var(--line);
  > i { font-size: 18px; color: var(--text-2); }
  .name { overflow-wrap: anywhere; }
  &:disabled { cursor: default; color: var(--text-2); }
  &:focus-visible { outline: 2px solid var(--acc); outline-offset: -2px; }
  &[aria-pressed="true"], &:enabled:hover {
    background: var(--acc-soft);
    i { color: var(--acc); }
  }
}
.asset-preview {
  position: relative;
  width: 64px;
  height: 48px;
  display: grid;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--bg-soft);
  color: var(--text-2);
  img { width: 100%; height: 100%; object-fit: cover; }
  > i { font-size: 20px; }
  .preview-status {
    position: absolute;
    inset: auto 0 0;
    padding: 2px;
    background: rgba(0, 0, 0, 0.62);
    color: #fff;
    font-size: 10px;
    line-height: 1.2;
    text-align: center;
  }
}
.muted, .unavailable { color: var(--text-2); font-size: 13px; }
.unavailable { color: var(--warn); }
.actions {
  justify-content: flex-end;
  .el-button { margin: 0; }
  [role="status"] { margin-right: auto; font-size: 14px; }
}
</style>
