<template>
  <!-- 页面改造标签：账号数据 · 方案A · 2026-12-17 -->
  <div class="data-stats-page" data-page-redesign="账号数据-方案A-20261217">
    <header class="page-head">
      <div class="page-head-main">
        <div>
          <h2 class="page-title">账号数据</h2>
          <p class="page-subtitle">{{ scopeSummary }}</p>
        </div>
      </div>
      <div class="head-actions">
        <el-button size="small" icon="el-icon-document" @click="openLogs">
          拉取记录
        </el-button>
        <el-button
          type="primary"
          size="small"
          icon="el-icon-refresh"
          :loading="syncing"
          @click="syncAll"
        >
          {{ syncing ? "同步中…" : "同步全部数据" }}
        </el-button>
      </div>
    </header>

    <div v-if="syncing" class="sync-progress" role="status" aria-live="polite">
      <div class="sync-progress-head">
        <span>{{ progressLabel }}</span>
        <span>{{ progressPercent }}%</span>
      </div>
      <div class="sync-progress-track">
        <div class="sync-progress-fill" :style="{ width: progressPercent + '%' }" />
      </div>
    </div>

    <el-tabs v-model="activeTab" class="page-tabs">
      <el-tab-pane label="运营数据" name="stats">
        <div class="scope-bar">
          <div class="scope-controls">
            <label class="scope-field">
              <span>平台</span>
              <el-select
                v-model="platformFilter"
                class="platform-select"
                size="small"
                clearable
                placeholder="全部平台"
              >
                <el-option
                  v-for="platform in platformOptions"
                  :key="platform"
                  :label="platform"
                  :value="platform"
                />
              </el-select>
            </label>
            <label class="scope-field">
              <span>范围</span>
              <el-select v-model="days" class="range-select" size="small">
                <el-option
                  v-for="item in ranges"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </label>
          </div>
          <span class="scope-note">{{ scopeNote }}</span>
        </div>

        <stats-overview
          :rows="rows"
          :days="days"
          :platform-rows="overviewPlatformRows"
        />

        <section class="account-panel">
          <div class="panel-head">
            <div>
              <h3>账号明细</h3>
              <p>{{ accountHint }}</p>
            </div>
          </div>
          <group-stats-table
            :accounts="allAccounts"
            :platform-filter="platformFilter"
          />
        </section>
      </el-tab-pane>

      <el-tab-pane label="硕米TV素材" name="gallery">
        <div v-if="activeTab === 'gallery'" class="gallery-pane">
          <canvas-asset-gallery requester-key="gallery-data-stats" />
        </div>
      </el-tab-pane>
    </el-tabs>

    <collect-log-dialog :visible.sync="logVisible" :logs="logs" />
  </div>
</template>

<script>
import StatsOverview from "./components/StatsOverview.vue";
import GroupStatsTable from "./components/GroupStatsTable.vue";
import CollectLogDialog from "./components/CollectLogDialog.vue";
import CanvasAssetGallery from "../../components/canvas/CanvasAssetGallery.vue";
import {
  dailyToRows,
  formatDateTime,
  STATS_METRICS,
  STATS_RANGES,
} from "./statsUtils";
import { accountDisplayLabel } from "../../../shared/accountIdentity.js";
import {
  buildCollectAccounts,
  collectAccounts,
  getCollectLogs,
  getOverviewStats,
  onStatsProgress,
} from "@/utils/statsApi";

