<template>
  <!-- 页面改造标签：发布管理 · 方案A · 2026-12-17 -->
  <div
    class="page-shell video-manager-page"
    data-page-redesign="发布管理-方案A-20261217"
    @dragover.prevent
    @drop.prevent="onDropVideoFile"
  >
    <header class="publish-page-head">
      <div class="publish-page-title">
        <h1>发布管理</h1>
        <p>统一管理视频、文章发布与定时任务，优先处理异常和待核对结果。</p>
      </div>
      <div class="head-actions">
        <el-dropdown trigger="click" @command="handleCreateCommand">
          <el-button type="primary">
            <img class="publish-content-logo" src="@/assets/publish-logo.png" alt="" />
            发布内容
            <i class="el-icon-arrow-down el-icon--right" />
          </el-button>
          <el-dropdown-menu slot="dropdown">
            <el-dropdown-item command="video" icon="el-icon-video-camera">
              发布视频
            </el-dropdown-item>
            <el-dropdown-item command="directory" icon="el-icon-folder">
              目录批量发布
            </el-dropdown-item>
            <el-dropdown-item command="article" icon="el-icon-document">
              发布文章
            </el-dropdown-item>
          </el-dropdown-menu>
        </el-dropdown>
        <el-button
          plain
          icon="el-icon-download"
          @click="handleCanvasImport"
        >
          从硕米TV导入
        </el-button>
        <el-dropdown trigger="click" @command="handleMoreCommand">
          <el-button plain>
            更多
            <i class="el-icon-arrow-down el-icon--right" />
          </el-button>
          <el-dropdown-menu slot="dropdown">
            <el-dropdown-item command="feature">
              问题与新需求
            </el-dropdown-item>
            <el-dropdown-item command="qq">加入作者QQ群</el-dropdown-item>
            <el-dropdown-item command="github">GitHub Star</el-dropdown-item>
          </el-dropdown-menu>
        </el-dropdown>
      </div>
    </header>

    <LocalVideoPublish
      ref="localPublishRef"
      @select-canvas-image="openCanvasPicker('video-cover')"
      @published="loadRecords"
    />
    <LocalArticlePublish
      ref="articlePublishRef"
      @select-canvas-image="openCanvasPicker('article-' + $event)"
      @published="loadRecords"
    />
    <CanvasAssetPicker ref="canvasPicker" :apply-asset="applyCanvasAsset" />

    <publish-task-list
      ref="taskList"
      :tasks="pageTasks"
      :total="filteredTasks.length"
      :page="taskPage"
      :page-size="taskPageSize"
      :counts="taskStatusCounts"
      :filters="taskFilters"
      :platform-options="platformOptions"
      :group-options="groupOptions"
      :selected-key="selectedTaskKey"
      :has-any-tasks="allTasks.length > 0"
      :exporting="exportingHistory"
      @filter-change="handleFilterChange"
      @page-change="handlePageChange"
      @select-task="openTaskDrawer"
      @export="exportHistory"
      @reset-filters="resetTaskFilters"
    />

    <publish-task-drawer
      ref="taskDrawer"
      :visible.sync="taskDrawerVisible"
      :task="selectedTaskForDrawer"
      :focus-record-id="focusRecordId"
      :deleting="deletingTask"
      @closed="handleTaskDrawerClosed"
      @get-status="getSelectedTaskStatus"
      @republish="republishSelectedTask"
      @republish-detail="republishSelectedTaskFromDetail"
      @screenshot="openSelectedTaskScreenshot"
      @show-window="showSelectedTaskWindow"
      @delete="deleteSelectedTask"
    />

    <!-- 发布失败截图：点记录里的「失败 / 异常」次数打开 -->
    <el-dialog
      title="发布失败截图"
      :visible.sync="screenshotDialogVisible"
      width="72%"
      top="6vh"
      append-to-body
    >
      <div v-loading="screenshotLoading" class="shot-body">
        <div v-if="screenshotPath" class="shot-path">{{
          failScreenshotName(screenshotPath)
        }}</div>
        <img
          v-if="screenshotDataUrl"
          :src="screenshotDataUrl"
          class="shot-img"
          alt="发布失败截图"
        />
        <el-alert
          v-else-if="screenshotError && !screenshotLoading"
          :title="screenshotError"
          type="warning"
          :closable="false"
          show-icon
        />
        <div
          v-else-if="!screenshotLoading"
          class="shot-empty"
        >
          暂无截图
        </div>
      </div>
      <div slot="footer">
        <el-button size="mini" @click="openFailScreenshotExternally"
          >用系统看图打开</el-button
        >
        <el-button type="primary" size="mini" @click="screenshotDialogVisible = false"
          >关闭</el-button
        >
      </div>
    </el-dialog>

    <!-- 旧的 <webview> 登录弹窗已迁移到主进程独立 BrowserWindow -->
  </div>
</template>

<script>
import { ipcRenderer } from "electron";
import dataRequest from "@/utils/dataRequest";
import ptConfig from "@/utils/configUrl";
import LocalVideoPublish from "@/components/LocalVideoPublish.vue";
import LocalArticlePublish from "@/components/LocalArticlePublish.vue";
import CanvasAssetPicker from "@/components/canvas/CanvasAssetPicker.vue";
import PublishTaskList from "./components/PublishTaskList.vue";
import PublishTaskDrawer from "./components/PublishTaskDrawer.vue";
import { normalizeVideoRecordMetadata } from "../../../shared/videoMetadata.js";
import {
  buildAccountPartitionOf,
  recordAccountKeyOf,
  recordGroupOf,
} from "../../../shared/accountIdentity.js";
import { buildPublishHistoryCsv } from "../../../shared/publishHistoryCsv.js";
import {
  buildPublishWindowQuery,
  matchPublishWindowEntry,
} from "../../../shared/publishWindowMatch.js";
import { resolvePublishCompletion } from "../../../shared/publishResult.js";
import {
  buildPublishTasks,
  collectPublishTaskDeleteItems,
  collectPublishTaskOptions,
  dateRangeStart,
  filterPublishTasks,
  findPublishTaskByRecord,
  sortPublishTasks,
  summarizePublishDeleteResults,
  summarizePublishTasks,
  taskToExportGroups,
} from "./publishTaskUtils.js";

const DEFAULT_TASK_FILTERS = Object.freeze({
  status: "all",
  contentType: "all",
  platform: "",
  group: "",
  dateRange: "all",
  keyword: "",
});
const TASK_PAGE_SIZE = 30;

