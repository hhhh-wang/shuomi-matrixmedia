<template>
  <!-- 页面改造标签：账号详情 · 方案A · 2026-12-17 -->
  <div class="data-stats-page" data-page-redesign="账号详情-方案A-20261217">
    <header class="page-head">
      <div class="page-head-main">
        <img v-if="ptIcon" class="pt-icon" :src="ptIcon" alt="" />
        <div>
          <h2 class="page-title">{{ accountLabel }}</h2>
          <p class="page-subtitle" :title="meta.lastError || ''">{{ accountMeta }}</p>
        </div>
      </div>
      <div class="head-actions">
        <el-select v-model="days" class="range-select" size="small">
          <el-option
            v-for="item in ranges"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
        <el-button size="small" icon="el-icon-document" @click="openLogs">
          拉取记录
        </el-button>
        <el-button
          type="primary"
          size="small"
          icon="el-icon-refresh"
          :loading="syncing"
          @click="syncThis"
        >
          {{ syncing ? "同步中…" : "同步数据" }}
        </el-button>
      </div>
    </header>

    <collect-log-dialog :visible.sync="logVisible" :logs="logs" />

    <el-tabs v-model="activeTab" class="page-tabs">
      <el-tab-pane label="数据趋势" name="stats">
        <stats-overview :rows="rows" :days="days" />
      </el-tab-pane>
      <el-tab-pane label="发布增长" name="growth">
        <div class="growth-panel">
          <publish-growth :works="works" />
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import StatsOverview from "./components/StatsOverview.vue";
import PublishGrowth from "./components/PublishGrowth.vue";
import CollectLogDialog from "./components/CollectLogDialog.vue";
import { PT_ICONS } from "./ptIcons";
import { dailyToRows, formatDateTime, STATS_RANGES } from "./statsUtils";
import {
  accountDisplayLabel,
  buildAccountPartitionOf,
  recordGroupOf,
} from "../../../shared/accountIdentity.js";
import {
  buildCollectAccounts,
  collectAccounts,
  getAccountStats,
  getCollectLogs,
} from "@/utils/statsApi";

export default {
  name: "DataStatsGroup",
  components: { StatsOverview, PublishGrowth, CollectLogDialog },
  data() {
    return {
      account: this.$route.meta,
      activeTab: "stats",
      days: 30,
      ranges: STATS_RANGES,
      daily: {},
      works: [],
      meta: {},
      syncing: false,
      logVisible: false,
      logs: [],
    };
  },
  computed: {
    groupName() {
      return recordGroupOf(this.account) || "未命名分组";
    },
    partition() {
      return buildAccountPartitionOf(this.account, this.platform);
    },
    accountLabel() {
      return accountDisplayLabel(this.account);
    },
    platform() {
      return this.account.pt || "";
    },
    ptIcon() {
      return PT_ICONS[this.platform] || "";
    },
    rows() {
      return dailyToRows(this.daily);
    },
    lastCollectText() {
      return formatDateTime(this.meta.lastCollectAt);
    },
    accountMeta() {
      const sync = this.lastCollectText
        ? `上次同步 ${this.lastCollectText}`
        : "尚未同步";
      const failure = this.meta.lastError ? " · 上次同步失败" : "";
      return `${this.groupName} · ${this.platform} · ${sync}${failure}`;
    },
  },
  // 主布局按路径和记录 id 缓存页面。仅在本页激活时读取，避免所有缓存实例同时响应路由。
  activated() {
    this.account = this.$route.meta;
    this.refresh();
  },
  deactivated() {
    this.logVisible = false;
  },
  methods: {
    async refresh() {
      const partition = this.partition;
      const data = await getAccountStats(this.groupName, this.platform, partition);
      if (this.account !== this.$route.meta || partition !== this.partition) return;
      this.daily = data.daily || {};
      this.works = data.works || [];
      this.meta = data.meta || {};
    },
    async openLogs() {
      const partition = this.partition;
      const all = await getCollectLogs();
      if (this.account !== this.$route.meta || partition !== this.partition) return;
      // 平台页只看本账号相关的记录（其它账号行灰显太多，直接过滤任务里无关行）
      this.logs = all
        .map((log) => ({
          ...log,
          results: (log.results || []).filter(
            (result) =>
              result.platform === this.platform && result.partition === partition
          ),
        }))
        .filter((log) => log.results.length > 0);
      this.logVisible = true;
    },
    async syncThis() {
      if (this.syncing) return;
      const accounts = buildCollectAccounts(
        (group, platform, partition) =>
          group === this.groupName &&
          platform === this.platform &&
          partition === this.partition
      );
      if (!accounts.length) {
        this.$message.warning("该账号不存在或不参与统计");
        return;
      }
      this.syncing = true;
      try {
        const res = await collectAccounts(accounts);
        const first = (res.results || [])[0];
        if (first && first.success) {
          this.$message.success("数据已同步");
        } else {
          this.$message.warning((first && first.error) || res.error || "同步失败");
        }
      } finally {
        this.syncing = false;
        if (this.account === this.$route.meta) await this.refresh();
      }
    },
  },
};
</script>

<style lang="scss" scoped>
@import "./page.scss";

.pt-icon {
  width: 34px;
  height: 34px;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-soft);
  object-fit: contain;
  flex-shrink: 0;
}

.range-select {
  width: 112px;
}

.growth-panel {
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
}
</style>
