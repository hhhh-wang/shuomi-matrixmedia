<template>
  <div class="sidebar-panel">
    <div v-if="!isCollapse && showGroupHead" class="sidebar-head">
      <span class="sidebar-head-title">分组列表</span>
      <span class="sidebar-head-tip">
        拖动分组排序
        <el-button
          ref="renameButton"
          type="text"
          size="mini"
          class="sidebar-rename-btn"
          @click="openRenameDialog"
        >重命名</el-button>
      </span>
    </div>
    <el-dialog
      :visible.sync="renameVisible"
      title="重命名分组"
      width="420px"
      append-to-body
      :close-on-click-modal="false"
      :show-close="!renaming"
      :close-on-press-escape="!renaming"
      @opened="renameInput.focus()"
      @closed="renameButton && renameButton.$el.focus()"
    >
      <el-form label-width="88px">
        <el-form-item label="选择分组">
          <el-select v-model="renameOld" filterable style="width: 100%">
            <el-option
              v-for="name in groupOptions"
              :key="name"
              :label="name"
              :value="name"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="新名称">
          <el-input
            ref="renameInput"
            v-model="renameNew"
            maxlength="50"
            placeholder="输入新的分组名称"
            @keyup.enter.native="confirmRenameGroup"
          />
        </el-form-item>
      </el-form>
      <p class="rename-tip">
        改名只影响分组展示与账号归属，不影响各账号的登录态（登录态按平台账号保存）。
      </p>
      <template #footer>
        <el-button :disabled="renaming" @click="renameVisible = false">取消</el-button>
        <el-button type="primary" :loading="renaming" @click="confirmRenameGroup">
          保存
        </el-button>
      </template>
    </el-dialog>
    <div class="box-left">
      <draggable
        v-model="visibleRoutes"
        handle=".group-drag-handle"
        :animation="200"
        :disabled="isCollapse"
        class="sidebar-groups"
        ghost-class="sidebar-group-ghost"
        @start="onGroupSortStart"
        @end="onGroupSortEnd"
      >
        <div
          v-for="route in visibleRoutes"
          :key="route.name"
          class="sidebar-group-row"
        >
          <el-menu
            mode="vertical"
            :default-active="$route.path"
            :collapse="isCollapse"
            :router="false"
            class="group-menu"
          >
            <sidebar-item
              :item="route"
              :base-path="route.path"
              :collapse="isCollapse"
            />
          </el-menu>
        </div>
      </draggable>
    </div>
  </div>
</template>

<script setup>
import { computed, defineComponent, watch, ref } from "vue";
import draggable from "vuedraggable";
import { Message } from "element-ui";
import SidebarItem from "./SidebarItem";
import router from "@/router";
import { useAppStore } from "@/store/app";
import { usePermissionStore } from "@/store/permission";
import dataRequest from "@/utils/dataRequest";
import {
  buildGroupOrderUpdates,
  extractGroupKey,
  reorderAccountTreeStorage,
  reorderPermissionStoreRouters,
} from "../../../../shared/accountGroupOrder.js";
import {
  buildCompatPhone,
  recordAccountKeyOf,
  recordAccountNameOf,
  recordGroupOf,
} from "../../../../shared/accountIdentity.js";
import { resolveRouteModuleKey } from "../../../../shared/routeModuleKey.js";

defineComponent({
  name: "Sidebar",
});

const { sidebarStatus } = useAppStore();
const permissionStore = usePermissionStore();

const routes_list = ref([]);
const visibleRoutes = ref([]);
const sorting = ref(false);

// ── 分组重命名（新分组模型：分组只是容器，改名不动登录态） ──
const renameVisible = ref(false);
const renameButton = ref(null);
const renameInput = ref(null);
const renameOld = ref("");
const renameNew = ref("");
const renaming = ref(false);

