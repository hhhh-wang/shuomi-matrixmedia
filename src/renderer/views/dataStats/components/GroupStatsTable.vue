<template>
  <div class="group-stats-table">
    <div class="table-toolbar">
      <el-input
        v-model.trim="query"
        class="search-input"
        size="small"
        clearable
        prefix-icon="el-icon-search"
        placeholder="搜索分组或账号"
      />
      <el-select v-model="status" size="small" class="status-select">
        <el-option label="全部状态" value="all" />
        <el-option label="已同步" value="synced" />
        <el-option label="未同步" value="empty" />
      </el-select>
      <span class="result-count">{{ visibleCount }} 条分组记录</span>
    </div>

    <el-table
      ref="table"
      :data="rows"
      row-key="key"
      default-expand-all
      :tree-props="{ children: 'children' }"
      :row-class-name="rowClassName"
      @row-click="onRowClick"
    >
      <el-table-column label="分组 / 账号" min-width="220">
        <template #default="{ row }">
          <div v-if="row.isGroup" class="group-cell">
            <span class="group-name">{{ row.group }}</span>
            <span class="group-meta">{{ row.accounts }} 个账号</span>
          </div>
          <div v-else class="account-cell">
            <img v-if="ptIcon(row.platform)" class="pt-icon" :src="ptIcon(row.platform)" alt="" />
            <span class="account-name">{{ row.accountLabel }}</span>
            <span
              v-if="!row.hasData"
              class="status-pill"
              :title="row.lastError || '尚未采集'"
            >
              {{ row.lastError ? "上次失败" : "未同步" }}
            </span>
          </div>
        </template>
      </el-table-column>

      <el-table-column
        v-for="metric in metrics"
        :key="metric.key"
        :label="metric.shortLabel"
        min-width="88"
        align="right"
      >
        <template #default="{ row }">
          <span class="num" :class="{ muted: row[metric.key] == null }">
            {{ formatNumber(row[metric.key]) }}
          </span>
        </template>
      </el-table-column>

      <el-table-column width="36" align="right">
        <template #default="{ row }">
          <i v-if="!row.isGroup" class="el-icon-arrow-right row-arrow" aria-hidden="true" />
        </template>
      </el-table-column>

      <template #empty>
        <span class="empty-text">暂无匹配的账号</span>
      </template>
    </el-table>
  </div>
</template>

<script>
import { PT_ICONS } from "../ptIcons";
import { formatNumber, STATS_METRICS } from "../statsUtils";
import {
  accountDisplayLabel,
  buildAccountPartitionOf,
} from "../../../../shared/accountIdentity.js";
import { usePermissionStore } from "@/store/permission";

const EXCLUDED = new Set(["番茄视频", "掘金"]);

export default {
  name: "GroupStatsTable",
  props: {
    accounts: { type: Array, default: () => [] },
    platformFilter: { type: String, default: "" },
  },
  data() {
    return {
      query: "",
      status: "all",
      metrics: STATS_METRICS,
    };
  },
  computed: {
    rows() {
      const groups = usePermissionStore().routers.filter((route) =>
        route.path.startsWith("/data-stats/group/")
      );
      const latestOf = new Map(
        this.accounts.filter((account) => account.partition).map((account) => [
          account.partition,
          account,
        ])
      );
      const query = this.query.toLowerCase();
      const rows = [];

      for (const groupRoute of groups) {
        const group = groupRoute.meta.phone;
        const groupMatched = query && group.toLowerCase().includes(query);
        const children = groupRoute.children
          .filter((child) => !EXCLUDED.has(child.meta.pt))
          .filter(
            (child) => !this.platformFilter || child.meta.pt === this.platformFilter
          )
          .map((child) => {
            const platform = child.meta.pt;
            const partition = buildAccountPartitionOf(child.meta, platform);
            const account = latestOf.get(partition);
            const label = accountDisplayLabel(child.meta);
            return {
              key: `${groupRoute.path}/${child.path}`,
              path: `${groupRoute.path}/${child.path}`,
              platform,
              accountLabel: label,
              ...(account && account.latest ? account.latest : {}),
              hasData: Boolean(account && account.latest),
              lastError: (account && account.meta && account.meta.lastError) || "",
            };
          })
          .filter((row) => {
            const queryMatched =
              !query ||
              groupMatched ||
              row.accountLabel.toLowerCase().includes(query) ||
              row.platform.toLowerCase().includes(query);
            const statusMatched =
              this.status === "all" ||
              (this.status === "synced" ? row.hasData : !row.hasData);
            return queryMatched && statusMatched;
          });

        if (!children.length) continue;
        const totals = {};
        for (const row of children) {
          for (const metric of this.metrics) {
            if (row[metric.key] == null) continue;
            totals[metric.key] =
              (totals[metric.key] || 0) + (Number(row[metric.key]) || 0);
          }
        }
        rows.push({
          key: `group:${groupRoute.path}`,
          group,
          accounts: children.length,
          isGroup: true,
          ...totals,
          children,
        });
      }
      return rows;
    },
    visibleCount() {
      return this.rows.reduce((sum, row) => sum + row.children.length, 0);
    },
  },
  methods: {
    formatNumber,
    ptIcon(platform) {
      return PT_ICONS[platform] || "";
    },
    rowClassName({ row }) {
      return row.isGroup ? "group-row" : "clickable-row";
    },
    onRowClick(row, _column, event) {
      if (row.isGroup) {
        if (event && event.target.closest(".el-table__expand-icon")) return;
        if (this.$refs.table) this.$refs.table.toggleRowExpansion(row);
        return;
      }
      if (this.$route.path !== row.path) {
        this.$router.push(row.path).catch(() => {});
      }
    },
  },
};
</script>

<style lang="scss" scoped>
.group-stats-table {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.table-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.search-input {
  width: 220px;
}

.status-select {
  width: 128px;
}

.result-count {
  margin-left: auto;
  color: var(--text-2);
  font-size: 12px;
}

.group-cell,
.account-cell {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.group-name {
  overflow: hidden;
  color: var(--text);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-meta {
  flex-shrink: 0;
  color: var(--text-2);
  font-size: 11px;
  font-weight: 400;
}

.pt-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
  flex-shrink: 0;
}

.account-name {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-pill {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--bg-soft);
  color: var(--text-2);
  font-size: 11px;
}

.num {
  color: var(--text);
  font-variant-numeric: tabular-nums;

  &.muted {
    color: var(--text-2);
  }
}

.row-arrow {
  color: var(--text-2);
}

.empty-text {
  color: var(--text-2);
  font-size: 13px;
}

::v-deep {
  .el-table,
  .el-table__expanded-cell {
    background: transparent;
  }

  .el-table::before {
    display: none;
  }

  .el-table th.el-table__cell {
    background: var(--bg-soft);
    color: var(--text-2);
    font-weight: 500;
  }

  .el-table tr,
  .el-table td.el-table__cell {
    background: transparent;
  }

  .group-row {
    cursor: pointer;

    > td.el-table__cell {
      background: var(--bg-soft) !important;
    }
  }

  .clickable-row {
    cursor: pointer;
  }
}
</style>
