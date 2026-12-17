import {
  ATTENTION_STATUSES,
  RUNNING_STATUSES,
} from "../../utils/activityCenter.js";
import {
  accountDisplayLabel,
  recordAccountKeyOf,
  recordGroupOf,
} from "../../../shared/accountIdentity.js";

const DAY_MS = 86400000;
const ATTENTION = new Set([...ATTENTION_STATUSES, "expired"]);
const RUNNING = new Set(RUNNING_STATUSES);
const SCHEDULED = new Set(["scheduled", "native_scheduled"]);
const COMPLETED = new Set(["success", "draft", "skipped"]);
const GROUP_ORDER = ["attention", "running", "scheduled", "completed"];
const GROUP_PRIORITY = Object.fromEntries(
  GROUP_ORDER.map((group, index) => [group, index])
);
const GROUP_LABEL = {
  attention: "待处理",
  running: "执行中",
  scheduled: "定时/排期",
  completed: "已完成",
};

export const TASK_STATUS_FILTERS = [
  { value: "all", label: "全部任务" },
  { value: "running", label: "执行中" },
  { value: "attention", label: "待处理" },
  { value: "scheduled", label: "定时/排期" },
  { value: "completed", label: "已完成" },
];

export const TASK_CONTENT_TYPES = [
  { value: "all", label: "全部内容" },
  { value: "local", label: "视频" },
  { value: "article", label: "文章" },
];

export const TASK_DATE_RANGES = [
  { value: "all", label: "全部已加载" },
  { value: "today", label: "今天" },
  { value: "7d", label: "近 7 天" },
];

function text(value) {
  return value == null ? "" : String(value).trim();
}

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function uniqueValues(values) {
  return [...new Set(values.map(text).filter(Boolean))];
}