// 分组下拉选项：只取媒体平台管理模块的分组路由并去重。
// permissionStore.routers 同时包含「媒体平台管理」(/accountManager/<组>)
// 与「账号数据」(/data-stats/group/<组>) 两套同键路由，直接 map 会导致
// 重命名下拉里同一分组出现两次。
const groupOptions = computed(() => {
  const seen = new Set();
  const options = [];
  routes_list.value.forEach((route) => {
    if (!route.path || !String(route.path).startsWith("/accountManager/")) {
      return;
    }
    const key = extractGroupKey(route);
    if (!key || seen.has(key)) return;
    seen.add(key);
    options.push(key);
  });
  return options;
});

function openRenameDialog() {
  const current = recordGroupOf(router.currentRoute.meta);
  renameOld.value = groupOptions.value.includes(current) ? current : groupOptions.value[0] || "";
  renameNew.value = "";
  renameVisible.value = true;
}

async function confirmRenameGroup() {
  if (renaming.value) return;
  const oldName = String(renameOld.value || "").trim();
  const newName = String(renameNew.value || "").trim();
  if (!oldName || !newName) {
    Message.warning("请选择分组并填写新名称");
    return;
  }
  if (oldName === newName) {
    renameVisible.value = false;
    return;
  }
  if (groupOptions.value.includes(newName)) {
    Message.warning(`分组「${newName}」已存在，请换一个名称`);
    return;
  }
  renaming.value = true;
  try {
    const res = await dataRequest({
      type: "get",
      fileName: "account",
      item: { page: 1, pageSize: 10000 },
    });
    if (!res || !res.data || res.success === false) {
      throw new Error((res && res.message) || "读取分组失败");
    }
    const raw = res.data;
    const updates = [];
    for (const dateKey of Object.keys(raw)) {
      for (const row of raw[dateKey] || []) {
        if (recordGroupOf(row) === newName) {
          throw new Error(`分组「${newName}」已存在`);
        }
        if (recordGroupOf(row) !== oldName) continue;
        if (row.id == null) throw new Error("该组有账号缺少记录 ID");
        // 只有 phone 的老记录必须先固化原身份，否则改名会改变登录分区。
        const accountKey = recordAccountKeyOf(row);
        const accountName = recordAccountNameOf(row);
        const original = {
          id: row.id,
          date: dateKey,
          phone: row.phone,
          group: oldName,
          accountKey,
          accountName,
        };
        const next = { ...original, group: newName };
        next.phone = buildCompatPhone(next);
        updates.push({ original, next });
      }
    }
    if (updates.length === 0) {
      Message.error(`未找到分组「${oldName}」下的账号记录`);
      return;
    }
    const changed = [];
    for (const { original, next } of updates) {
      const result = await dataRequest({ type: "update", fileName: "account", item: next });
      if (!result || !result.success) {
        // 按日期逐条写入，后续任一项失败时还原已写的分组和兼容字段。
        const restored = await Promise.all(changed.map((item) =>
          dataRequest({ type: "update", fileName: "account", item })
        ));
        if (restored.some((response) => !response || !response.success)) {
          await permissionStore.GenerateRoutes();
          throw new Error("部分账号未能恢复，请核对分组列表");
        }
        throw new Error((result && result.message) || "更新账号记录失败");
      }
      changed.push(original);
    }
    await permissionStore.GenerateRoutes();
    renameVisible.value = false;
    Message.success(`分组已重命名为「${newName}」`);
  } catch (e) {
    Message.error("重命名分组失败：" + (e && e.message ? e.message : e));
  } finally {
    renaming.value = false;
  }
}

const isCollapse = computed(() => !sidebarStatus.opened);

// 「分组列表 / 拖动排序」头部只在媒体平台管理模块显示，账号数据模块不显示
const showGroupHead = computed(
  () => useAppStore().isRoute === "accountManager"
);

