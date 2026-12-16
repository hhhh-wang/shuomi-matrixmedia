<template>
  <el-table
    :data="rows"
    border
    stripe
    class="group-stats-table"
    :span-method="spanMethod"
    :row-class-name="rowClassName"
    @row-click="onRowClick"
  >
    <el-table-column label="分组" width="140">
      <template #default="{ row }">
        <span class="group-name">{{ row.group }}</span>
      </template>
    </el-table-column>
    <el-table-column label="平台账号" min-width="150" show-overflow-tooltip>
      <template #default="{ row }">
        <span v-if="row.isGroupTotal" class="total-label">分组总计</span>
        <span v-else class="platform-cell">
          <img v-if="ptIcon(row.platform)" class="pt-icon" :src="ptIcon(row.platform)" alt="" />
          <span class="platform-link">{{ row.accountLabel }}</span>
        </span>
      </template>
    </el-table-column>
    <el-table-column label="粉丝总数" align="right" min-width="110">
      <template #default="{ row }">
        <span class="num">{{ showNum(row.fans) }}</span>
      </template>
    </el-table-column>
    <el-table-column label="点赞总数" align="right" min-width="110">
      <template #default="{ row }">
        <span class="num">{{ showNum(row.likes) }}</span>
      </template>
    </el-table-column>
    <el-table-column label="评论总数" align="right" min-width="110">
      <template #default="{ row }">
        <span class="num">{{ showNum(row.comments) }}</span>
      </template>
    </el-table-column>
    <el-table-column label="收藏总数" align="right" min-width="110">
      <template #default="{ row }">
        <span class="num">{{ showNum(row.favorites) }}</span>
      </template>
    </el-table-column>
    <template #empty>
      <span class="empty-text">暂无数据，点击右上角「同步全部数据」从平台拉取</span>
    </template>
  </el-table>
</template>

<script>
import { PT_ICONS } from "../ptIcons";
import { accountDisplayLabel, buildAccountPartitionOf } from "../../../../shared/accountIdentity.js";
import { usePermissionStore } from "@/store/permission";

/** 不参与统计的平台 */
const EXCLUDED = new Set(["番茄视频", "掘金"]);

export default {
  name: "GroupStatsTable",
  props: {
    // [{ group, platform, meta, latest }] —— latest 为该账号最新日快照（可能为 null）
    accounts: { type: Array, default: () => [] },
  },
  computed: {
    rows() {
      // 直接跟随动态路由更新，分组改名后沿用当前账号的快照和新路径。
      const groups = usePermissionStore().routers.filter((route) =>
        route.path.startsWith("/data-stats/group/")
      );
      const latestOf = new Map(
        this.accounts.filter((a) => a.partition).map((a) => [a.partition, a.latest])
      );
      const rows = [];
      for (const g of groups) {
        const group = g.meta.phone;
        const children = g.children.filter((child) => !EXCLUDED.has(child.meta.pt));
        if (!children.length) continue;
        const total = { fans: 0, likes: 0, comments: 0, favorites: 0 };
        let hasData = false;
        children.forEach((child, idx) => {
          const pt = child.meta.pt;
          const partition = buildAccountPartitionOf(child.meta, pt);
          const snap = latestOf.get(partition);
          if (snap) {
            hasData = true;
            for (const k of Object.keys(total)) total[k] += Number(snap[k]) || 0;
          }
          rows.push({
            path: `${g.path}/${child.path}`,
            group,
            platform: pt,
            accountLabel: accountDisplayLabel(child.meta),
            // 分组列合并范围 = 平台明细行 + 末尾分组总计行
            groupRowspan: idx === 0 ? children.length + 1 : 0,
            ...(snap || {}),
          });
        });
        rows.push({
          group,
          platform: "",
          isGroupTotal: true,
          groupRowspan: 0,
          ...(hasData ? total : {}),
        });
      }
      return rows;
    },
  },
  methods: {
    // 第一列（分组名）按分组纵向合并：组内首行撑满，其余行隐藏
    spanMethod({ row, columnIndex }) {
      if (columnIndex !== 0) return undefined;
      if (row.groupRowspan > 0) return { rowspan: row.groupRowspan, colspan: 1 };
      return { rowspan: 0, colspan: 0 };
    },
    rowClassName({ row }) {
      return row.isGroupTotal ? "group-total-row" : "clickable-row";
    },
    // 点击明细行跳转到对应「分组 × 平台」统计页；总计行不跳转
    onRowClick(row) {
      if (row.isGroupTotal) return;
      if (this.$route.path !== row.path) {
        this.$router.push(row.path).catch(() => {});
      }
    },
    ptIcon(platform) {
      return PT_ICONS[platform] || "";
    },
    showNum(v) {
      return v == null ? "-" : Number(v).toLocaleString("zh-CN");
    },
  },
};
</script>

<style lang="scss" scoped>
.group-stats-table {
  width: 100%;
}

.group-name {
  font-weight: 600;
  color: #303133;
}

.platform-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.pt-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

.num {
  font-variant-numeric: tabular-nums;
}

.total-label {
  font-weight: 600;
  color: #303133;
}

::v-deep .clickable-row {
  cursor: pointer;
}

.platform-link {
  color: #409eff;

  &:hover {
    text-decoration: underline;
  }
}

::v-deep .group-total-row {
  font-weight: 600;

  & > td {
    background-color: #f0f4f8 !important;
  }

  .num {
    color: #303133;
  }
}

.empty-text {
  font-size: 13px;
  color: #909399;
}
</style>