function timestampOf(value) {
  if (value == null || value === "") return 0;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && String(value).trim() !== "") return numeric;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function hashParts(values) {
  let first = 2166136261;
  let second = 2246822519;
  const feed = (code) => {
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489917);
  };
  for (const value of values) {
    const textValue = text(value);
    for (let index = 0; index < textValue.length; index++) {
      feed(textValue.charCodeAt(index));
    }
    feed(30);
  }
  return `${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
}

function valueOf(row, key) {
  if (!row) return "";
  if (row[key] !== undefined && row[key] !== null) return text(row[key]);
  return text(row.data && row.data[key]);
}

function normalizedPath(value) {
  return text(value).replace(/\\/g, "/").replace(/\/+/g, "/");
}

function rowDetails(row) {
  const details = Array.isArray(row && row.showAlltype)
    ? row.showAlltype
    : [];
  return details.length ? details : row ? [row] : [];
}

function contentGroupKey(row, date, rowIndex) {
  const type = text(row && row.textType) || "local";
  const articleFilePath = normalizedPath(valueOf(row, "articleFilePath"));
  const articleContent = valueOf(row, "content");
  const values =
    type === "article"
      ? articleFilePath && !articleContent
        ? [valueOf(row, "selectedFile"), articleFilePath]
        : [
            valueOf(row, "textOtherName") ||
              valueOf(row, "bookName") ||
              valueOf(row, "bt"),
            valueOf(row, "selectedFile"),
            articleContent,
            articleFilePath,
            valueOf(row, "coverPath"),
            valueOf(row, "category"),
            valueOf(row, "summary"),
            valueOf(row, "bq") || valueOf(row, "tags"),
          ]
      : [
          valueOf(row, "textOtherName"),
          valueOf(row, "selectedFile"),
        ];
  if (!values.some(Boolean)) {
    const first = rowDetails(row)[0] || {};
    values.push(
      valueOf(row, "filePath") ||
        valueOf(row, "bt") ||
        valueOf(row, "title"),
      valueOf(first, "id")
    );
    if (!values.some(Boolean)) values.push(`row:${rowIndex}`);
  }
  return [date, type, hashParts(values)].join("\u001f");
}

export function publishStatusGroup(detail) {
  const status = text(detail && detail.publishStatus);
  if (ATTENTION.has(status)) return "attention";
  if (RUNNING.has(status)) return "running";
  if (SCHEDULED.has(status)) return "scheduled";
  if (COMPLETED.has(status)) return "completed";
  if (!status) {
    const failed = count(detail && detail.publishFailCount);
    const succeeded = count(detail && detail.publishSuccessCount);
    const message = text(detail && detail.lastPublishMessage);
    if (
      (failed > 0 && succeeded === 0) ||
      message.includes("失败") ||
      message.includes("过期")
    ) {
      return "attention";
    }
  }
  return "running";
}

export function publishStatusText(status, reviewStatus) {
  const value = text(status);
  if (value === "success" && reviewStatus === "pending") return "已发布";
  if (value === "success") return "成功";
  if (value === "fail" || value === "failed") return "失败";
  if (value === "abnormal" || value === "publish_abnormal") return "发布异常";
  if (value === "needs_attention") return "待人工确认";
  if (value === "scheduled") return "等待定时发布";
  if (value === "native_scheduled") return "平台已排期";
  if (value === "skipped") return "已跳过";
  if (value === "expired") return "任务过期";
  if (value === "draft") return "已保存草稿";
  if (value === "draft_unverified") return "草稿未核验";
  if (value === "drafting") return "保存草稿中";
  if (value === "login_required") return "需重新登录";
  if (value === "queued") return "排队中";
  if (value === "submitted") return "已提交";
  return "发布中";
}

export function formatTaskTime(value) {
  if (value == null || value === "") return "";
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?/.test(raw)) {
    return raw.slice(0, 16).replace("T", " ");
  }
  const numeric = Number(value);
  const date = new Date(
    Number.isFinite(numeric) && raw !== "" ? numeric : value
  );
  if (Number.isNaN(date.getTime())) return "";
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function scheduleOf(detail, statusGroup) {
  if (statusGroup !== "scheduled") return null;
  const native =
    detail.scheduleMode === "native" ||
    detail.publishStatus === "native_scheduled";
  const value = native
    ? detail.nativeScheduleAt || detail.scheduledPublishAt
    : detail.scheduledPublishAt;
  const time = formatTaskTime(value);
  const textValue =
    (native ? time : detail.scheduledPublishAtText || time) ||
    detail.scheduledPublishAtText ||
    time;
  if (!textValue) return null;
  return {
    mode: native ? "native" : "local",
    label: native ? "平台排期" : "计划发布",
    at: timestampOf(value),
    text: textValue,
  };
}

function buildDetailView(detail, dateKey, index) {
  const statusGroup = publishStatusGroup(detail);
  const statusText = publishStatusText(
    detail.publishStatus,
    detail.reviewStatus
  );
  const schedule = scheduleOf(detail, statusGroup);
  const accountKey = recordAccountKeyOf(detail) || `record-${index}`;
  const group = recordGroupOf(detail);
  const accountLabel = accountDisplayLabel(detail) || detail.pt || "未知账号";
  const updatedAt = timestampOf(detail.lastPublishAt);
  return {
    key: [
      text(detail.id),
      text(detail.date) || dateKey,
      text(detail.pt),
      accountKey,
    ].join("|"),
    original: detail,
    id: detail.id,
    date: text(detail.date) || dateKey,
    pt: text(detail.pt) || "未知平台",
    accountKey,
    accountLabel,
    group,
    statusGroup,
    statusText,
    message: text(detail.lastPublishMessage),
    schedule,
    updatedAt,
    attemptCount: count(detail.publishAttemptCount),
    republishCount: count(detail.republishCount),
    successCount: count(detail.publishSuccessCount),
    failCount: count(detail.publishFailCount),
    abnormalCount: count(detail.publishAbnormalCount),
    hasFailScreenshot: Boolean(detail.failScreenshot),
  };
}

function compareDetailViews(left, right) {
  const groupDiff =
    (GROUP_PRIORITY[left.statusGroup] ?? 9) -
    (GROUP_PRIORITY[right.statusGroup] ?? 9);
  if (groupDiff) return groupDiff;
  return (right.updatedAt || 0) - (left.updatedAt || 0);
}

function buildTask(groupKey, bucket) {
  const details = [...bucket.details];
  const detailViews = details
    .map((detail, index) =>
      buildDetailView(detail, bucket.dateKey, index)
    )
    .sort(compareDetailViews);
  const statusCounts = {
    attention: 0,
    running: 0,
    scheduled: 0,
    completed: 0,
  };
  detailViews.forEach((detail) => {
    statusCounts[detail.statusGroup] += 1;
  });
  const statusGroup =
    GROUP_ORDER.find((group) => statusCounts[group] > 0) || "completed";
  const sameStatus =
    detailViews.length > 0 &&
    detailViews.every(
      (detail) =>
        detail.statusGroup === detailViews[0].statusGroup &&
        detail.statusText === detailViews[0].statusText
    );
  const statusLabel = sameStatus
    ? detailViews[0].statusText
    : GROUP_LABEL[statusGroup];
  const primaryDetail = detailViews[0];
  const first = details[0] || {};
  const title =
    [
      primaryDetail && primaryDetail.original.bt,
      primaryDetail && primaryDetail.original.title,
      primaryDetail && primaryDetail.original.bookName,
      primaryDetail && primaryDetail.original.textOtherName,
      primaryDetail && primaryDetail.original.selectedFile,
    ].map(text).find(Boolean) || "未命名内容";
  const groups = uniqueValues(detailViews.map((detail) => detail.group));
  const platforms = uniqueValues(detailViews.map((detail) => detail.pt));
  const accountLabels = uniqueValues(
    detailViews.map((detail) => detail.accountLabel)
  );
  const schedules = detailViews
    .map((detail) => detail.schedule)
    .filter(Boolean)
    .sort(
      (left, right) =>
        (left.at || Number.MAX_SAFE_INTEGER) -
        (right.at || Number.MAX_SAFE_INTEGER)
    );
  const schedule = schedules[0] || null;
  const updatedAt = detailViews.reduce(
    (latest, detail) => Math.max(latest, detail.updatedAt || 0),
    0
  );
  const dateFallback = timestampOf(`${bucket.dateKey}T00:00:00`);
  const hasScheduleTime = statusGroup === "scheduled" && schedule;
  const timeCaption = hasScheduleTime ? schedule.label : "更新";
  const timeLabel = hasScheduleTime
    ? schedule.text
    : formatTaskTime(updatedAt) || bucket.dateKey;
  const row = {
    ...first,
    textType: bucket.type,
    date: bucket.dateKey,
    bt: title,
    showAlltype: details,
  };
  const typeLabel = bucket.type === "article" ? "文章" : "视频";
  const searchText = [
    title,
    typeLabel,
    ...groups,
    ...platforms,
    ...accountLabels,
    ...detailViews.map((detail) => detail.message),
  ]
    .join(" ")
    .toLowerCase();
  return {
    key: groupKey,
    date: bucket.dateKey,
    textType: bucket.type,
    typeLabel,
    title,
    row,
    details,
    detailViews,
    previewDetails: detailViews.slice(0, 3),
    moreDetails: Math.max(0, detailViews.length - 3),
    recordCount: details.length,
    accountCount: new Set(
      detailViews.map((detail) => `${detail.pt}|${detail.accountKey}`)
    ).size,
    groups,
    platforms,
    accountLabels,
    groupSummary: groups.length ? groups.join("、") : "未分组",
    platformSummary: platforms.length
      ? platforms.join("、")
      : "未指定平台",
    statusGroup,
    statusLabel,
    statusCounts,
    primaryMessage: primaryDetail ? primaryDetail.message : "",
    schedule,
    scheduleAt: schedule && schedule.at ? schedule.at : 0,
    updatedAt: updatedAt || dateFallback,
    timeCaption,
    timeLabel,
    searchText,
  };
}

export function buildPublishTasks(recordGroups = {}) {
  const buckets = new Map();
  Object.keys(recordGroups || {})
    .sort()
    .reverse()
    .forEach((dateKey) => {
      (recordGroups[dateKey] || []).forEach((row, rowIndex) => {
        if (!row || !["local", "article"].includes(row.textType)) return;
        const groupKey = contentGroupKey(row, dateKey, rowIndex);
        let bucket = buckets.get(groupKey);
        if (!bucket) {
          bucket = {
            dateKey,
            type: row.textType,
            groupKey,
            details: [],
            detailKeys: new Set(),
          };
          buckets.set(groupKey, bucket);
        }
        rowDetails(row).forEach((detail) => {
          if (!detail || typeof detail !== "object") return;
          const detailKey = [
            text(detail.id),
            text(detail.date) || dateKey,
            text(detail.pt),
            recordAccountKeyOf(detail),
          ].join("|");
          if (bucket.detailKeys.has(detailKey)) return;
          bucket.detailKeys.add(detailKey);
          bucket.details.push(detail);
        });
      });
    });
  return [...buckets.entries()]
    .map(([groupKey, bucket]) => buildTask(groupKey, bucket))
    .sort(compareTasks("all"));
}

export function summarizePublishTasks(tasks = []) {
  const counts = {
    total: 0,
    attention: 0,
    running: 0,
    scheduled: 0,
    completed: 0,
  };
  (tasks || []).forEach((task) => {
    if (!task) return;
    counts.total += 1;
    if (counts[task.statusGroup] != null) counts[task.statusGroup] += 1;
  });
  return counts;
}

export function collectPublishTaskOptions(tasks = []) {
  const platforms = new Set();
  const groups = new Set();
  (tasks || []).forEach((task) => {
    if (!task) return;
    (task.platforms || []).forEach((item) => platforms.add(item));
    (task.groups || []).forEach((item) => groups.add(item));
  });
  const sort = (left, right) => left.localeCompare(right, "zh-CN");
  return {
    platformOptions: [...platforms].sort(sort),
    groupOptions: [...groups].sort(sort),
  };
}

export function filterPublishTasks(tasks = [], filters = {}) {
  const contentType = text(filters.contentType) || "all";
  const statusGroup = text(filters.statusGroup) || "all";
  const platform = text(filters.platform);
  const group = text(filters.group);
  const dateFrom = text(filters.dateFrom);
  const keyword = text(filters.keyword).toLowerCase();
  return (tasks || []).filter((task) => {
    if (!task) return false;
    if (contentType !== "all" && task.textType !== contentType) return false;
    if (statusGroup !== "all" && task.statusGroup !== statusGroup) return false;
    if (platform && !task.platforms.includes(platform)) return false;
    if (group && !task.groups.includes(group)) return false;
    if (dateFrom && task.date < dateFrom) return false;
    if (keyword && !task.searchText.includes(keyword)) return false;
    return true;
  });
}

function compareTasks(statusFilter) {
  return (left, right) => {
    if (statusFilter === "all") {
      const priority =
        (GROUP_PRIORITY[left.statusGroup] ?? 9) -
        (GROUP_PRIORITY[right.statusGroup] ?? 9);
      if (priority) return priority;
    }
    if (
      (statusFilter === "all" || statusFilter === "scheduled") &&
      left.statusGroup === "scheduled" &&
      right.statusGroup === "scheduled"
    ) {
      const leftAt = left.scheduleAt || Number.MAX_SAFE_INTEGER;
      const rightAt = right.scheduleAt || Number.MAX_SAFE_INTEGER;
      if (leftAt !== rightAt) return leftAt - rightAt;
    }
    const updated = (right.updatedAt || 0) - (left.updatedAt || 0);
    if (updated) return updated;
    return right.date.localeCompare(left.date);
  };
}

export function sortPublishTasks(tasks = [], statusFilter = "all") {
  return (tasks || []).slice().sort(compareTasks(statusFilter));
}

function dateKeyOf(date) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}`;
}