export default {
  name: "DataStatsAll",
  components: {
    StatsOverview,
    GroupStatsTable,
    CollectLogDialog,
    CanvasAssetGallery,
  },
  data() {
    return {
      overview: { daily: {}, accounts: [] },
      activeTab: "stats",
      platformFilter: "",
      days: 30,
      ranges: STATS_RANGES,
      syncing: false,
      syncProgress: null,
      logVisible: false,
      logs: [],
    };
  },
  computed: {
    allAccounts() {
      const configured = buildCollectAccounts();
      const snapshots = this.overview.accounts || [];
      if (!configured.length) return snapshots;
      const byPartition = new Map(
        snapshots.map((account) => [account.partition, account])
      );
      return configured.map((account) => ({
        ...account,
        latest: null,
        meta: {},
        ...byPartition.get(account.partition),
      }));
    },
    platformOptions() {
      return [...new Set(this.allAccounts.map((account) => account.platform).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, "zh-CN")
      );
    },
    accounts() {
      if (!this.platformFilter) return this.allAccounts;
      return this.allAccounts.filter((account) => account.platform === this.platformFilter);
    },
    rows() {
      if (!this.platformFilter) return dailyToRows(this.overview.daily);
      return dailyToRows((this.overview.platformDaily || {})[this.platformFilter] || {});
    },
    platformRows() {
      const byPlatform = new Map();
      for (const account of this.allAccounts) {
        const current = byPlatform.get(account.platform) || {
          platform: account.platform,
          accounts: 0,
        };
        current.accounts += 1;
        if (account.latest) {
          for (const metric of STATS_METRICS) {
            if (account.latest[metric.key] == null) continue;
            current[metric.key] =
              (current[metric.key] || 0) + (Number(account.latest[metric.key]) || 0);
          }
        }
        byPlatform.set(account.platform, current);
      }
      return [...byPlatform.values()];
    },
    lastSyncedAt() {
      return this.accounts.reduce(
        (latest, account) =>
          Math.max(latest, Number(account.meta && account.meta.lastCollectAt) || 0),
        0
      );
    },
    overviewPlatformRows() {
      return this.platformFilter ? [] : this.platformRows;
    },
    scopeSummary() {
      const scope = this.platformFilter
        ? `${this.platformFilter} · ${this.accounts.length} 个账号`
        : `${this.platformOptions.length} 个平台 · ${this.accounts.length} 个账号`;
      const sync = this.lastSyncedAt
        ? `上次同步 ${formatDateTime(this.lastSyncedAt)}`
        : "尚未同步";
      const failed = this.accounts.filter(
        (account) => account.meta && account.meta.lastError
      ).length;
      return [scope, sync, failed ? `${failed} 个账号上次失败` : ""]
        .filter(Boolean)
        .join(" · ");
    },
    scopeNote() {
      return this.platformFilter
        ? `仅显示 ${this.platformFilter} 的数据`
        : "番茄视频、掘金不参与统计";
    },
    accountHint() {
      return this.accounts.length
        ? "点击账号查看趋势与发布增长"
        : "暂无已配置的可统计账号";
    },
    progressPercent() {
      return this.syncProgress ? this.syncProgress.percent : 0;
    },
    progressLabel() {
      const progress = this.syncProgress;
      if (!progress) return "准备同步…";
      const prefix =
        progress.status === "running"
          ? `正在同步 ${progress.index}/${progress.total}`
          : progress.status === "success"
          ? `已完成 ${progress.done}/${progress.total}`
          : `同步失败 ${progress.done}/${progress.total}`;
      const error = progress.error ? ` · ${progress.error}` : "";
      return `${prefix} · ${progress.label}${error}`;
    },
  },
  activated() {
    this.refresh();
    this._unsubProgress = onStatsProgress((progress) => this.onProgress(progress));
  },
  deactivated() {
    if (this._unsubProgress) this._unsubProgress();
    this._unsubProgress = null;
    this.syncProgress = null;
    this.logVisible = false;
  },
  methods: {
    async refresh() {
      this.overview = await getOverviewStats();
      if (
        this.platformFilter &&
        !this.platformOptions.includes(this.platformFilter)
      ) {
        this.platformFilter = "";
      }
    },
    onProgress(progress) {
      const done = progress.index + (progress.status === "running" ? 0 : 1);
      const rawPercent = progress.total ? (done / progress.total) * 100 : 0;
      this.syncProgress = {
        index: progress.index + 1,
        done,
        total: progress.total,
        percent:
          progress.status === "running"
            ? Math.max(4, Math.round(rawPercent))
            : Math.round(rawPercent),
        status: progress.status,
        error: progress.error || "",
        label: `${progress.group} · ${accountDisplayLabel(progress, progress.platform)}`,
      };
    },
    async openLogs() {
      this.logs = await getCollectLogs();
      this.logVisible = true;
    },
    async syncAll() {
      if (this.syncing) return;
      const accounts = buildCollectAccounts();
      if (!accounts.length) {
        this.$message.warning("没有可统计的账号，请先在「媒体平台管理」添加并登录");
        return;
      }
      this.syncing = true;
      this.syncProgress = null;
      try {
        const res = await collectAccounts(accounts);
        const failed = (res.results || []).filter((result) => !result.success);
        if (res.error) {
          this.$message.warning(res.error);
        } else if (failed.length) {
          this.$message.warning(
            `完成，${failed.length} 个账号失败：${failed
              .map((item) => `${item.group}·${accountDisplayLabel(item, item.platform)}`)
              .join("、")}`
          );
        } else {
          this.$message.success("全部账号数据已同步");
        }
      } finally {
        this.syncing = false;
        this.syncProgress = null;
        await this.refresh();
      }
    },
  },
};
</script>

<style lang="scss" scoped>
@import "./page.scss";

.sync-progress {
  margin: -2px 0 12px;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--acc-soft);
}

.sync-progress-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-2);
  font-size: 12px;
}

.sync-progress-track {
  height: 4px;
  margin-top: 7px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--line);
}

.sync-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--acc);
  transition: width 0.24s ease;
}

.scope-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.scope-controls {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.scope-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-2);
  font-size: 12px;
}

.platform-select {
  width: 142px;
}

.range-select {
  width: 116px;
}

.scope-note {
  color: var(--text-2);
  font-size: 12px;
}

.account-panel {
  margin-top: 12px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
}

.panel-head {
  margin-bottom: 12px;

  h3 {
    margin: 0;
    color: var(--text);
    font-size: 15px;
    font-weight: 650;
  }

  p {
    margin: 4px 0 0;
    color: var(--text-2);
    font-size: 12px;
  }
}

.gallery-pane {
  ::v-deep .canvas-asset-gallery {
    margin-top: 0;
  }
}
</style>
