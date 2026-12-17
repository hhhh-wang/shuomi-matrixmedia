<template>
  <el-card class="canvas-asset-gallery" shadow="never">
    <div slot="header" class="gallery-head">
      <div>
        <span class="gallery-title">硕米TV素材资产</span>
        <span v-if="connection.connected" class="identity">{{ connection.displayName }}</span>
      </div>
      <el-button size="mini" icon="el-icon-refresh" :loading="loading" @click="refresh">刷新</el-button>
    </div>
    <div v-if="connection.connected" class="gallery-toolbar">
      <el-radio-group v-model="kind" size="small" :disabled="loading" @change="changeKind">
        <el-radio-button label="video">视频</el-radio-button>
        <el-radio-button label="image">图片</el-radio-button>
        <el-radio-button label="text">文字</el-radio-button>
      </el-radio-group>
      <span class="asset-count">{{ total }} 个{{ kindLabel(kind) }}素材</span>
    </div>

    <div v-if="loading" class="gallery-state" role="status">正在读取硕米TV素材…</div>
    <div v-else-if="error" class="gallery-state error" role="alert">{{ error }}</div>
    <div v-else-if="!connection.connected" class="gallery-state" role="status">
      {{ connectionMessage }}
    </div>
    <div v-else-if="!assets.length" class="gallery-state">暂无{{ kindLabel(kind) }}素材</div>
    <div v-else class="asset-grid">
      <article v-for="asset in assets" :key="asset.kind + ':' + asset.id" class="asset-tile">
        <div class="asset-preview">
          <img
            v-if="preview(asset) && !failedPreviews[assetKey(asset)]"
            :src="preview(asset)"
            :alt="asset.title || kindLabel(asset.kind)"
            loading="lazy"
            @load="markPreviewLoaded(assetKey(asset))"
            @error="markPreviewFailed(assetKey(asset))"
          />
          <span v-if="previewLoading(asset)" class="preview-status" role="status">缩略图加载中</span>
          <div v-if="!preview(asset) || failedPreviews[assetKey(asset)]" class="preview-placeholder" :aria-label="previewLabel(asset)">
            <i :class="kindIcon(asset.kind)" aria-hidden="true"></i>
            <span>{{ previewLabel(asset) }}</span>
          </div>
          <span class="kind-badge">{{ kindLabel(asset.kind) }}</span>
        </div>
        <div class="asset-title" :title="asset.title || '未命名素材'">{{ asset.title || '未命名素材' }}</div>
        <div class="asset-facts">
          <span v-if="asset.width && asset.height">{{ asset.width }} × {{ asset.height }}</span>
          <span v-if="asset.duration">{{ Math.round(asset.duration) }} 秒</span>
          <span v-if="asset.size">{{ formatSize(asset.size) }}</span>
        </div>
      </article>
    </div>
    <el-pagination
      v-if="total > pageSize"
      class="gallery-pagination"
      small
      layout="total, prev, pager, next"
      :current-page="page"
      :page-size="pageSize"
      :total="total"
      :disabled="loading"
      @current-change="loadPage"
    />
  </el-card>
</template>

<script>
import { canvasApi } from "@/api/canvasIntegration.js";

const PAGE_SIZE = 8;

