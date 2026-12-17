<template>
  <div class="publish-wizard-header">
    <ol
      class="publish-wizard-steps"
      :aria-label="`发布步骤，当前第 ${step} 步，共 3 步`"
    >
      <li
        v-for="item in steps"
        :key="item.index"
        :class="{
          'is-active': item.index === step,
          'is-done': item.index < step,
        }"
        :aria-current="item.index === step ? 'step' : null"
      >
        <span class="publish-wizard-step-mark" aria-hidden="true">
          {{ item.index < step ? "✓" : item.index }}
        </span>
        <span class="publish-wizard-step-label">{{ item.label }}</span>
      </li>
    </ol>

    <div class="publish-wizard-context">
      <strong class="publish-wizard-material" :title="materialLabel">
        {{ materialLabel }}
      </strong>
      <span v-if="contextMeta" class="publish-wizard-meta" :title="contextMeta">
        {{ contextMeta }}
      </span>
    </div>
  </div>
</template>

<script>
export default {
  name: "PublishWizardHeader",
  props: {
    step: {
      type: Number,
      default: 1,
    },
    stepOneLabel: {
      type: String,
      default: "内容",
    },
    materialLabel: {
      type: String,
      default: "尚未填写发布内容",
    },
    contextMeta: {
      type: String,
      default: "",
    },
  },
  computed: {
    steps() {
      return [
        { index: 1, label: this.stepOneLabel },
        { index: 2, label: "账号与方式" },
        { index: 3, label: "属性与确认" },
      ];
    },
  },
};
</script>

<style scoped>
.publish-wizard-header {
  min-width: 0;
  padding-right: 28px;
}

.publish-wizard-steps {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.publish-wizard-steps li {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text-2);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}

.publish-wizard-steps li + li::before {
  width: 24px;
  height: 1px;
  margin-right: 2px;
  background: var(--line);
  content: "";
}

.publish-wizard-step-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 1px solid var(--line);
  border-radius: 50%;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1;
}

.publish-wizard-steps li.is-active {
  color: var(--text);
}

.publish-wizard-steps li.is-active .publish-wizard-step-mark {
  border-color: var(--acc);
  background: var(--acc-soft);
  color: var(--acc);
}

.publish-wizard-steps li.is-done {
  color: var(--text);
}

.publish-wizard-steps li.is-done .publish-wizard-step-mark {
  border-color: var(--ok);
  background: transparent;
  color: var(--ok);
}

.publish-wizard-context {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin-top: 8px;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.45;
}

.publish-wizard-material {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.publish-wizard-meta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 720px) {
  .publish-wizard-steps {
    flex-wrap: wrap;
  }

  .publish-wizard-context {
    align-items: flex-start;
    flex-direction: column;
    gap: 2px;
  }
}
</style>
