<template>
  <section class="task-center" aria-label="发布任务">
    <div class="status-tabs" role="group" aria-label="任务状态筛选">
      <button
        v-for="tab in statusTabs"
        :key="tab.value"
        type="button"
        class="status-tab"
        :class="{ 'is-active': filters.status === tab.value }"
        :aria-pressed="filters.status === tab.value"
        @click="setFilter('status', tab.value)"
      >
        <span>{{ tab.label }}</span>
        <strong>{{ tab.count }}</strong>
      </button>
    </div>

    <div class="task-filters">
      <el-input
        class="search-field"
        :value="filters.keyword"
        prefix-icon="el-icon-search"
        clearable
        placeholder="搜索标题、账号、平台或失败信息"
        aria-label="搜索发布任务"
        @input="setFilter('keyword', $event)"
      />
      <el-select
        class="filter-select type-select"
        :value="filters.contentType"
        aria-label="内容类型"
        @change="setFilter('contentType', $event)"
      >
        <el-option
          v-for="item in contentTypes"
          :key="item.value"
          :label="item.label"
          :value="item.value"
        />
      </el-select>
      <el-select
        class="filter-select"
        :value="filters.platform"
        clearable
        placeholder="全部平台"
        aria-label="平台筛选"
        @change="setFilter('platform', $event || '')"
      >
        <el-option
          v-for="item in platformOptions"
          :key="item"
          :label="item"
          :value="item"
        />
      </el-select>
      <el-select
        class="filter-select"
        :value="filters.group"
        clearable
        placeholder="全部分组"
        aria-label="分组筛选"
        @change="setFilter('group', $event || '')"
      >
        <el-option
          v-for="item in groupOptions"
          :key="item"
          :label="item"
          :value="item"
        />
      </el-select>
      <el-select
        class="filter-select date-select"
        :value="filters.dateRange"
        aria-label="记录日期范围"
        @change="setFilter('dateRange', $event)"
      >
        <el-option
          v-for="item in dateRanges"
          :key="item.value"
          :label="item.label"
          :value="item.value"
        />
      </el-select>
      <el-button
        class="export-button"
        icon="el-icon-download"
        :loading="exporting"
        @click="$emit('export')"
      >
        导出筛选结果
      </el-button>
    </div>

    <div id="publish-task-list" class="task-list" role="list">
      <article
        v-for="task in tasks"
        :key="task.key"
        class="task-card"
        :class="{ 'is-selected': selectedKey === task.key }"
        role="listitem"
        :data-publish-task-key="task.key"
      >
        <button
          type="button"
          class="task-main"
          :aria-label="`查看 ${task.title} 详情`"
          @click="$emit('select-task', task)"
        >
          <span
            class="type-icon"
            :class="task.textType === 'article' ? 'is-article' : 'is-video'"
            aria-hidden="true"
          >
            <i
              :class="
                task.textType === 'article'
                  ? 'el-icon-document'
                  : 'el-icon-video-camera'
              "
            />
          </span>
          <span class="task-copy">
            <span class="task-heading">
              <strong class="task-title" :title="task.title">{{
                task.title
              }}</strong>
              <span class="type-badge">{{ task.typeLabel }}</span>
              <span
                class="status-badge"
                :class="`is-${task.statusGroup}`"
              >
                <span class="status-dot" aria-hidden="true" />
                {{ task.statusLabel }}
              </span>
            </span>
            <span class="task-meta">
              <span>{{ task.date }}</span>
              <span>{{ task.timeCaption }} {{ task.timeLabel }}</span>
              <span>{{ task.groupSummary }}</span>
              <span>{{ task.platformSummary }}</span>
              <span>{{ task.accountCount }} 个账号</span>
            </span>
            <span
              v-if="task.primaryMessage"
              class="task-message"
              :title="task.primaryMessage"
            >
              {{ task.primaryMessage }}
            </span>
            <span class="detail-preview">
              <span
                v-for="detail in task.previewDetails"
                :key="detail.key"
                class="detail-chip"
                :class="`is-${detail.statusGroup}`"
              >
                <span class="chip-account">{{ detail.accountLabel }}</span>
                <span class="chip-status">{{ detail.statusText }}</span>
              </span>
              <span v-if="task.moreDetails" class="more-details"
                >+{{ task.moreDetails }}</span
              >
            </span>
          </span>
          <span class="task-chevron" aria-hidden="true">
            <i class="el-icon-arrow-right" />
          </span>
        </button>
      </article>
    </div>

    <div v-if="!tasks.length" class="task-empty">
      <i class="el-icon-tickets" aria-hidden="true" />
      <strong>{{ emptyTitle }}</strong>
      <p>{{ emptyDescription }}</p>
      <el-button
        v-if="showReset"
        size="small"
        @click="$emit('reset-filters')"
      >
        查看全部任务
      </el-button>
    </div>

    <div v-if="total > pageSize" class="task-pagination">
      <el-button
        size="mini"
        icon="el-icon-arrow-left"
        :disabled="page <= 1"
        @click="$emit('page-change', page - 1)"
      >
        上一页
      </el-button>
      <span>第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 条</span>
      <el-button
        size="mini"
        :disabled="page >= totalPages"
        @click="$emit('page-change', page + 1)"
      >
        下一页
        <i class="el-icon-arrow-right el-icon--right" />
      </el-button>
    </div>
  </section>
