<template>
  <el-drawer
    ref="drawer"
    :title="task ? '任务详情' : ''"
    :visible.sync="internalVisible"
    direction="rtl"
    size="520px"
    :append-to-body="true"
    :modal-append-to-body="true"
    custom-class="publish-task-drawer"
    @open="focusTargetRecord"
    @closed="$emit('closed')"
  >
    <div v-if="task" class="task-drawer-content">
      <section class="task-summary">
        <div class="summary-kicker">
          <span class="type-badge">{{ task.typeLabel }}</span>
          <span>{{ task.date }}</span>
          <span>{{ task.timeCaption }} {{ task.timeLabel }}</span>
        </div>
        <h3>{{ task.title }}</h3>
        <div class="summary-status">
          <span class="status-badge" :class="`is-${task.statusGroup}`">
            <span class="status-dot" aria-hidden="true" />
            {{ task.statusLabel }}
          </span>
          <span>{{ task.accountCount }} 个账号</span>
          <span>{{ task.recordCount }} 条平台记录</span>
        </div>
        <p
          v-if="task.primaryMessage"
          class="summary-message"
          :class="`is-${task.statusGroup}`"
        >
          {{ task.primaryMessage }}
        </p>
        <dl class="summary-facts">
          <div>
            <dt>发布分组</dt>
            <dd>{{ task.groupSummary }}</dd>
          </div>
          <div>
            <dt>目标平台</dt>
            <dd>{{ task.platformSummary }}</dd>
          </div>
          <div v-if="task.schedule">
            <dt>{{ task.schedule.label }}</dt>
            <dd>{{ task.schedule.text }}</dd>
          </div>
        </dl>
      </section>

      <section class="detail-section" aria-label="平台与账号进度">
        <div class="section-heading">
          <h4>平台与账号</h4>
          <span>{{ task.recordCount }} 条记录</span>
        </div>
        <div class="detail-list">
          <article
            v-for="detail in task.detailViews"
            :key="detail.key"
            class="detail-card"
            tabindex="-1"
            :data-publish-record-id="detail.id"
            :data-publish-record-date="detail.date"
          >
            <div class="detail-heading">
              <div class="detail-identity">
                <strong>{{ detail.accountLabel }}</strong>
                <span>{{ detail.pt }} · {{ detail.group || "未分组" }}</span>
              </div>
              <span
                class="status-badge"
                :class="`is-${detail.statusGroup}`"
              >
                <span class="status-dot" aria-hidden="true" />
                {{ detail.statusText }}
              </span>
            </div>
            <p v-if="detail.message" class="detail-message">
              {{ detail.message }}
            </p>
            <p v-if="detail.schedule" class="detail-schedule">
              <i class="el-icon-time" aria-hidden="true" />
              {{ detail.schedule.label }} {{ detail.schedule.text }}
            </p>
            <div class="detail-stats">
              <span>尝试 {{ detail.attemptCount }}</span>
              <span>重发 {{ detail.republishCount }}</span>
              <span class="is-success">成功 {{ detail.successCount }}</span>
              <button
                v-if="detail.failCount && detail.hasFailScreenshot"
                type="button"
                class="count-link is-fail"
                @click="$emit('screenshot', detail)"
              >
                失败 {{ detail.failCount }} · 查看截图
              </button>
              <span v-else class="is-fail"
                >失败 {{ detail.failCount }}</span
              >
              <button
                v-if="detail.abnormalCount && detail.hasFailScreenshot"
                type="button"
                class="count-link is-fail"
                @click="$emit('screenshot', detail)"
              >
                异常 {{ detail.abnormalCount }} · 查看截图
              </button>
              <span v-else-if="detail.abnormalCount" class="is-fail"
                >异常 {{ detail.abnormalCount }}</span
              >
            </div>
            <div
              v-if="
                detail.canInspectWindow ||
                (multiPlatformArticle && detail.canRepublish)
              "
              class="detail-actions"
            >
              <el-button
                v-if="detail.canInspectWindow"
                size="mini"
                plain
                :type="detail.windowActive ? 'primary' : 'info'"
                icon="el-icon-view"
                :loading="detail.windowLoading"
                @click="$emit('show-window', detail)"
              >
                查看窗口
              </el-button>
              <el-button
                v-if="multiPlatformArticle && detail.canRepublish"
                size="mini"
                plain
                icon="el-icon-refresh-right"
                @click="
                  $emit('republish-detail', {
                    detail,
                    returnFocus: $event.currentTarget,
                  })
                "
              >
                重发此平台
              </el-button>
            </div>
          </article>
        </div>
      </section>

      <div class="drawer-actions">
        <el-popconfirm
          :title="`删除后将移除 ${task.recordCount} 条平台发布记录，且不可恢复。`"
          confirm-button-text="删除任务"
          cancel-button-text="取消"
          icon="el-icon-warning"
          icon-color="var(--err)"
          @confirm="$emit('delete', task)"
        >
          <template #reference>
            <el-button
              type="text"
              class="delete-task-button"
              :disabled="deleting"
            >
              {{ deleting ? "删除中…" : "删除任务" }}
            </el-button>
          </template>
        </el-popconfirm>
        <div class="action-buttons">
          <el-button
            v-if="task.canGetStatus"
            :loading="task.statusLoading"
            :disabled="task.statusLoading"
            @click="$emit('get-status')"
          >
            获取状态
          </el-button>
          <el-button
            v-if="task.canRepublish && !multiPlatformArticle"
            type="primary"
            :disabled="task.statusLoading"
            @click="$emit('republish', $event.currentTarget)"
          >
            重新发布
          </el-button>
        </div>
      </div>
    </div>
  </el-drawer>
