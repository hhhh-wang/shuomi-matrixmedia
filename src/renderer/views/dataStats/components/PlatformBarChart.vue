<template>
  <section class="platform-card">
    <div class="section-head">
      <div>
        <h3>平台分布</h3>
        <p>按{{ metric.label }}对比</p>
      </div>
      <strong class="total">{{ formatNumber(total) }}</strong>
    </div>

    <div v-if="sortedRows.length" class="platform-list">
      <div
        v-for="row in sortedRows"
        :key="row.platform"
        class="platform-row"
      >
        <div class="row-head">
          <img v-if="ptIcon(row.platform)" class="pt-icon" :src="ptIcon(row.platform)" alt="" />
          <span class="platform-name">{{ row.platform }}</span>
          <span class="account-count">{{ row.accounts }} 个账号</span>
          <span class="row-value">{{ formatNumber(row[metric.key]) }}</span>
        </div>
        <div class="bar-track">
          <div
            class="bar-fill"
            :style="{ width: barWidth(row), background: metric.color }"
          />
        </div>
      </div>
    </div>
    <div v-else class="empty-state">暂无平台数据</div>
  </section>
</template>

<script>
import { PT_ICONS } from "../ptIcons";
import { formatNumber } from "../statsUtils";

export default {
  name: "PlatformBarChart",
  props: {
    rows: { type: Array, default: () => [] },
    metric: { type: Object, required: true },
  },
  computed: {
    sortedRows() {
      return [...this.rows].sort(
        (a, b) => (Number(b[this.metric.key]) || 0) - (Number(a[this.metric.key]) || 0)
      );
    },
    total() {
      const values = this.rows
        .map((row) => row[this.metric.key])
        .filter((value) => value != null && value !== "")
        .map(Number)
        .filter(Number.isFinite);
      return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
    },
  },
  methods: {
    formatNumber,
    ptIcon(platform) {
      return PT_ICONS[platform] || "";
    },
    barWidth(row) {
      const raw = row[this.metric.key];
      const value = raw == null || raw === "" ? NaN : Number(raw);
      if (!Number.isFinite(value) || value <= 0 || !this.total) return "0%";
      return `${Math.max(3, Math.round((value / this.total) * 100))}%`;
    },
  },
};
</script>

<style lang="scss" scoped>
.platform-card {
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
}

.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;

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

.total {
  color: var(--text);
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.platform-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.platform-row {
  padding: 2px 0;
  border-radius: var(--radius-sm);
}

.row-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.pt-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
  flex-shrink: 0;
}

.platform-name {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-count {
  flex-shrink: 0;
  color: var(--text-2);
  font-size: 11px;
}

.row-value {
  margin-left: auto;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.bar-track {
  height: 5px;
  margin-top: 6px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--line);
}

.bar-fill {
  height: 100%;
  border-radius: inherit;
  transition: width 0.24s ease;
}

.empty-state {
  padding: 40px 0;
  color: var(--text-2);
  font-size: 13px;
  text-align: center;
}
</style>