</template>

<script>
import {
  TASK_CONTENT_TYPES,
  TASK_DATE_RANGES,
  TASK_STATUS_FILTERS,
} from "../publishTaskUtils.js";

export default {
  name: "PublishTaskList",
  props: {
    tasks: { type: Array, default: () => [] },
    total: { type: Number, default: 0 },
    page: { type: Number, default: 1 },
    pageSize: { type: Number, default: 30 },
    counts: { type: Object, default: () => ({}) },
    filters: { type: Object, required: true },
    platformOptions: { type: Array, default: () => [] },
    groupOptions: { type: Array, default: () => [] },
    selectedKey: { type: String, default: "" },
    hasAnyTasks: { type: Boolean, default: false },
    exporting: { type: Boolean, default: false },
  },
  data() {
    return {
      contentTypes: TASK_CONTENT_TYPES,
      dateRanges: TASK_DATE_RANGES,
    };
  },
  computed: {
    statusTabs() {
      return TASK_STATUS_FILTERS.map((item) => ({
        ...item,
        count:
          item.value === "all"
            ? Number(this.counts.total) || 0
            : Number(this.counts[item.value]) || 0,
      }));
    },
    totalPages() {
      return Math.max(1, Math.ceil(this.total / this.pageSize));
    },
    filtersActive() {
      return Boolean(
        this.filters.keyword ||
          this.filters.contentType !== "all" ||
          this.filters.platform ||
          this.filters.group ||
          this.filters.dateRange !== "all" ||
          this.filters.status !== "all"
      );
    },
    showReset() {
      return this.hasAnyTasks && this.filtersActive;
    },
    emptyTitle() {
      return this.hasAnyTasks ? "没有符合条件的任务" : "还没有发布任务";
    },
    emptyDescription() {
      return this.hasAnyTasks
        ? "可以调整状态、平台、分组或关键词后重试。"
        : "点击右上角「发布内容」开始，或将视频文件拖入本页。";
    },
  },
  methods: {
    setFilter(key, value) {
      this.$emit("filter-change", { [key]: value });
    },
    scrollToTask(key) {
      const cards = Array.from(
        this.$el.querySelectorAll("[data-publish-task-key]")
      );
      const target = cards.find(
        (card) => card.dataset.publishTaskKey === key
      );
      if (target) target.scrollIntoView({ block: "center" });
    },
    taskButton(key) {
      if (!key) return null;
      const cards = Array.from(
        this.$el.querySelectorAll("[data-publish-task-key]")
      );
      const target = cards.find(
        (card) => card.dataset.publishTaskKey === key
      );
      return target ? target.querySelector(".task-main") : null;
    },
    focusTask(key) {
      const button =
        this.taskButton(key) ||
        this.$el.querySelector(".task-main");
      if (button) button.focus({ preventScroll: true });
    },
  },
};
</script>

