/**
 * 数据统计页的纯函数工具：daily 对象 → 视图行（日/周/月聚合）。
 */

const DAY_MS = 86400000;

/** daily 对象 { "YYYY-MM-DD": {...} } → 按日期升序数组 [{ date, label, ... }] */
export function dailyToRows(daily) {
  return Object.keys(daily || {})
    .sort()
    .map((date) => ({ ...daily[date], date, label: date.slice(5) }));
}

/**
 * 该日是否真的采集过。
 * fans 历史回填只写 fans；完整快照至少会带一项互动或播放数据（允许为 0）。
 * 因此按字段是否存在判断，而不是按数值是否大于 0，避免真实全 0 快照被误判。
 */
export function isCollected(row) {
  if (!row) return false;
  return ["plays", "likes", "comments", "favorites", "shares"].some(
    (key) =>
      row[key] != null &&
      row[key] !== "" &&
      Number.isFinite(Number(row[key]))
  );
}

/**
 * 日视图：以最后一条数据为终点，铺满 count 个自然日。
 * 未采集的那天用**前一个已采集日的数值补齐**（打 __filled 标记，图上画空心点 + tooltip 前缀 ≈），
 * 保证折线连续、趋势可读；daily.json 本身不动，补值只存在于视图层。
 * 窗口起点之前没有任何采集数据时仍留 __missing（不给值，不画 0）。
 */
export function pickDaily(rows, count = 30) {
  const list = rows || [];
  if (!list.length) return [];
  const byDate = new Map(list.map((r) => [r.date, r]));
  const end = new Date(list[list.length - 1].date + "T00:00:00");
  const start = new Date(end.getTime() - (count - 1) * DAY_MS);
  const startKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(
    start.getDate()
  ).padStart(2, "0")}`;
  let carry = null;
  list.forEach((r) => {
    if (r.date < startKey && isCollected(r)) carry = r;
  });
  const out = [];
  for (let k = count - 1; k >= 0; k--) {
    const d = new Date(end.getTime() - k * DAY_MS);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
    const row = byDate.get(key);
    if (isCollected(row)) {
      carry = row;
      out.push(row);
    } else if (carry) {
      out.push({ ...carry, date: key, label: key.slice(5), __filled: true });
    } else {
      out.push({ date: key, label: key.slice(5), __missing: true });
    }
  }
  return out;
}

/** 周视图：按周（周一起）聚合取周末值，最近 weeks 周（约一个季度） */
export function pickWeekly(rows, weeks = 13) {
  const byWeek = new Map();
  rows.forEach((r) => {
    const d = new Date(r.date + "T00:00:00");
    const offset = (d.getDay() + 6) % 7; // 周一=0
    const monday = new Date(d.getTime() - offset * DAY_MS);
    const y = monday.getFullYear();
    const m = String(monday.getMonth() + 1).padStart(2, "0");
    const day = String(monday.getDate()).padStart(2, "0");
    // 周期取值优先真实采集日：缺日/残缺日只在整周都没有采集时兜底
    const wk = `${y}-${m}-${day}`;
    const cur = byWeek.get(wk);
    if (!cur || isCollected(r) || !isCollected(cur)) byWeek.set(wk, r);
  });
  return [...byWeek.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(-weeks)
    .map(([monday, r]) => ({ ...r, label: monday.slice(5) + " 周" }));
}

/** 月视图：按月聚合取月末值，最近 months 个月 */
export function pickMonthly(rows, months = 12) {
  const byMonth = new Map();
  rows.forEach((r) => {
    const mo = r.date.slice(0, 7);
    const cur = byMonth.get(mo);
    if (!cur || isCollected(r) || !isCollected(cur)) byMonth.set(mo, r);
  });
  return [...byMonth.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(-months)
    .map(([month, r]) => ({ ...r, label: month }));
}

/** 统计指标定义（卡片、折线图、柱状图共用） */
export const STATS_METRICS = [
  { key: "fans", label: "粉丝总数", shortLabel: "粉丝", color: "var(--acc)" },
  { key: "plays", label: "播放总数", shortLabel: "播放", color: "var(--info)" },
  { key: "likes", label: "点赞总数", shortLabel: "点赞", color: "var(--err)" },
  { key: "comments", label: "评论总数", shortLabel: "评论", color: "var(--warn)" },
  { key: "favorites", label: "收藏总数", shortLabel: "收藏", color: "var(--ok)" },
  { key: "shares", label: "分享总数", shortLabel: "分享", color: "#8b5cf6" },
];

/** 时间范围选项（总览与账号详情共用） */
export const STATS_RANGES = [
  { label: "近 7 天", value: 7 },
  { label: "近 30 天", value: 30 },
  { label: "近 90 天", value: 90 },
  { label: "近 180 天", value: 180 },
];

/** 空值不伪装成 0，列表和图表共用。 */
export function formatNumber(value) {
  if (value == null || value === "") return "—";
  return Number(value || 0).toLocaleString("zh-CN");
}

export function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}