export default {
  name: "VideoManager",
  components: {
    LocalVideoPublish,
    LocalArticlePublish,
    CanvasAssetPicker,
    PublishTaskList,
    PublishTaskDrawer,
  },
  data() {
    return {
      ptConfig,
      managementKind: "local",
      dataList: {},
      exportingHistory: false,
      taskHandlers: new Map(),
      statusLoadingMap: {},
      taskFilters: { ...DEFAULT_TASK_FILTERS },
      taskPage: 1,
      taskPageSize: TASK_PAGE_SIZE,
      selectedTaskKey: "",
      taskDrawerVisible: false,
      focusRecordId: "",
      deletingTask: false,
      skipDrawerFocusRestore: false,
      // 发布失败截图弹窗
      screenshotDialogVisible: false,
      screenshotLoading: false,
      screenshotDataUrl: "",
      screenshotError: "",
      screenshotPath: "",
      // 当前活跃后台发布窗口（含同进程 GUI 任务与独立 CLI/MCP 子进程）
      activePublishWindows: [],
      inspectingWindowKey: "",
    };
  },
  computed: {
    allTasks() {
      return buildPublishTasks(this.dataList);
    },
    contentTasks() {
      return filterPublishTasks(this.allTasks, {
        contentType: this.taskFilters.contentType,
      });
    },
    taskOptions() {
      return collectPublishTaskOptions(this.contentTasks);
    },
    platformOptions() {
      return this.taskOptions.platformOptions;
    },
    groupOptions() {
      return this.taskOptions.groupOptions;
    },
    dateFrom() {
      return dateRangeStart(this.taskFilters.dateRange);
    },
    baseTasks() {
      return filterPublishTasks(this.contentTasks, {
        platform: this.taskFilters.platform,
        group: this.taskFilters.group,
        keyword: this.taskFilters.keyword,
        dateFrom: this.dateFrom,
      });
    },
    taskStatusCounts() {
      return summarizePublishTasks(this.baseTasks);
    },
    filteredTasks() {
      return sortPublishTasks(
        filterPublishTasks(this.baseTasks, {
          statusGroup: this.taskFilters.status,
        }),
        this.taskFilters.status
      );
    },
    taskTotalPages() {
      return Math.max(1, Math.ceil(this.filteredTasks.length / this.taskPageSize));
    },
    pageTasks() {
      const start = (this.taskPage - 1) * this.taskPageSize;
      return this.filteredTasks.slice(start, start + this.taskPageSize);
    },
    selectedTask() {
      if (!this.selectedTaskKey) return null;
      return (
        this.allTasks.find((task) => task.key === this.selectedTaskKey) || null
      );
    },
    selectedTaskForDrawer() {
      const task = this.selectedTask;
      if (!task || !task.row) return null;
      return {
        ...task,
        canGetStatus: this.canGetStatus(task.row),
        canRepublish: this.canRepublish(task.row),
        statusLoading: this.isStatusLoading(task.row),
        detailViews: task.detailViews.map((detail) => ({
          ...detail,
          canRepublish: this.canRepublish(task.row),
          canInspectWindow: this.canInspectPublishWindow(
            task.row,
            detail.original
          ),
          windowActive: this.hasActivePublishWindow(
            task.row,
            detail.original
          ),
          windowLoading: this.isInspectingWindow(task.row, detail.original),
        })),
      };
    },
    visibleRecordGroups() {
      return taskToExportGroups(this.filteredTasks);
    },
  },
  watch: {
    "$route.query.recordId"() {
      this.focusActivityRecord();
    },
    taskTotalPages(totalPages) {
      if (this.taskPage > totalPages) this.taskPage = totalPages;
      if (this.taskPage < 1) this.taskPage = 1;
    },
    selectedTask(task) {
      if (!task && this.taskDrawerVisible) {
        this.taskDrawerVisible = false;
        this.focusRecordId = "";
      }
    },
  },
  mounted() {
    this._onPuppeteerDone = (event, data) => {
      const { taskId } = data;
      const handler = this.taskHandlers.get(taskId);
      if (handler) {
        handler(data);
        this.taskHandlers.delete(taskId);
      } else if (data?.historyPersisted) {
        this.loadRecords();
      } else {
        this.syncPublishProgress(data);
      }
      this.refreshActivePublishWindows();
    };
    ipcRenderer.on("puppeteerFile-done", this._onPuppeteerDone);
    this._onScheduledPublishRecordChanged = () => this.loadRecords();
    ipcRenderer.on("scheduledPublish:record-changed", this._onScheduledPublishRecordChanged);
    this.startActiveWindowPolling();
  },
  beforeDestroy() {
    ipcRenderer.removeListener("puppeteerFile-done", this._onPuppeteerDone);
    ipcRenderer.removeListener("scheduledPublish:record-changed", this._onScheduledPublishRecordChanged);
    this.stopActiveWindowPolling();
  },
  activated() {
    this.loadRecords();
    this.startActiveWindowPolling();
  },
  deactivated() {
    this.stopActiveWindowPolling();
  },
  methods: {
    startActiveWindowPolling() {
      this.refreshActivePublishWindows();
      if (this._activeWindowTimer) return;
      this._activeWindowTimer = setInterval(() => {
        this.refreshActivePublishWindows({ reloadOnChange: true });
      }, 3000);
    },
    stopActiveWindowPolling() {
      if (this._activeWindowTimer) {
        clearInterval(this._activeWindowTimer);
        this._activeWindowTimer = null;
      }
    },
    async refreshActivePublishWindows({ reloadOnChange = false } = {}) {
      if (this._activeWindowRefreshing) return;
      this._activeWindowRefreshing = true;
      try {
        const list = await ipcRenderer.invoke("publish:list-active-windows");
        const nextList = Array.isArray(list) ? list : [];
        const sig = nextList
          .map((item) => item && item.key)
          .filter(Boolean)
          .sort()
          .join("|");
        const prevSig = this._lastActiveWindowSig;
        this._lastActiveWindowSig = sig;
        if (!this._activeWindowsInitialized || sig !== prevSig) {
          this.activePublishWindows = nextList;
          this._activeWindowsInitialized = true;
        }
        if (reloadOnChange && prevSig !== undefined && sig !== prevSig) {
          this.loadRecords();
        }
      } catch (_) {
      } finally {
        this._activeWindowRefreshing = false;
      }
    },
    windowActionKey(row, sub) {
      const q = buildPublishWindowQuery(row, sub);
      return [q.recordId, q.pt, q.partition || q.phone, q.selectedFile || q.textOtherName].join("|");
    },
    hasActivePublishWindow(row, sub) {
      if (!sub || !this.activePublishWindows.length) return false;
      return Boolean(
        matchPublishWindowEntry(
          this.activePublishWindows,
          buildPublishWindowQuery(row, sub)
        )
      );
    },
    canInspectPublishWindow(row, sub) {
      if (!sub) return false;
      return (
        sub.publishStatus === "publishing" ||
        sub.publishStatus === "drafting" ||
        this.hasActivePublishWindow(row, sub)
      );
    },
    isInspectingWindow(row, sub) {
      return this.inspectingWindowKey === this.windowActionKey(row, sub);
    },
    async handleShowPublishWindow(row, sub) {
      const key = this.windowActionKey(row, sub);
      if (this.inspectingWindowKey === key) return;
      this.inspectingWindowKey = key;
      try {
        const query = buildPublishWindowQuery(row, sub);
        const res = await ipcRenderer.invoke("publish:show-window", query);
        if (res && res.ok) {
          this.$message.success(
            "已将后台发布窗口切到前台（点窗口关闭可选择退回后台继续）"
          );
        } else {
          await this.refreshActivePublishWindows();
          this.loadRecords();
          this.$message.info(
            (res && res.message) ||
              "当前没有运行中的发布窗口（可能仍在排队或任务已结束），已刷新状态"
          );
        }
      } catch (err) {
        this.$message.error(
          "打开发布窗口失败：" + (err && err.message ? err.message : err)
        );
      } finally {
        if (this.inspectingWindowKey === key) {
          this.inspectingWindowKey = "";
        }
      }
    },
    async exportHistory() {
      if (this.exportingHistory) return;
      const { csv, recordCount } = buildPublishHistoryCsv(this.visibleRecordGroups);
      if (!recordCount) {
        this.$message.info("当前没有可导出的发布记录");
        return;
      }
      this.exportingHistory = true;
      try {
        const result = await ipcRenderer.invoke("publish:export-history", { csv });
        if (result && result.ok) {
          this.$message.success(`已导出 ${recordCount} 条平台发布记录`);
        } else if (!result || !result.canceled) {
          this.$message.error((result && result.message) || "导出失败");
        }
      } catch (error) {
        this.$message.error("导出失败：" + error.message);
      } finally {
        this.exportingHistory = false;
      }
    },
    getStatusRowKey(row) {
      if (!row) return "";
      // 账号身份按登录主键 accountKey（回退历史 phone "-" 前缀）
      return [
        row.textOtherName || "",
        recordAccountKeyOf(row),
        row.selectedFile || "",
      ].join("-");
    },
    isStatusLoading(row) {
      const key = this.getStatusRowKey(row);
      return !!this.statusLoadingMap[key];
    },
    async handleGetStatus(row) {
      if (!this.canGetStatus(row) || this.isStatusLoading(row)) return;
      const isJuejinArticle = (item) =>
        item && item.textType === "article" && item.pt === "掘金";
      const isNativeSchedule = (item) =>
        item && (item.scheduleMode === "native" || item.nativeScheduleAt);
      // 只处理「还没拿到作品链接」或「状态仍是发布中」的记录：
      // 拉取该平台作品列表，按标题匹配命中即发布成功（#71：已有链接但状态
      // 卡在「发布中」的记录允许再次核对，否则手动补救路径不存在）
      const targets = (row.showAlltype || []).filter(
        (item) =>
          item &&
          // 普通标题匹配不含 timer / 公开状态证据，不能把平台排期升级成已发布。
          !isNativeSchedule(item) &&
          (!item.videoLink || item.publishStatus === "publishing") &&
          (item.textType !== "article" || isJuejinArticle(item))
      );
      if (!targets.length) {
        this.$message.info((row.showAlltype || []).some(isNativeSchedule)
          ? "原生排期请到平台核对排期及公开状态"
          : "没有需要获取状态的记录");
        return;
      }
      const key = this.getStatusRowKey(row);
      this.$set(this.statusLoadingMap, key, true);
      try {
        const tasks = targets.map((item, idx) => ({
          key: String(idx),
          group: recordGroupOf(item),
          platform: item.pt,
          partition: buildAccountPartitionOf(item, item.pt),
          title: item.title || item.bt || item.textOtherName || "",
        }));
        const res = await ipcRenderer.invoke("stats:match-works", { tasks });
        const matches = (res && res.matches) || {};
        let okCount = 0;
        for (const [idx, m] of Object.entries(matches)) {
          if (!m || !m.found) continue;
          const item = targets[Number(idx)];
          if (!item) continue;
          const payload = JSON.parse(JSON.stringify(item));
          delete payload.showAlltype;
          // 视频号等平台无法构造作品直链时，用作品管理页兜底（与掘金逻辑一致）
          const fallbackUrl =
            this.ptConfig[item.pt] && this.ptConfig[item.pt].listIndex
              ? this.ptConfig[item.pt].listIndex
              : "";
          await dataRequest({
            type: "update",
            fileName: "pushData",
            item: {
              ...payload,
              status: true,
              videoLink: m.url || fallbackUrl,
              // 命中即发布成功：与 syncPublishProgress 成功分支对齐，
              // 否则标签渲染取 publishStatus 永远停在「发布中」（#71）
              publishStatus:
                item.publishMode === "draft" ? "draft" : "success",
              publishSuccessCount:
                this.normalizeCount(item.publishSuccessCount) + 1,
              lastPublishMessage: "已通过作品列表确认发布",
              lastPublishAt: Date.now(),
            },
          });
          okCount++;
        }
        const failCount = targets.length - okCount;
        const errors = (res && res.errors) || [];
        if (okCount > 0 && failCount === 0) {
          this.$message.success(`全部 ${okCount} 条记录已确认发布成功`);
        } else if (okCount > 0) {
          this.$message.warning(
            `${okCount} 条已确认发布成功，${failCount} 条未在作品列表中找到`
          );
        } else if (errors.length) {
          this.$message.error(
            "获取失败：" +
              errors.map((e) => `${e.group}·${e.platform} ${e.error}`).join("；")
          );
        } else {
          this.$message.warning(
            "作品列表中未找到对应视频，可能尚未发布成功或被平台删除"
          );
        }
        // 刷新发布记录
        const r = await dataRequest({ type: "get", fileName: "pushData" });
        this.initDataFiltered(r.data || {});
      } catch (err) {
        this.$message.error(
          "获取状态失败：" + (err && err.message ? err.message : err)
        );
      } finally {
        this.$set(this.statusLoadingMap, key, false);
      }
    },
    canGetStatus(row) {
      if (!row) return false;
      if (row.textType !== "article") return true;
      return (row.showAlltype || [row]).some(
        (item) => item && item.textType === "article" && item.pt === "掘金"
      );
    },
    normalizeCount(v) {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    },
    // ── 发布失败截图 ────────────────────────────────────────────
    // 主进程在平台 handler 失败、或「发布会话疑似没发出去」时截图，
    // 文件名随 donePayload.failScreenshot 返回。这里只负责落库 + 展示。
    pickFailScreenshot(payload, row) {
      const shot = payload && payload.failScreenshot;
      if (shot) return String(shot);
      return String((row && row.failScreenshot) || "");
    },
    hasFailScreenshot(row) {
      return !!this.getFailScreenshot(row);
    },
    /** 详情里的截图路径可能是「本子记录」或某个平台子记录，取第一个存在的 */
    getFailScreenshot(row) {
      if (!row) return "";
      if (row.failScreenshot) return String(row.failScreenshot);
      const hit = (row.showAlltype || row.details || []).find(
        (item) => item && item.failScreenshot
      );
      return hit ? String(hit.failScreenshot) : "";
    },
    failScreenshotName(filePath) {
      const segments = String(filePath || "").split(/[\\/]/);
      return segments[segments.length - 1] || "";
    },
    async openFailScreenshot(row, sub) {
      const filePath = this.getFailScreenshot(sub || row);
      if (!filePath) return;
      this.screenshotLoading = true;
      this.screenshotDialogVisible = true;
      this.screenshotPath = filePath;
      this.screenshotDataUrl = "";
      this.screenshotError = "";
      try {
        const result = await ipcRenderer.invoke(
          "publish:readFailScreenshot",
          filePath
        );
        if (result && result.ok) {
          this.screenshotDataUrl = result.dataUrl;
        } else {
          this.screenshotError =
            (result && result.message) || "读取失败截图失败";
        }
      } catch (e) {
        this.screenshotError = (e && e.message) || "读取失败截图失败";
      } finally {
        this.screenshotLoading = false;
      }
    },
    async openFailScreenshotExternally() {
      if (!this.screenshotPath) return;
      try {
        const ok = await ipcRenderer.invoke(
          "publish:openFailScreenshot",
          this.screenshotPath
        );
        if (!ok) this.$message.warning("截图文件不存在或已被自动清理");
      } catch (e) {
        this.$message.error("打开截图失败：" + ((e && e.message) || e));
      }
    },
    isPublishFailed(row) {
      if (!row) return false;
      if (
        ["fail", "failed", "expired", "abnormal", "login_required"].includes(
          String(row.publishStatus || "")
        )
      )
        return true;
      if (
        Number(row.publishFailCount) > 0 &&
        Number(row.publishSuccessCount) === 0
      )
        return true;
      if (String(row.lastPublishMessage || "").includes("失败")) return true;
      if (String(row.lastPublishMessage || "").includes("过期")) return true;
      return false;
    },
    canRepublish(row) {
      return row && (row.textType === "local" || row.textType === "article");
    },
    async handleRepublish(
      row,
      returnFocus = document.activeElement,
      options = {}
    ) {
      if (this._openingRepublish) return false;
      this._openingRepublish = true;
      try {
        const opened = await this.openHistoryEditor(
          row,
          returnFocus,
          options
        );
        if (!opened && returnFocus?.isConnected) returnFocus.focus();
        return opened;
      } catch (error) {
        this.$message.error(error.message || "无法打开历史记录，请重试");
        if (returnFocus?.isConnected) returnFocus.focus();
        return false;
      } finally {
        this._openingRepublish = false;
      }
    },
    async openHistoryEditor(row, returnFocus, options = {}) {
      const platform = String(options.platform || "").trim();
      const editorReturnFocus = options.editorReturnFocus || returnFocus;
      const allDetails = (row && row.showAlltype) || [];
      const details = platform
        ? allDetails.filter(
            (record) =>
              record && String(record.pt || "").trim() === platform
          )
        : allDetails;
      if (!details.length) {
        this.$message.warning("当前记录没有可重发的平台");
        return;
      }
      if (editorReturnFocus && editorReturnFocus.isConnected === false) return;
      const records = details.map((record) => {
        const target = {
          id: record.id,
          date: record.date,
          pt: record.pt,
          phone: record.phone,
          group: recordGroupOf(record),
          partition: record.partition,
          accountKey: recordAccountKeyOf(record),
          failed: this.isPublishFailed(record),
          publishAttemptCount: Number(record.publishAttemptCount) || 1,
          republishCount: Number(record.republishCount),
        };
        if (row.textType === "article") return target;
        const metadata = normalizeVideoRecordMetadata(record);
        return {
          ...target,
          description: metadata.description,
          shortTitle: metadata.shortTitle,
          tags: metadata.tags,
        };
      });
      const failedTargets = records.filter((record) => record.failed);
      if (row.textType === "article") {
        const sample = details[0] || {};
        const ok = this.$refs.articlePublishRef.openRepublish({
          returnFocus: editorReturnFocus,
          sample,
          records,
          failedTargets,
        });
        if (!ok) return;
        if (failedTargets.length === 0) {
          this.$message.info(
            "未检测到失败平台，已打开发布弹窗，请手动勾选需要重发的平台。"
          );
        }
        return true;
      }
      let filePath = details.map((v) => v && v.filePath).find(Boolean);
      const remoteFileUrl = details
        .map((v) => v && v.remoteFileUrl)
        .find(Boolean);
      const localFileExists =
        filePath && (await ipcRenderer.invoke("fs:existsSync", filePath));
      if (!filePath || (!localFileExists && !remoteFileUrl)) {
        if (!localFileExists && filePath) {
          this.$message.info("本地视频文件已不存在，请重新选择视频文件。");
        } else {
          this.$message.info("历史记录缺少视频路径，请先重新选择视频文件。");
        }
        filePath = await ipcRenderer.invoke("dialog:openVideoFile");
        if (!filePath) {
          this.$message.warning("未选择视频文件，已取消重发。");
          return;
        }
      } else if (!localFileExists && remoteFileUrl) {
        // 本地文件已删除但有远程 URL，先下载到本地再重发
        try {
          await this.$confirm(
            "本地视频文件已清理，是否从远程地址重新下载？",
            "重新发布",
            {
              confirmButtonText: "重新下载",
              cancelButtonText: "手动选择文件",
              distinguishCancelAndClose: true,
              type: "warning",
            }
          );
          const loading = this.$loading({
            lock: true,
            text: "正在下载远程视频…",
            background: "rgba(0, 0, 0, 0.7)",
          });
          try {
            filePath = await ipcRenderer.invoke(
              "publish:downloadRemoteFile",
              remoteFileUrl
            );
            this.$message.success("远程视频下载完成");
          } catch (dlErr) {
            this.$message.error(
              "远程视频下载失败: " + (dlErr.message || dlErr)
            );
            return;
          } finally {
            loading.close();
          }
        } catch (action) {
          if (action === "close") {
            this.$message.info("已取消重发。");
            return;
          }
          // 用户选择手动选择文件
          filePath = await ipcRenderer.invoke("dialog:openVideoFile");
          if (!filePath) {
            this.$message.warning("未选择视频文件，已取消重发。");
            return;
          }
        }
      } else {
        let shouldChooseNewVideo = false;
        try {
          await this.$confirm("是否重新选择视频文件后再重发？", "重新发布", {
            confirmButtonText: "重新选择视频",
            cancelButtonText: "沿用原视频",
            distinguishCancelAndClose: true,
            type: "warning",
          });
          shouldChooseNewVideo = true;
        } catch (action) {
          if (action === "close") {
            this.$message.info("已取消重发。");
            return;
          }
        }
        if (shouldChooseNewVideo) {
          const selectedPath = await ipcRenderer.invoke("dialog:openVideoFile");
          if (!selectedPath) {
            this.$message.warning("未选择视频文件，已取消重发。");
            return;
          }
          filePath = selectedPath;
        }
      }

      const sample = details[0] || {};
      const description = records.find((item) => item.description)?.description || "";
      const shortTitle = records.find((item) => item.pt === "视频号" && item.shortTitle)?.shortTitle || "";

      const ok = this.$refs.localPublishRef.openRepublish({
        returnFocus: editorReturnFocus,
        filePath,
        textOtherName: sample.textOtherName || "",
        form: {
          title: sample.bookName || sample.textOtherName || "",
          bt1: sample.bt || "",
          description,
          shortTitle,
          tags: sample.tags || sample.bq || "",
          bq: sample.bq || "",
          creativeStatement: sample.creativeStatement,
          coverPath: sample.coverPath || "",
          horizontalCoverPath: sample.horizontalCoverPath || "",
          noDownload: sample.noDownload === true,
          collection: String(sample.collection || "").trim(),
        },
        records,
        failedTargets,
      });
      if (!ok) return;
      if (failedTargets.length === 0) {
        this.$message.info(
          "未检测到失败平台，已打开发布弹窗，请手动勾选需要重发的平台。"
        );
      }
      return true;
    },
    getFileName(filePath) {
      if (!filePath) return "";
      const s = String(filePath).replace(/\\/g, "/");
      const arr = s.split("/");
      return arr[arr.length - 1] || "";
    },
    fillPublishStats(row) {
      const copyRow = { ...row };
      const attemptCount = Number(copyRow.publishAttemptCount) || 1;
      copyRow.publishAttemptCount = attemptCount;
      copyRow.republishCount = Number(copyRow.republishCount);
      if (
        !Number.isFinite(copyRow.republishCount) ||
        copyRow.republishCount < 0
      ) {
        copyRow.republishCount = Math.max(0, attemptCount - 1);
      }
      copyRow.publishSuccessCount = this.normalizeCount(
        copyRow.publishSuccessCount
      );
      copyRow.publishFailCount = this.normalizeCount(copyRow.publishFailCount);
      copyRow.publishAbnormalCount = this.normalizeCount(
        copyRow.publishAbnormalCount
      );
      copyRow.publishStatus = copyRow.publishStatus || "publishing";
      // 「发布中」超过 10 分钟未收敛的记录标记为待核对，不能无限挂着（#71）；
      // 只改展示层数据，底层记录仍可被「获取状态」重新确认
      if (
        copyRow.publishStatus === "publishing" &&
        copyRow.lastPublishAt &&
        Date.now() - Number(copyRow.lastPublishAt) > 10 * 60 * 1000
      ) {
        copyRow.publishStatus = "abnormal";
        copyRow.lastPublishMessage =
          copyRow.lastPublishMessage ||
          "发布状态超过 10 分钟未确认，请点「获取状态」人工核对";
      }
      return copyRow;
    },
    recordValue(value) {
      return String(value || "");
    },
    getRecordPhone(row) {
      // 记录身份键：accountKey（回退历史 phone "-" 前缀）
      return recordAccountKeyOf(row);
    },
    getArticleField(row, key) {
      if (!row) return "";
      if (row[key] !== undefined && row[key] !== null)
        return this.recordValue(row[key]);
      const data = row.data || {};
      return this.recordValue(data[key]);
    },
    getArticleTags(row) {
      if (!row) return "";
      const data = row.data || {};
      return this.recordValue(row.bq || row.tags || data.bq || data.tags);
    },
    buildArticleMergeKey(row) {
      return [
        this.recordValue(row && row.textOtherName),
        this.recordValue(row && row.textType),
        this.getRecordPhone(row),
        this.recordValue(row && row.partition),
        this.recordValue(row && row.selectedFile),
        this.getArticleField(row, "content"),
        this.getArticleField(row, "articleFilePath"),
        this.getArticleField(row, "coverPath"),
        this.getArticleField(row, "category"),
        this.getArticleTags(row),
        this.getArticleField(row, "summary"),
      ].join("\u0001");
    },
    isSameArticlePublishRecord(record, target) {
      return (
        this.buildArticleMergeKey(record) === this.buildArticleMergeKey(target)
      );
    },
    findLocalPublishRecord(donePayload) {
      const textType = donePayload.textType || "local";
      const textOtherName =
        donePayload.textOtherName ||
        (donePayload.data && donePayload.data.textOtherName) ||
        "";
      const selectedFile =
        donePayload.selectedFile || this.getFileName(donePayload.filePath);
      const pt = donePayload.pt;
      // 账号身份：partition 优先，回退 accountKey（再回退历史 phone 前缀）
      const payloadPartition = String(donePayload.partition || "");
      const payloadKey = recordAccountKeyOf(donePayload);
      const sameAccount = (sub) => {
        if (
          payloadPartition &&
          String(sub.partition || "") &&
          String(sub.partition) === payloadPartition
        ) {
          return true;
        }
        return recordAccountKeyOf(sub) === payloadKey;
      };
      const dateKeys = Object.keys(this.dataList || {});
      for (const dateKey of dateKeys) {
        const dayRows = this.dataList[dateKey] || [];
        for (const row of dayRows) {
          const details = row.showAlltype || [];
          for (const sub of details) {
            const subPhone = sameAccount(sub);
            if (textType === "article") {
              if (
                sub.textType === "article" &&
                sub.pt === pt &&
                this.isSameArticlePublishRecord(sub, donePayload)
              ) {
                return { date: dateKey, row: sub };
              }
              continue;
            }
            if (
              sub.textType === textType &&
              sub.pt === pt &&
              sub.textOtherName === textOtherName &&
              sub.selectedFile === selectedFile &&
              subPhone
            ) {
              return { date: dateKey, row: sub };
            }
          }
        }
      }
      return null;
    },
    async syncPublishProgress(donePayload) {
      if (!donePayload || !["local", "article"].includes(donePayload.textType))
        return;
      if (donePayload.recordId != null) {
        let result;
        try {
          result = await ipcRenderer.invoke("publish:record-completion", donePayload);
        } catch (error) {
          console.warn("[videoManager] 发布回执写入失败，请核对历史后重试:", error?.message || error);
        }
        if (result?.success || result?.conflict) {
          this.loadRecords();
          return;
        }
        // 新任务都带有 recordId。身份或任务状态不匹配时不能退回旧式无条件写入。
        console.warn("[videoManager] 发布回执未应用，请刷新历史并核对任务:", result?.message || "记录身份不匹配");
        this.loadRecords();
        return;
      }
      if (donePayload.interrupted && !donePayload.nativeSubmitAttempted) return;
      if (
        !donePayload.pt ||
        String(donePayload.pt).includes("状态") ||
        String(donePayload.pt).includes("登录")
      )
        return;
      let target = this.findLocalPublishRecord(donePayload);
      // 防重回执可以先于列表刷新返回：从已持久化历史补读，不能丢掉终态。
      if (!target && donePayload.nativeScheduleAt) {
        const result = await dataRequest({ type: "get", fileName: "pushData" });
        this.initDataFiltered(result.data || {});
        target = this.findLocalPublishRecord(donePayload);
      }
      if (!target || !target.row || !target.row.id) {
        // 静默丢弃会导致记录永久停在「发布中」且无法排查（#71），打日志留痕
        console.warn(
          "[videoManager] 发布回执未匹配到本地记录，请核对标题/文件名/账号是否被改动:",
          JSON.stringify({
            pt: donePayload.pt,
            textType: donePayload.textType,
            textOtherName: donePayload.textOtherName,
            selectedFile:
              donePayload.selectedFile || this.getFileName(donePayload.filePath),
            partition: donePayload.partition,
            accountKey: recordAccountKeyOf(donePayload),
          })
        );
        return;
      }
      const row = this.fillPublishStats(target.row);
      if (donePayload.skipped && !donePayload.nativeSubmitAttempted) {
        await dataRequest({
          type: "update",
          fileName: "pushData",
          item: {
            id: row.id,
            date: target.date,
            publishStatus: "skipped",
            lastPublishMessage:
              donePayload.message || "用户关闭窗口，已跳过发布",
            lastPublishAt: Date.now(),
          },
        });
        this.loadRecords();
        return;
      }
      const success = !!donePayload.status;
      const isDraftMode =
        donePayload.publishMode === "draft" ||
        donePayload.publishToDraft === true;
      // 发布成功后平台会自动跳成功页；5 秒后地址没变说明疑似没发出去，
      // 主进程用 publishAbnormal 标记，这里单独记为「发布异常」而不是成功。
      const abnormal = success && donePayload.publishAbnormal === true;
      // 主进程在失败/异常瞬间截了发布页的图，这里存进记录，之后可以直接回看
      const failScreenshot = this.pickFailScreenshot(donePayload, row);
      const nativeScheduleAt = donePayload.nativeScheduleAt ||
        (row.scheduleMode === "native" && row.nativeScheduleAt);
      if (nativeScheduleAt) {
        const completion = resolvePublishCompletion({ ...donePayload, nativeScheduleAt });
        const verified = completion.nativeScheduled === true;
        await dataRequest({
          type: "update", fileName: "pushData",
          item: {
            id: row.id, date: target.date,
            scheduledTask: false,
            scheduleMode: "native",
            nativeScheduleAt,
            nativeScheduleVerified: verified,
            publishStatus: completion.recordStatus,
            publishFailCount: row.publishFailCount +
              (["failed", "login_required"].includes(completion.recordStatus) ? 1 : 0),
            publishAbnormalCount: this.normalizeCount(row.publishAbnormalCount) +
              (completion.recordStatus === "abnormal" ? 1 : 0),
            outcome: donePayload.outcome,
            lastPublishMessage: donePayload.message || "请到平台核对排期结果",
            lastPublishAt: Date.now(),
            failScreenshot: verified ? "" : failScreenshot,
          },
        });
        if (!verified) this.$notify({ title: "排期需确认", message: completion.message, type: "warning", duration: 0 });
        this.loadRecords();
        return;
      }
      if (abnormal) {
        await dataRequest({
          type: "update",
          fileName: "pushData",
          item: {
            id: row.id,
            date: target.date,
            publishAbnormalCount:
              this.normalizeCount(row.publishAbnormalCount) + 1,
            publishStatus: "abnormal",
            ...(failScreenshot ? { failScreenshot } : {}),
            lastPublishMessage:
              donePayload.message ||
              "发布异常：点击发布后 5 秒页面地址未变化，请到平台确认",
            lastPublishAt: Date.now(),
          },
        });
        this.$notify({
          title: "发布异常",
          message:
            donePayload.message ||
            `${donePayload.pt || ""} 发布后页面未跳转，请到平台确认是否已发布`,
          type: "error",
          duration: 0,
        });
        this.loadRecords();
        return;
      }
      await dataRequest({
        type: "update",
        fileName: "pushData",
        item: {
          id: row.id,
          date: target.date,
          publishSuccessCount: success
            ? row.publishSuccessCount + 1
            : row.publishSuccessCount,
          publishFailCount: success
            ? row.publishFailCount
            : row.publishFailCount + 1,
          publishMode: isDraftMode ? "draft" : row.publishMode || "publish",
          publishStatus: success
            ? isDraftMode
              ? "draft"
              : "success"
            : "failed",
          // 成功/存草稿时清掉旧截图，避免把上一次失败的画面留在成功记录上
          failScreenshot: success ? "" : failScreenshot,
          ...(donePayload.textType === 'article' && donePayload.pt === '头条'
            ? { reviewStatus: success ? donePayload.reviewStatus || null : null } : {}),
          ...(success && donePayload.publishVerified && donePayload.publishWorkUrl
            ? { publishVerified:true, publishWorkUrl:donePayload.publishWorkUrl } : {}),
          ...(donePayload.textType === "article" && donePayload.pt === "头条" && donePayload.title
            ? { bt: donePayload.title, bookName: donePayload.title, textOtherName: donePayload.title }
            : {}),
          lastPublishMessage:
            donePayload.message ||
            (success
              ? isDraftMode
                ? "保存草稿成功"
                : "发布成功"
              : "发布失败"),
          lastPublishAt: Date.now(),
        },
      });
      if (!success && donePayload.pt === "头条" && donePayload.textType === "article") {
        this.$notify({
          title: /超过 30 字/.test(donePayload.message || "") ? "头条文章标题过长" : "头条文章未发布",
          message: donePayload.message,
          type: "warning",
          duration: 0,
        });
      }
      if (donePayload.needsAttention) {
        this.$notify({
          title: "发布任务需要处理",
          message: donePayload.message || "任务已转为草稿，请前往平台检查",
          type: "warning",
          duration: 0,
        });
      }
      this.loadRecords();
    },
    openFeatureWall() {
      window.open(
        "https://hanliang97.github.io/MatrixMedia/feature-wall",
        "_blank"
      );
    },
    openQQGroup() {
      window.open(
        "https://qm.qq.com/cgi-bin/qm/qr?k=NLsaKNd7gqbOeW_JXNg7bRreFtcLKXmp&jump_from=webapi&authKey=Nd/DrSrJWaH+Nip9gEIGse4LdHWpLkp8bVfcKwinOk4hI8XfNTDvGf/smQgZvWHT",
        "_blank"
      );
    },
    openGitHubStar() {
      window.open("https://github.com/hanliang97/MatrixMedia", "_blank");
    },
    handleCreateCommand(command) {
      if (command === "video") {
        this.managementKind = "local";
        this.selectVideoFile();
      } else if (command === "directory") {
        this.managementKind = "local";
        this.openDirectoryPublish();
      } else if (command === "article") {
        this.managementKind = "article";
        this.openArticlePublish();
      }
    },
    handleMoreCommand(command) {
      if (command === "feature") this.openFeatureWall();
      else if (command === "qq") this.openQQGroup();
      else if (command === "github") this.openGitHubStar();
    },
    handleCanvasImport() {
      if (
        this.taskFilters.contentType === "local" ||
        this.taskFilters.contentType === "article"
      ) {
        this.managementKind = this.taskFilters.contentType;
      }
      this.openCanvasPicker();
    },
    handleFilterChange(patch) {
      const contentTypeChanged =
        patch.contentType &&
        patch.contentType !== this.taskFilters.contentType;
      Object.assign(this.taskFilters, patch);
      if (contentTypeChanged) {
        if (
          this.taskFilters.contentType === "local" ||
          this.taskFilters.contentType === "article"
        ) {
          this.managementKind = this.taskFilters.contentType;
        }
        if (
          this.taskFilters.platform &&
          !this.platformOptions.includes(this.taskFilters.platform)
        ) {
          this.taskFilters.platform = "";
        }
        if (
          this.taskFilters.group &&
          !this.groupOptions.includes(this.taskFilters.group)
        ) {
          this.taskFilters.group = "";
        }
      }
      this.taskPage = 1;
    },
    handlePageChange(page) {
      const next = Number(page);
      if (!Number.isFinite(next)) return;
      this.taskPage = Math.min(this.taskTotalPages, Math.max(1, Math.floor(next)));
    },
    resetTaskFilters() {
      this.taskFilters = { ...DEFAULT_TASK_FILTERS };
      this.taskPage = 1;
    },
    openTaskDrawer(task) {
      if (!task) return;
      this.selectedTaskKey = task.key;
      this.focusRecordId = "";
      this.skipDrawerFocusRestore = false;
      this.taskDrawerVisible = true;
    },
    handleTaskDrawerClosed() {
      const key = this.selectedTaskKey;
      const shouldRestoreFocus = !this.skipDrawerFocusRestore;
      this.skipDrawerFocusRestore = false;
      this.selectedTaskKey = "";
      this.focusRecordId = "";
      this.$nextTick(() => {
        if (shouldRestoreFocus && this.$refs.taskList) {
          this.$refs.taskList.focusTask(key);
        }
      });
    },
    getSelectedTaskStatus() {
      const task = this.selectedTask;
      if (task) return this.handleGetStatus(task.row);
    },
    async republishSelectedTask(returnFocus, detailView = null) {
      const task = this.selectedTask;
      if (!task) return false;
      const editorReturnFocus =
        (this.$refs.taskList &&
          this.$refs.taskList.taskButton(task.key)) ||
        returnFocus;
      const opened = await this.handleRepublish(task.row, returnFocus, {
        editorReturnFocus,
        platform: detailView && detailView.pt,
      });
      if (!opened) return false;
      this.skipDrawerFocusRestore = true;
      if (this.$refs.taskDrawer) {
        this.$refs.taskDrawer.closeWithoutFocusRestore();
      } else {
        this.taskDrawerVisible = false;
      }
      return true;
    },
    republishSelectedTaskFromDetail(payload = {}) {
      return this.republishSelectedTask(
        payload.returnFocus,
        payload.detail || null
      );
    },
    openSelectedTaskScreenshot(detailView) {
      const task = this.selectedTask;
      if (task && detailView && detailView.original) {
        return this.openFailScreenshot(task.row, detailView.original);
      }
    },
    showSelectedTaskWindow(detailView) {
      const task = this.selectedTask;
      if (task && detailView && detailView.original) {
        return this.handleShowPublishWindow(task.row, detailView.original);
      }
    },
    async deleteSelectedTask() {
      const task = this.selectedTask;
      if (!task || this.deletingTask) return;
      this.deletingTask = true;
      try {
        const items = collectPublishTaskDeleteItems(task);
        if (!items.length) return;
        const results = await Promise.all(
          items.map((item) =>
            dataRequest({
              type: "delete",
              fileName: "pushData",
              item,
            }).catch((error) => ({
              success: false,
              message: (error && error.message) || String(error),
            }))
          )
        );
        await this.loadRecords().catch(() => {});
        const outcome = summarizePublishDeleteResults(results);
        if (outcome.failed) {
          if (!this.selectedTask) {
            this.taskDrawerVisible = false;
            this.focusRecordId = "";
          }
          this.$message.error(
            outcome.deleted > 0
              ? `已删除 ${outcome.deleted} 条，另有 ${outcome.failed} 条删除失败，请刷新后重试`
              : `删除任务失败：${
                  outcome.message || "本地数据服务未确认删除"
                }`
          );
          return;
        }
        this.taskDrawerVisible = false;
        this.focusRecordId = "";
        this.$message.success(
          `已删除 ${outcome.deleted} 条平台发布记录`
        );
      } catch (error) {
        await this.loadRecords().catch(() => {});
        this.$message.error(
          "删除任务失败：" + ((error && error.message) || error)
        );
      } finally {
        this.deletingTask = false;
      }
    },
    openCanvasPicker(target) {
      if (!this._openingRepublish) this.$refs.canvasPicker.open(this.managementKind, target);
    },
    applyCanvasAsset(payload) {
      const { kind, imageTarget, fromEditor, filePath, returnFocus } = payload;
      const video = kind === "video" || (kind === "image" && imageTarget === "video-cover");
      const editor = video ? this.$refs.localPublishRef : this.$refs.articlePublishRef;
      if (fromEditor && !editor.metaVisible) return false;
      let accepted;
      if (kind === "image") accepted = editor.applyCanvasImage(imageTarget, filePath, returnFocus);
      else if (kind === "video") accepted = editor.openCanvasAsset(payload);
      else if (kind === "text") accepted = editor.openCanvasArticle(payload);
      if (accepted) this.managementKind = video ? "local" : "article";
      return accepted;
    },
    selectVideoFile() {
      // 直接弹发布弹窗，弹窗内拖入区/点击选择视频；不再先弹系统文件框
      this.$refs.localPublishRef.open();
    },
    onDropVideoFile(e) {
      if (this._openingRepublish || this.$refs.canvasPicker.visible) return;
      const editor = this.$refs.localPublishRef;
      if (editor.metaVisible || editor.platformVisible || editor.dirPublishVisible || editor.attrsVisible) return;
      // 拖拽视频文件到页面即可进入发布流程（#72），与「选择视频发布」同入口
      const file =
        (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) ||
        null;
      if (!file) return;
      const path = file.path || "";
      const ext = path.split(".").pop().toLowerCase();
      if (!["mp4", "mov", "mkv", "avi", "webm", "m4v"].includes(ext)) {
        this.$message.warning("请拖入视频文件（支持 mp4/mov/mkv/avi/webm/m4v）");
        return;
      }
      this.managementKind = "local";
      this.$refs.localPublishRef.open(path);
    },
    async openDirectoryPublish() {
      this.$refs.localPublishRef.openDirectory();
    },
    openArticlePublish() {
      this.$refs.articlePublishRef.open();
    },

    loadRecords() {
      return dataRequest({
        type: "get",
        fileName: "pushData",
      }).then((r) => {
        if (r && r.success !== false) this.initDataFiltered(r.data || {});
        this.$nextTick(() => this.focusActivityRecord());
      });
    },

    focusActivityRecord() {
      const recordId = String(this.$route.query.recordId || "");
      const recordDate = String(this.$route.query.recordDate || "");
      if (!recordId) return;
      const task = findPublishTaskByRecord(
        this.allTasks,
        recordId,
        recordDate
      );
      if (!task) return;
      const filters = {
        ...DEFAULT_TASK_FILTERS,
        contentType: task.textType,
      };
      const visibleTasks = sortPublishTasks(
        filterPublishTasks(this.allTasks, {
          contentType: task.textType,
          statusGroup: "all",
        }),
        "all"
      );
      const index = visibleTasks.findIndex((item) => item.key === task.key);
      this.managementKind = task.textType;
      this.taskFilters = filters;
      this.taskPage = Math.floor(Math.max(0, index) / this.taskPageSize) + 1;
      this.selectedTaskKey = task.key;
      this.focusRecordId = recordId;
      this.taskDrawerVisible = true;
      this.$nextTick(() => {
        if (this.$refs.taskList) this.$refs.taskList.scrollToTask(task.key);
        if (this.$refs.taskDrawer) this.$refs.taskDrawer.focusTargetRecord();
        this.$router.replace({ path: "/video-manager", query: {} }).catch(() => {});
      });
    },

    initDataFiltered(data) {
      const tempObj = {};
      this.dataList = {};
      for (const key in data) {
        const tempData = {};
        const list = data[key] || [];
        list.forEach((row) => {
          if (!["local", "article"].includes(row.textType)) return;
          const mergeKey =
            row.textType === "article"
              ? this.buildArticleMergeKey(row)
              : row.textOtherName +
                "-" +
                row.textType +
                this.getRecordPhone(row) +
                row.selectedFile;
          if (!tempData[mergeKey]) {
            const copyRow = this.fillPublishStats(
              JSON.parse(JSON.stringify(row))
            );
            copyRow.showAlltype = [
              this.fillPublishStats(JSON.parse(JSON.stringify(row))),
            ];
            tempData[mergeKey] = copyRow;
          } else {
            tempData[mergeKey].showAlltype.push(
              this.fillPublishStats(JSON.parse(JSON.stringify(row)))
            );
          }
        });
        if (Object.keys(tempData).length) {
          tempObj[key] = tempData;
        }
      }
      for (const key in tempObj) {
        const v = Object.values(tempObj[key]).reverse();
        this.$set(this.dataList, key, v);
      }
    },

  },
};
</script>