<style lang="scss" scoped>
@import "./taskStatusBadge";

.task-center {
  min-width: 0;
}

.status-tabs {
  display: flex;
  gap: 6px;
  padding: 4px;
  margin-bottom: 12px;
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
}

.status-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 34px;
  padding: 6px 12px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;

  strong {
    min-width: 20px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--bg);
    color: var(--text-2);
    font-size: 12px;
    font-weight: 600;
    text-align: center;
  }

  &:hover {
    color: var(--text);
    background: var(--bg-soft);
  }

  &.is-active {
    color: var(--acc);
    background: var(--acc-soft);
    font-weight: 600;

    strong {
      color: var(--acc);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--acc);
    outline-offset: -2px;
  }
}

.task-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px;
  margin-bottom: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
}

.search-field {
  flex: 1 1 240px;
  min-width: 190px;
}

.filter-select {
  width: 126px;
}

.type-select,
.date-select {
  width: 116px;
}

.export-button {
  margin-left: auto;
}

.task-list {
  display: grid;
  gap: 8px;
}

.task-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
  transition: border-color 0.16s ease, background-color 0.16s ease;

  &:hover {
    border-color: var(--acc);
  }

  &.is-selected {
    border-color: var(--acc);
    box-shadow: inset 3px 0 0 var(--acc);
  }
}

.task-main {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) 18px;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 13px 14px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--acc);
    outline-offset: -2px;
  }
}

.type-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg);
  color: var(--info);
  font-size: 18px;

  &.is-article {
    color: var(--warn);
  }
}

.task-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}

.task-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.task-title {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 14px;
  font-weight: 650;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.type-badge,
.status-badge,
.detail-chip,
.more-details {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  border: 1px solid var(--line);
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
}

.type-badge {
  padding: 0 7px;
  color: var(--text-2);
  background: var(--bg-soft);
}

.status-badge {
  @include publish-status-badge;
}

.task-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 0;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.5;

  span + span::before {
    margin: 0 6px;
    content: "·";
    color: var(--line);
  }
}

.task-message {
  overflow: hidden;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.detail-chip {
  max-width: 260px;
  gap: 5px;
  padding: 0 7px;
  overflow: hidden;
  color: var(--text-2);
  background: var(--bg);

  .chip-account {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chip-status {
    color: var(--text);
    white-space: nowrap;
  }

  &.is-attention .chip-status {
    color: var(--err);
  }

  &.is-running .chip-status {
    color: var(--acc);
  }

  &.is-scheduled .chip-status {
    color: var(--warn);
  }

  &.is-completed .chip-status {
    color: var(--ok);
  }
}

.more-details {
  padding: 0 7px;
  color: var(--text-2);
  background: var(--bg-soft);
}

.task-chevron {
  color: var(--text-2);
  text-align: right;
}

.task-empty {
  display: flex;
  align-items: center;
  flex-direction: column;
  padding: 52px 20px;
  border: 1px dashed var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
  color: var(--text-2);
  text-align: center;

  > i {
    margin-bottom: 12px;
    color: var(--text-2);
    font-size: 34px;
    opacity: 0.65;
  }

  strong {
    color: var(--text);
    font-size: 15px;
  }

  p {
    margin: 6px 0 14px;
    font-size: 13px;
  }
}

.task-pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 16px 0 4px;
  color: var(--text-2);
  font-size: 12px;
}

@media (max-width: 760px) {
  .task-main {
    grid-template-columns: 34px minmax(0, 1fr) 14px;
    gap: 9px;
    padding: 11px;
  }

  .type-icon {
    width: 34px;
    height: 34px;
  }

  .task-heading {
    flex-wrap: wrap;
  }

  .task-title {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .export-button {
    margin-left: 0;
  }
}
</style>