export default {
  name: "CanvasAssetGallery",
  props: {
    requesterKey: { type: String, required: true },
  },
  data() {
    return {
      active: false,
      requestId: 0,
      unsubscribe: null,
      connection: {},
      assets: [],
      kind: "video",
      page: 1,
      pageSize: PAGE_SIZE,
      total: 0,
      failedPreviews: {},
      loadedPreviews: {},
      loading: false,
      error: "",
    };
  },
  computed: {
    connectionMessage() {
      if (this.connection.expired) return "硕米TV登录已过期，请重新连接后查看素材。";
      if (this.connection.configured) return "硕米TV尚未登录，请连接账号后查看素材。";
      return "尚未连接硕米TV账号，连接后即可查看视频、图片和文字素材。";
    },
  },
  mounted() {
    this.activate();
  },
  activated() {
    this.activate();
  },
  deactivated() {
    this.deactivate();
  },
  beforeDestroy() {
    this.deactivate();
  },
  methods: {
    activate() {
      if (this.active) return;
      this.active = true;
      this.unsubscribe = canvasApi.onChange(() => this.refresh());
      this.refresh();
    },
    deactivate() {
      if (!this.active) return;
      this.active = false;
      this.requestId += 1;
      this.connection = {};
      this.assets = [];
      this.total = 0;
      this.failedPreviews = {};
      this.loadedPreviews = {};
      if (this.loading) canvasApi.cancel(this.requesterKey).catch(() => {});
      this.loading = false;
      this.error = "";
      if (this.unsubscribe) this.unsubscribe();
      this.unsubscribe = null;
    },
    isCurrent(requestId) {
      return this.active && requestId === this.requestId;
    },
    async refresh() {
      if (!this.active) return;
      const requestId = ++this.requestId;
      this.connection = {};
      this.assets = [];
      this.page = 1;
      this.total = 0;
      this.failedPreviews = {};
      this.loadedPreviews = {};
      this.error = "";
      this.loading = true;
      try {
        await canvasApi.cancel(this.requesterKey);
        if (!this.isCurrent(requestId)) return;
        const connection = await canvasApi.check();
        if (!this.isCurrent(requestId)) return;
        this.connection = connection;
        if (!connection.connected) return;

        const result = await canvasApi.list({
          kind: this.kind, page: 1, pageSize: this.pageSize, q: "", requesterKey: this.requesterKey,
        });
        if (!this.isCurrent(requestId)) return;
        this.assets = result.assets;
        this.page = result.page;
        this.total = result.total;
      } catch (error) {
        if (!this.isCurrent(requestId)) return;
        if (error.code === "AUTH_EXPIRED") {
          this.connection = { ...this.connection, connected: false, expired: true };
        } else {
          this.error = error.message || "无法读取硕米TV素材，请重试。";
        }
      } finally {
        if (this.isCurrent(requestId)) this.loading = false;
      }
    },
    changeKind() {
      this.page = 1;
      this.total = 0;
      this.loadPage(1);
    },
    async loadPage(page) {
      if (!this.active || !this.connection.connected) return;
      const requestId = ++this.requestId;
      const kind = this.kind;
      this.page = page;
      this.assets = [];
      this.failedPreviews = {};
      this.loadedPreviews = {};
      this.error = "";
      this.loading = true;
      try {
        await canvasApi.cancel(this.requesterKey);
        if (!this.isCurrent(requestId)) return;
        const result = await canvasApi.list({
          kind, page, pageSize: this.pageSize, q: "", requesterKey: this.requesterKey,
        });
        if (!this.isCurrent(requestId)) return;
        this.assets = result.assets;
        this.page = result.page;
        this.total = result.total;
      } catch (error) {
        if (!this.isCurrent(requestId)) return;
        if (error.code === "AUTH_EXPIRED") {
          this.connection = { ...this.connection, connected: false, expired: true };
        } else {
          this.error = error.message || "无法读取硕米TV素材，请重试。";
        }
      } finally {
        if (this.isCurrent(requestId)) this.loading = false;
      }
    },
    preview(asset) {
      return asset.thumbnailDataUrl || "";
    },
    previewLoading(asset) {
      const key = this.assetKey(asset);
      return Boolean(this.preview(asset) && !this.loadedPreviews[key] && !this.failedPreviews[key]);
    },
    assetKey(asset) {
      return `${asset.kind}:${asset.id}`;
    },
    markPreviewLoaded(id) {
      this.$set(this.loadedPreviews, id, true);
    },
    markPreviewFailed(id) {
      this.$set(this.failedPreviews, id, true);
    },
    previewLabel(asset) {
      if (asset.kind === "text") return "文字素材";
      if (asset.thumbnailError) return "缩略图加载失败";
      if (this.failedPreviews[this.assetKey(asset)]) return "缩略图加载失败";
      return "暂无缩略图";
    },
    kindLabel(kind) {
      return { image: "图片", video: "视频", text: "文字" }[kind] || "素材";
    },
    kindIcon(kind) {
      return {
        image: "el-icon-picture-outline",
        video: "el-icon-video-camera",
        text: "el-icon-document",
      }[kind] || "el-icon-document";
    },
    formatSize(size) {
      if (!size) return "";
      const unit = Math.min(Math.floor(Math.log2(size) / 10), 3);
      return `${(size / 1024 ** unit).toFixed(unit ? 1 : 0)} ${["B", "KiB", "MiB", "GiB"][unit]}`;
    },
  },
};
</script>

<style lang="scss" scoped>
@import "@/styles/variables.scss";

.canvas-asset-gallery {
  margin-top: 12px;
  border-radius: 8px;
  border-color: $borderColor;
}

.gallery-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.gallery-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 0 14px;
  padding: 10px 12px;
  border-radius: 6px;
  background: #f5f7fa;
}

.asset-count {
  flex: 0 0 auto;
  color: #909399;
  font-size: 12px;
}

.gallery-title {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
}

.identity {
  margin-left: 10px;
  color: #909399;
  font-size: 12px;
}

.gallery-state {
  padding: 26px 8px;
  text-align: center;
  color: #909399;
  font-size: 13px;
}

.gallery-state.error {
  color: #f56c6c;
}

.asset-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(116px, 1fr));
  gap: 12px;
}

.asset-tile {
  min-width: 0;
  border: 1px solid $borderColor;
  border-radius: 6px;
  overflow: hidden;
  background: #fff;
}

.asset-preview {
  position: relative;
  height: 86px;
  overflow: hidden;
  background: #f5f7fa;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
}

.preview-placeholder {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 5px;
  color: #a8abb2;
  font-size: 11px;

  i { font-size: 22px; }
}

.preview-status {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: rgba(0, 0, 0, 0.42);
  font-size: 11px;
}

.kind-badge {
  position: absolute;
  left: 6px;
  bottom: 6px;
  padding: 1px 5px;
  color: #fff;
  background: rgba(0, 0, 0, 0.55);
  border-radius: 3px;
  font-size: 10px;
}

.asset-title {
  padding: 7px 7px 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #606266;
  font-size: 12px;
}

.asset-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 7px;
  padding: 2px 7px 7px;
  color: #a8abb2;
  font-size: 10px;
}

.gallery-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}

@media (max-width: 760px) {
  .asset-grid { grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
  .asset-preview { height: 72px; }
}
</style>
