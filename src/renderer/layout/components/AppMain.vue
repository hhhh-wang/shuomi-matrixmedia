<template>
  <section class="app-main">
    <div class="app-main-viewport">
      <transition name="fade" mode="out-in">
        <keep-alive>
          <router-view :key="viewKey($route)" />
        </keep-alive>
      </transition>
    </div>
  </section>
</template>

<script setup>
// 删除同平台首个账号后，下一条会复用原路径。缓存必须同时区分记录。
function viewKey({ path, meta }) {
  return meta.id == null ? path : JSON.stringify([path, meta.date, meta.id]);
}
</script>

<style rel="stylesheet/scss" lang="scss" scoped>
.app-main {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.app-main-viewport {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: scroll;
}
</style>