<style lang="scss" scoped>
.video-manager-page {
  min-height: 100%;
  background: var(--bg);
  color: var(--text);
}

.publish-page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.publish-page-title {
  min-width: 0;

  h1 {
    margin: 0;
    color: var(--text);
    font-size: 22px;
    font-weight: 650;
    line-height: 1.3;
  }

  p {
    margin: 6px 0 0;
    color: var(--text-2);
    font-size: 13px;
    line-height: 1.55;
  }
}

.head-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  flex-shrink: 0;
  gap: 8px;
}

.publish-content-logo {
  display: inline-block;
  width: 30px;
  height: 20px;
  margin-right: 6px;
  object-fit: contain;
  vertical-align: -5px;
}

.shot-body {
  min-height: 200px;
  max-height: 68vh;
  overflow: auto;
  text-align: center;
}

.shot-path {
  margin-bottom: 8px;
  font-size: 12px;
  color: #909399;
  word-break: break-all;
}

.shot-img {
  max-width: 100%;
  border: 1px solid var(--line);
  border-radius: 4px;
}

.shot-empty {
  padding: 40px 0;
  color: #909399;
  font-size: 13px;
}

@media (max-width: 820px) {
  .video-manager-page {
    padding: 14px 14px 22px;
  }

  .publish-page-head {
    flex-wrap: wrap;
    gap: 10px;
  }

  .head-actions {
    justify-content: flex-start;
  }
}
</style>