export function dateRangeStart(range, now = new Date()) {
  if (range === "all" || !range) return "";
  const end = new Date(now.getTime());
  end.setHours(0, 0, 0, 0);
  if (range === "today") return dateKeyOf(end);
  return dateKeyOf(new Date(end.getTime() - 6 * DAY_MS));
}

export function findPublishTaskByRecord(tasks, recordId, recordDate = "") {
  const targetId = text(recordId);
  const targetDate = text(recordDate);
  if (!targetId) return null;
  for (const task of tasks || []) {
    for (const detail of task.detailViews || []) {
      if (
        text(detail.id) === targetId &&
        (!targetDate || text(detail.date || task.date) === targetDate)
      ) {
        return task;
      }
    }
  }
  return null;
}

export function collectPublishTaskDeleteItems(task) {
  const records = new Map();
  ((task && task.details) || []).forEach((detail) => {
    if (!detail) return;
    const date = detail.date || task.date;
    const key = `${date}|${detail.id}`;
    if (!records.has(key)) records.set(key, { id: detail.id, date });
  });
  return [...records.values()];
}

export function summarizePublishDeleteResults(results = []) {
  const list = Array.isArray(results) ? results : [];
  const failed = list.filter(
    (result) => !result || result.success !== true
  );
  const firstFailure = failed.find(
    (result) => result && result.message
  );
  return {
    total: list.length,
    deleted: list.length - failed.length,
    failed: failed.length,
    message: (firstFailure && firstFailure.message) || "",
  };
}

export function taskToExportGroups(tasks = []) {
  const groups = {};
  (tasks || []).forEach((task) => {
    if (!task || !task.row) return;
    if (!groups[task.date]) groups[task.date] = [];
    groups[task.date].push(task.row);
  });
  return groups;
}