// 拖拽排序后同步重排数据统计模块的分组路由，保持两个模块侧边栏顺序一致
function reorderStatsGroupRoutes(routers, orderedPhones) {
  const prefix = "/data-stats/group/";
  const statsMap = {};
  const rest = [];
  (routers || []).forEach((route) => {
    const p = route && route.path ? String(route.path) : "";
    if (p.startsWith(prefix)) {
      const key = (route.meta && route.meta.phone) || p.slice(prefix.length);
      statsMap[key] = route;
    } else {
      rest.push(route);
    }
  });
  const sorted = orderedPhones.map((key) => statsMap[key]).filter(Boolean);
  Object.keys(statsMap).forEach((key) => {
    if (!orderedPhones.includes(key)) sorted.push(statsMap[key]);
  });
  return [...rest, ...sorted];
}

const syncVisibleRoutes = () => {
  // affix 项（如「所有账号」）固定在列表最前，不参与拖拽排序
  visibleRoutes.value = routes_list.value
    .filter((item) => !item.hidden)
    .sort((a, b) => affixWeight(b) - affixWeight(a));
};

const affixWeight = (route) => (route.meta && route.meta.affix ? 1 : 0);

const updateRoutes = () => {
  routes_list.value = permissionStore.routers.map((item) => {
    if (resolveRouteModuleKey(item) != useAppStore().isRoute) {
      return { ...item, hidden: true };
    }
    return { ...item, hidden: false };
  });
  syncVisibleRoutes();
};

updateRoutes();

watch(
  [() => useAppStore().isRoute, () => permissionStore.routers],
  () => {
    if (sorting.value) return;
    updateRoutes();
  }
);

function onGroupSortStart() {
  sorting.value = true;
}

async function onGroupSortEnd() {
  const orderedPhones = visibleRoutes.value
    .filter((route) => !(route.meta && route.meta.affix))
    .map((route) => extractGroupKey(route))
    .filter(Boolean);
  if (orderedPhones.length === 0) {
    sorting.value = false;
    return;
  }

  permissionStore.routers = reorderPermissionStoreRouters(
    permissionStore.routers,
    orderedPhones
  );
  permissionStore.routers = reorderStatsGroupRoutes(
    permissionStore.routers,
    orderedPhones
  );
  reorderAccountTreeStorage(orderedPhones);
  updateRoutes();

  try {
    const res = await dataRequest({
      type: "get",
      fileName: "account",
      item: { page: 1, pageSize: 10000 },
    });
    const raw = (res && res.data) || {};
    const updates = buildGroupOrderUpdates(raw, orderedPhones);
    await Promise.all(
      updates.map((item) =>
        dataRequest({
          type: "update",
          fileName: "account",
          item,
        })
      )
    );
  } catch (e) {
    console.warn("保存分组排序失败:", e && e.message);
  } finally {
    sorting.value = false;
    updateRoutes();
  }
}
</script>

<style rel="stylesheet/scss" lang="scss" scoped>
@import "@/styles/variables.scss";

.sidebar-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  width: 100%;
}

.sidebar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px 8px;
  border-bottom: 1px solid $borderColor;
  background-color: $menuBg;
  flex-shrink: 0;
}

.sidebar-head-title {
  font-size: 13px;
  font-weight: 600;
  color: $menuText;
}

.sidebar-head-tip {
  font-size: 12px;
  color: $menuMuted;
}

.sidebar-rename-btn {
  padding: 0 0 0 6px;
  font-size: 12px;
}

.rename-tip {
  margin: 0;
  font-size: 12px;
  color: #909399;
  line-height: 1.6;
}

.box-left {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: scroll;
  background-color: $menuBg;
}

.sidebar-groups {
  min-height: 100%;
}

.sidebar-group-row {
  border-bottom: 1px solid $borderColor;
}

.sidebar-group-ghost {
  opacity: 0.6;
  background-color: $menuHover;
}

.group-menu {
  border-right: none;
}
</style>