</template>

<script>
export default {
  name: "PublishTaskDrawer",
  props: {
    visible: { type: Boolean, default: false },
    task: { type: Object, default: null },
    focusRecordId: { type: String, default: "" },
    deleting: { type: Boolean, default: false },
  },
  computed: {
    internalVisible: {
      get() {
        return this.visible;
      },
      set(value) {
        this.$emit("update:visible", value);
      },
    },
    multiPlatformArticle() {
      return Boolean(
        this.task &&
          this.task.textType === "article" &&
          (this.task.platforms || []).length > 1
      );
    },
  },
  methods: {
    focusTargetRecord() {
      if (!this.focusRecordId) return;
      this.$nextTick(() => {
        const cards = Array.from(
          document.querySelectorAll(
            ".publish-task-drawer .detail-card[data-publish-record-id]"
          )
        );
        const target = cards.find(
          (card) =>
            String(card.dataset.publishRecordId) ===
            String(this.focusRecordId)
        );
        if (!target) return;
        target.scrollIntoView({ block: "center" });
        target.focus({ preventScroll: true });
      });
    },
    closeWithoutFocusRestore() {
      const drawer = this.$refs.drawer;
      // Element UI 2.x 关闭时会把焦点还给 prevActiveElement；
      // 重发会先打开编辑器，因此只清除本次恢复目标，避免抢走编辑器焦点。
      if (drawer) drawer.prevActiveElement = null;
      this.internalVisible = false;
    },
  },
};
</script>

<style lang="scss">
@import "@/styles/variables.scss";
@import "./taskStatusBadge";

