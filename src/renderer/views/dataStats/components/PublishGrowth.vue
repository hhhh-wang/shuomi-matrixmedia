<template>
  <div class="publish-growth">
    <div class="growth-tip">
      每次发布新视频后，自动回填上一条视频在此期间的增长（封闭统计）；最新一条显示当前累计值，待下次发布后封闭。
    </div>
    <el-table :data="pageRows" border stripe class="growth-table">
      <el-table-column type="index" label="#" width="56" :index="indexOffset" />
      <el-table-column label="视频标题" min-width="160">
        <template #default="{ row }">
          <span class="work-title" :title="row.title">{{ row.title }}</span>
        </template>
      </el-table-column>
      <el-table-column label="发布日期" width="150">
        <template #default="{ row }">{{ fmtTime(row.publishTime) }}</template>
      </el-table-column>
      <el-table-column label="播放" width="100" align="right">
        <template #default="{ row }">
          <span class="num">{{ showNum(displayOf(row).play) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="点赞" width="100" align="right">
        <template #default="{ row }">
          <span class="num">{{ showNum(displayOf(row).like) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="收藏" width="100" align="right">
        <template #default="{ row }">
          <span class="num">{{ showNum(displayOf(row).favorite) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="分享" width="100" align="right">
        <template #default="{ row }">
          <span class="num">{{ showNum(displayOf(row).share) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="评论" width="100" align="right">
        <template #default="{ row }">
          <span class="num">{{ showNum(displayOf(row).comment) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="关注变化" width="100" align="right">
        <template #default="{ row }">
          <span
            v-if="displayOf(row).fansDelta != null"
            class="num"
            :class="{ down: displayOf(row).fansDelta < 0 }"
          >
            {{ displayOf(row).fansDelta > 0 ? "+" : "" }}{{ displayOf(row).fansDelta }}
          </span>
          <span v-else class="num muted">-</span>
        </template>
      </el-table-column>
      <template #empty>
        <span class="empty-text">暂无作品数据，点击右上角「同步数据」</span>
      </template>
    </el-table>
    <div class="growth-pager">
      <el-pagination
        background
        layout="total, prev, pager, next"
        :total="works.length"
        :page-size="pageSize"
        :current-page.sync="page"
      />
    </div>
  </div>
</template>

<script>
import { formatDateTime, formatNumber } from "../statsUtils";

const PAGE_SIZE = 10;

export default {
  name: "PublishGrowth",
  props: {
    works: { type: Array, default: () => [] },
  },
  data() {
    return {
      pageSize: PAGE_SIZE,
      page: 1,
    };
  },
  computed: {
    pageRows() {
      const start = (this.page - 1) * this.pageSize;
      return this.works.slice(start, start + this.pageSize);
    },
  },
  methods: {
    indexOffset(i) {
      return (this.page - 1) * this.pageSize + i + 1;
    },
    // 已封闭（下一作品发布）用封闭值，否则用当前累计值
    displayOf(row) {
      return row.closedStats || row;
    },
    fmtTime(ms) {
      return formatDateTime(ms) || "—";
    },
    showNum(v) {
      return formatNumber(v);
    },
  },
};
</script>

<style lang="scss" scoped>
.publish-growth {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.growth-tip {
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-2);
  background: var(--bg-soft);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 8px 12px;
}

.growth-table {
  width: 100%;
}

.work-title {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
}

.num {
  font-variant-numeric: tabular-nums;

  &.down {
    color: var(--err);
  }

  &.muted {
    color: var(--text-2);
  }
}

.growth-pager {
  display: flex;
  justify-content: flex-end;
}

.empty-text {
  font-size: 13px;
  color: var(--text-2);
}
</style>
