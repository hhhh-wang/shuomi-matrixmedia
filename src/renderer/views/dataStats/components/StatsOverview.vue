<template>
  <div class="stats-overview">
    <div class="stat-cards">
      <button
        v-for="card in cards"
        :key="card.key"
        type="button"
        class="stat-card"
        :class="{ active: metric === card.key }"
        :aria-pressed="metric === card.key"
        @click="metric = card.key"
      >
        <span class="card-label">
          <i class="metric-dot" :style="{ background: card.color }" />
          {{ card.shortLabel }}
        </span>
        <strong class="card-value" :class="{ empty: card.value == null }">
          {{ formatNumber(card.value) }}
        </strong>
        <span class="card-delta" :class="card.deltaClass">{{ deltaText(card) }}</span>
      </button>
    </div>

    <div class="stats-main" :class="{ 'has-ranking': hasRanking }">
      <section class="stats-panel chart-card">
        <div class="section-head">
          <div>
            <h3>{{ activeMetric.shortLabel }}趋势</h3>
            <p>{{ rangeHint }} · 点击上方指标切换</p>
          </div>
          <el-radio-group v-model="granularity" size="mini">
            <el-radio-button label="day">日</el-radio-button>
            <el-radio-button label="week">周</el-radio-button>
            <el-radio-button label="month">月</el-radio-button>
          </el-radio-group>
        </div>
        <template v-if="chartHasData">
          <stats-line-chart :labels="chartLabels" :datasets="chartDatasets" :height="230" />
          <div class="chart-foot">
            <span>{{ rangeHint }}</span>
            <span v-if="hasFilled">空心点表示沿用最近一次实际采集值</span>
          </div>
        </template>
        <div v-else class="empty-state">
          暂无{{ activeMetric.shortLabel }}数据，点击右上角「同步全部数据」从平台拉取
        </div>
      </section>

      <platform-bar-chart
        v-if="hasRanking"
        :rows="platformRows"
        :metric="activeMetric"
      />
    </div>
  </div>
</template>

<script>
import StatsLineChart from "./StatsLineChart.vue";
import PlatformBarChart from "./PlatformBarChart.vue";
import {
  pickDaily,
  pickWeekly,
  pickMonthly,
  isCollected,
  STATS_METRICS,
  formatNumber,
} from "../statsUtils";

export default {
  name: "StatsOverview",
  components: { StatsLineChart, PlatformBarChart },
  props: {
    rows: { type: Array, default: () => [] },
    days: { type: Number, default: 30 },
    platformRows: { type: Array, default: () => [] },
  },
  data() {
    return {
      metric: "fans",
      granularity: "day",
    };
  },
  computed: {
    activeMetric() {
      return STATS_METRICS.find((item) => item.key === this.metric) || STATS_METRICS[0];
    },
    collected() {
      return this.rows.filter(isCollected);
    },
    cards() {
      const latest = this.collected[this.collected.length - 1];
      const previous = this.collected[this.collected.length - 2];
      return STATS_METRICS.map((item) => {
        const hasValue = Boolean(latest && latest[item.key] != null);
        const value = hasValue ? Number(latest[item.key]) || 0 : null;
        const delta = hasValue && previous && previous[item.key] != null
          ? value - (Number(previous[item.key]) || 0)
          : null;
        return {
          ...item,
          value,
          delta,
          deltaClass: delta == null ? "" : delta > 0 ? "up" : delta < 0 ? "down" : "flat",
        };
      });
    },
    viewRows() {
      if (this.granularity === "week") {
        return pickWeekly(this.rows, Math.max(1, Math.ceil(this.days / 7)));
      }
      if (this.granularity === "month") {
        return pickMonthly(this.rows, Math.max(1, Math.ceil(this.days / 30)));
      }
      return pickDaily(this.rows, this.days);
    },
    chartLabels() {
      return this.viewRows.map((row) => row.label);
    },
    chartDatasets() {
      return [
        {
          key: this.activeMetric.key,
          name: this.activeMetric.label,
          color: this.activeMetric.color,
          values: this.viewRows.map((row) =>
            row.__missing || row[this.metric] == null ? null : Number(row[this.metric]) || 0
          ),
          filled: this.viewRows.map((row) => Boolean(row.__filled)),
        },
      ];
    },
    chartHasData() {
      return this.viewRows.some((row) => !row.__missing && row[this.metric] != null);
    },
    hasFilled() {
      return this.viewRows.some((row) => row.__filled);
    },
    hasRanking() {
      return this.platformRows.length > 0;
    },
    rangeHint() {
      if (this.granularity === "week") {
        return `最近 ${Math.max(1, Math.ceil(this.days / 7))} 周`;
      }
      if (this.granularity === "month") {
        return `最近 ${Math.max(1, Math.ceil(this.days / 30))} 个月`;
      }
      return `最近 ${this.days} 天`;
    },
  },
  methods: {
    formatNumber,
    deltaText(card) {
      if (card.value == null) return "暂无采集";
      if (card.delta == null) return "首次采集";
      if (card.delta === 0) return "较上次持平";
      return `较上次 ${card.delta > 0 ? "+" : ""}${formatNumber(card.delta)}`;
    },
  },
};
</script>

<style lang="scss" scoped>
.stats-overview {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.stat-cards {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}

.stat-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  padding: 12px 13px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s, background-color 0.18s;

  &:hover {
    border-color: var(--acc);
  }

  &:focus-visible {
    outline: 2px solid var(--acc);
    outline-offset: 2px;
  }

  &.active {
    border-color: var(--acc);
    background: var(--acc-soft);
  }
}

.card-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-2);
  font-size: 12px;
}

.metric-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.card-value {
  margin-top: 5px;
  color: var(--text);
  font-size: 24px;
  font-weight: 650;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;

  &.empty {
    color: var(--text-2);
  }
}

.card-delta {
  margin-top: 5px;
  color: var(--text-2);
  font-size: 11px;
  font-variant-numeric: tabular-nums;

  &.up { color: var(--ok); }
  &.down { color: var(--err); }
}

.stats-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  align-items: stretch;

  &.has-ranking {
    grid-template-columns: minmax(0, 1.9fr) minmax(260px, 1fr);
  }
}

.stats-panel {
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
  margin-bottom: 10px;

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

.chart-foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
  color: var(--text-2);
  font-size: 11px;
}

.empty-state {
  display: flex;
  min-height: 210px;
  align-items: center;
  justify-content: center;
  color: var(--text-2);
  font-size: 13px;
  text-align: center;
}

@media (max-width: 1280px) {
  .stat-cards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .stats-main.has-ranking {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 760px) {
  .stat-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .chart-foot {
    flex-direction: column;
    gap: 2px;
  }
}
</style>