/* 抽屉挂载到 body 后，用更高优先级避让固定标题栏的高度 */
.el-drawer.rtl.publish-task-drawer {
  top: $titleBarHeight;
  bottom: auto;
  height: calc(100% - #{$titleBarHeight});
}

.publish-task-drawer {
  width: min(520px, 100vw) !important;
  background: var(--bg-soft);
  color: var(--text);

  .el-drawer__header {
    margin-bottom: 0;
    padding: 16px 20px;
    border-bottom: 1px solid var(--line);
    color: var(--text);
    font-size: 16px;
    font-weight: 650;
  }

  .el-drawer__body {
    overflow: hidden;
  }

  .task-drawer-content {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .task-summary {
    padding: 16px 20px;
    border-bottom: 1px solid var(--line);
    background: var(--card);

    h3 {
      margin: 8px 0 10px;
      color: var(--text);
      font-size: 18px;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }
  }

  .summary-kicker,
  .summary-status {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 10px;
    color: var(--text-2);
    font-size: 12px;
  }

  .type-badge {
    padding: 0 7px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--bg-soft);
    line-height: 18px;
  }

  .status-badge {
    @include publish-status-badge;
  }

  .summary-message {
    margin: 12px 0 0;
    padding: 9px 11px;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--text-2);
    font-size: 12px;
    line-height: 1.55;
    overflow-wrap: anywhere;

    &.is-attention {
      color: var(--err);
      border-color: rgba(248, 113, 113, 0.35);
      background: rgba(248, 113, 113, 0.08);
    }
  }

  .summary-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 16px;
    margin: 14px 0 0;

    div {
      min-width: 0;
    }

    div:last-child:nth-child(3) {
      grid-column: 1 / -1;
    }

    dt {
      color: var(--text-2);
      font-size: 11px;
    }

    dd {
      margin: 3px 0 0;
      color: var(--text);
      font-size: 13px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
  }

  .detail-section {
    flex: 1;
    min-height: 0;
    padding: 16px 20px;
    overflow-y: auto;
  }

  .section-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 10px;

    h4 {
      margin: 0;
      color: var(--text);
      font-size: 14px;
    }

    span {
      color: var(--text-2);
      font-size: 12px;
    }
  }

  .detail-list {
    display: grid;
    gap: 10px;
  }

  .detail-card {
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--card);

    &:focus {
      outline: 2px solid var(--acc);
      outline-offset: 2px;
    }
  }

  .detail-heading,
  .detail-identity,
  .detail-stats,
  .detail-actions,
  .drawer-actions,
  .action-buttons {
    display: flex;
    align-items: center;
  }

  .detail-heading {
    justify-content: space-between;
    gap: 10px;
  }

  .detail-identity {
    min-width: 0;
    align-items: flex-start;
    flex-direction: column;
    gap: 2px;

    strong {
      max-width: 100%;
      overflow: hidden;
      color: var(--text);
      font-size: 13px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    span {
      color: var(--text-2);
      font-size: 11px;
    }
  }

  .detail-message {
    margin: 8px 0 0;
    color: var(--text-2);
    font-size: 12px;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .detail-schedule {
    margin: 7px 0 0;
    color: var(--warn);
    font-size: 12px;
  }

  .detail-stats {
    flex-wrap: wrap;
    gap: 4px 10px;
    margin-top: 9px;
    color: var(--text-2);
    font-size: 11px;

    .is-success {
      color: var(--ok);
    }

    .is-fail {
      color: var(--err);
    }
  }

  .count-link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--err);
    font: inherit;
    text-decoration: underline dotted;
    text-underline-offset: 3px;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--err);
      outline-offset: 2px;
    }
  }

  .detail-actions {
    gap: 8px;
    margin-top: 10px;
  }

  .drawer-actions {
    flex-shrink: 0;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 20px;
    border-top: 1px solid var(--line);
    background: var(--card);
  }

  .action-buttons {
    gap: 8px;
  }

  .delete-task-button {
    padding-left: 0;
    color: var(--err);
  }
}

@media (max-width: 600px) {
  .publish-task-drawer {
    .task-summary,
    .detail-section {
      padding-right: 14px;
      padding-left: 14px;
    }

    .drawer-actions {
      align-items: stretch;
      flex-direction: column;
      padding: 10px 14px;
    }

    .action-buttons {
      justify-content: flex-end;
    }
  }
}
</style>
