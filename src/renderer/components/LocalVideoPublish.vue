<template>
  <!-- 页面改造标签：三步发布弹窗 · 方案A+C · 2026-12-17 -->
  <div
    data-page-redesign="三步发布弹窗-方案A+C-20261217"
    @drop.stop.prevent
  >
    <el-dialog
      title="发布视频"
      class="publish-dialog video-editor publish-wizard-dialog"
      top="5vh"
      :close-on-click-modal="false"
      :visible.sync="metaVisible"
      :close-on-press-escape="false"
      width="min(1080px, 94vw)"
      @open="focusVideoEditor"
      @close="handleStepClose"
    >
      <template slot="title">
        <publish-wizard-header
          :step="1"
          :step-one-label="wizardStepOneLabel"
          :material-label="wizardMaterialLabel"
          :context-meta="wizardContextMeta"
        />
      </template>
      <div class="publish-step-body editor-step-layout">
        <aside class="publish-card publish-preview-panel">
          <div class="publish-panel-heading">
            <h3>视频与封面</h3>
            <p>确认本地素材及随任务提交的封面信息。</p>
          </div>
          <!-- 选视频行：小方块缩略图 + 文件名同行；方块/行内可直接拖入替换，
               点击方块预览播放，点「替换」弹系统文件框（#72） -->
          <div
            class="file-field-row"
            @dragover.prevent
            @drop.stop.prevent="onFileLineDrop"
          >
            <button
              ref="filePicker"
              type="button"
              class="file-thumb"
              :title="
                localFilePath ? '点击预览播放' : '点击选择或拖入视频文件'
              "
              :aria-label="localFilePath ? '预览播放' : '选择视频文件'"
              @click="localFilePath ? openVideoPreview() : reselectVideoFile()"
            >
              <img
                v-if="thumbnailUrl"
                :src="thumbnailUrl"
                class="file-thumb-image"
                alt="视频缩略图"
              />
              <i v-else-if="localFilePath" class="el-icon-video-play" />
              <i v-else class="el-icon-upload" />
            </button>
            <div class="file-meta">
              <div class="file-name" :title="localFilePath">
                <template v-if="localFilePath">
                  <strong>已选文件：</strong>{{ displayFileName }}
                </template>
                <template v-else>点击选择或拖入视频文件</template>
              </div>
              <div class="file-tip" v-if="!localFilePath">
                支持 mp4 / mov / mkv / avi / webm / m4v，选中后自动填入名称
              </div>
              <div class="file-actions" v-else>
                <el-button
                  type="text"
                  size="mini"
                  :disabled="choosingFile"
                  @click="reselectVideoFile"
                  >替换</el-button
                >
                <el-button type="text" size="mini" @click="openVideoPreview"
                  >预览播放</el-button
                >
              </div>
            </div>
          </div>
          <dl class="preview-status-list">
            <div>
              <dt>视频标题</dt>
              <dd :class="{ 'is-error': formTitleCharCount > 30 }">
                {{
                  formTitleCharCount ? formTitleCharCount + " 字" : "待填写"
                }}
              </dd>
            </div>
            <div>
              <dt>封面</dt>
              <dd :title="form.coverPath">
                {{ form.coverPath ? coverFileName : "平台自动截取" }}
              </dd>
            </div>
            <div>
              <dt>横版封面</dt>
              <dd :title="form.horizontalCoverPath">
                {{
                  form.horizontalCoverPath
                    ? horizontalCoverFileName
                    : "未设置"
                }}
              </dd>
            </div>
          </dl>
        </aside>
        <el-form
          v-if="metaVisible"
          :key="editorId"
          label-width="104px"
          class="meta-form publish-card"
        >
          <div class="publish-form-section-title">基础内容</div>
        <el-form-item label="素材名称">
          <el-input
            v-model="form.title"
            placeholder="默认与视频文件名一致，仅用于本地记录"
          />
          <p class="bt2-tip">只用于本地历史和素材识别，不会作为视频发布标题。</p>
        </el-form-item>
        <el-form-item label="视频标题">
          <div class="ai-field-row">
            <el-input ref="videoTitle" v-model="form.bt1" placeholder="发布时使用的标题" />
            <ai-generate-button
              :active="metaVisible"
              kind="title"
              :get-context="getAiContext"
              @generated="onAiTitle"
            />
          </div>
          <div class="field-hint" :class="{ 'is-error': formTitleCharCount > 30 }">
            当前 {{ formTitleCharCount }} 字（抖音硬限 30 字，超出将无法提交至抖音）
          </div>
        </el-form-item>
        <el-form-item label="视频简介">
          <div class="ai-field-row">
            <el-input
              v-model="form.description"
              type="textarea"
              :rows="4"
              maxlength="2000"
              show-word-limit
              placeholder="选填，将作为各平台正文或简介"
            />
            <ai-generate-button
              :active="metaVisible"
              kind="body"
              :get-context="getAiContext"
              @generated="onAiBody"
            />
          </div>
        </el-form-item>
        <el-form-item label="视频标签">
          <div class="ai-field-row">
            <el-select
              ref="bqSelect"
              v-model="bqTags"
              multiple
              filterable
              allow-create
              default-first-option
              no-data-text="请输入标签"
              placeholder="输入标签，回车/空格添加；支持批量粘贴 #标签1 #标签2"
              style="width: 100%"
              @paste.native.capture="onBqPaste"
              @compositionstart.native.capture="onBqCompositionStart"
              @compositionend.native.capture="onBqCompositionEnd"
              @keydown.native.capture="onBqKeydown"
              @change="onBqTagsChange"
            ></el-select>
            <ai-generate-button
              :active="metaVisible"
              kind="tags"
              :get-context="getAiContext"
              @generated="onAiTags"
            />
          </div>
        </el-form-item>
        <el-form-item label="封面图片">
          <div class="cover-field-row">
            <el-button size="small" :disabled="choosingFile" @click="chooseCoverImage('coverPath')">{{
              form.coverPath ? "重新选择封面" : "选择封面图片"
            }}</el-button>
            <el-button
              v-if="$listeners['select-canvas-image']"
              size="small"
              @click="$emit('select-canvas-image', 'cover')"
              >从硕米TV选择</el-button
            >
            <el-button
              v-if="form.coverPath"
              type="text"
              size="small"
              class="cover-clear"
              @click="form.coverPath = ''"
              >清除</el-button
            >
            <span v-if="form.coverPath" class="cover-name" :title="form.coverPath">{{
              coverFileName
            }}</span>
          </div>
          <p class="bt2-tip">
            不选则由平台自动截取；视频号仅支持 jpg/png，B站横版封面未设置时会复用此图。
          </p>
        </el-form-item>
        <div class="platform-extra-section">
          <button
            type="button"
            class="platform-extra-toggle"
            :aria-expanded="platformExtraVisible"
            aria-controls="video-platform-extra"
            @click="platformExtraVisible = !platformExtraVisible"
          >
            <span>
              <strong>平台补充</strong>
              <small>视频号短标题、横版封面（选填）</small>
            </span>
            <i
              :class="
                platformExtraVisible
                  ? 'el-icon-arrow-up'
                  : 'el-icon-arrow-down'
              "
            />
          </button>
          <div
            v-show="platformExtraVisible"
            id="video-platform-extra"
            class="platform-extra-body"
          >
            <el-form-item label="视频号短标题">
              <el-input
                ref="bt2Input"
                v-model="form.shortTitle"
                placeholder="仅视频号使用，选填，建议 6～16 字"
                @input="onBt2Input"
                @keydown.native.capture="onBt2Keydown"
              />
              <p class="bt2-tip">
                <strong>微信视频号</strong>概括短标题仅支持 6～16 个字符，不能包含特殊标点符号。
              </p>
            </el-form-item>
            <el-form-item label="横版封面">
              <div class="cover-field-row">
                <el-button
                  size="small"
                  :disabled="choosingFile"
                  @click="chooseCoverImage('horizontalCoverPath')"
                >
                  {{
                    form.horizontalCoverPath
                      ? "重新选择横版封面"
                      : "选择横版封面 (4:3)"
                  }}
                </el-button>
                <el-button
                  v-if="form.horizontalCoverPath"
                  type="text"
                  size="small"
                  class="cover-clear"
                  @click="form.horizontalCoverPath = ''"
                >
                  清除
                </el-button>
                <span
                  v-if="form.horizontalCoverPath"
                  class="cover-name"
                  :title="form.horizontalCoverPath"
                >
                  {{ horizontalCoverFileName }}
                </span>
              </div>
              <p class="bt2-tip">
                横版封面仅用于 B站等横屏场景，选填；不选则优先复用竖版封面或由平台自动截取。
              </p>
            </el-form-item>
          </div>
        </div>
        </el-form>
      </div>

      <!-- 视频预览播放 -->
      <el-dialog
        title="视频预览"
        :visible.sync="previewVisible"
        class="publish-dialog"
        top="5vh"
        width="min(720px, 94vw)"
        append-to-body
        @closed="restorePreviewFocus"
      >
        <el-alert
          v-if="previewFailed"
          title="无法预览此视频，请检查文件位置或视频编码。"
          type="warning"
          :closable="false"
          show-icon
        />
        <video
          v-else-if="previewVisible && localFilePath"
          :src="localFileUrl"
          controls
          autoplay
          @error="previewFailed = true"
          style="width: 100%; max-height: 70vh; background: #000"
        />
      </el-dialog>
      <div slot="footer" class="publish-footer">
        <el-button @click="metaVisible = false">取消</el-button>
        <el-button type="primary" :disabled="choosingFile" @click="onMetaNext">下一步</el-button>
      </div>
    </el-dialog>

    <el-dialog
      title="发布视频"
      class="publish-dialog publish-wizard-dialog"
      top="5vh"
      :close-on-click-modal="false"
      :visible.sync="platformVisible"
      :close-on-press-escape="false"
      width="min(1080px, 94vw)"
      @open="focusStep('accountStep')"
      @close="handleStepClose"
    >
      <template slot="title">
        <publish-wizard-header
          :step="2"
          :step-one-label="wizardStepOneLabel"
          :material-label="wizardMaterialLabel"
          :context-meta="wizardContextMeta"
        />
      </template>
      <div
        ref="accountStep"
        class="publish-step-body account-step-layout account-step-focus"
        tabindex="-1"
      >
      <section class="publish-card account-panel">
        <div class="publish-panel-heading">
          <h3>选择目标账号</h3>
          <p>搜索和筛选只影响当前展示，不会改动已勾选账号。</p>
        </div>
        <div class="account-filter-bar">
          <el-input
            v-model="accountSearch"
            class="account-search-input"
            size="small"
            clearable
            prefix-icon="el-icon-search"
            placeholder="搜索账号、分组或代理"
          />
          <el-select
            v-model="accountPlatformFilter"
            class="account-filter-select"
            size="small"
          >
            <el-option label="全部平台" value="all" />
            <el-option
              v-for="platform in accountPlatformOptions"
              :key="platform"
              :label="platform"
              :value="platform"
            />
          </el-select>
          <el-select
            v-model="accountStatusFilter"
            class="account-filter-select"
            size="small"
          >
            <el-option label="全部状态" value="all" />
            <el-option label="已登录" value="loggedIn" />
            <el-option label="未登录" value="loggedOut" />
            <el-option label="默认存草稿" value="defaultDraft" />
          </el-select>
          <span class="account-result-count">{{ accountFilterSummary }}</span>
        </div>

      <div v-if="treeData.length > 0" class="platform-tree-toolbar">
        <el-checkbox
          :indeterminate="checkAllIndeterminate"
          v-model="checkAllPlatforms"
          @change="handleCheckAllPlatforms"
        >
          全选全部账号
        </el-checkbox>
        <span class="account-selected-count">
          已选 {{ checkedPlatformNodes.length }} 个
        </span>
        <span class="batch-statement-wrap">
          <span class="batch-statement-label">批量声明</span>
          <el-select
            v-model="batchCreativeStatement"
            class="batch-statement-select"
            popper-class="statement-select-dropdown"
            size="small"
            placeholder="选择声明"
          >
            <el-option
              v-for="opt in batchStatementOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <el-button
            type="text"
            size="small"
            :disabled="checkedPlatformNodes.length === 0"
            @click="applyBatchCreativeStatement"
          >
            应用到全部已选
          </el-button>
        </span>
      </div>

      <div
        v-show="matchedAccountIds.length > 0"
        class="account-list-head"
        aria-hidden="true"
      >
        <span>账号 / 平台</span>
        <span>登录状态</span>
        <span>创作声明</span>
        <span>实际方式</span>
      </div>
      <div
        v-show="matchedAccountIds.length > 0"
        class="account-tree-scroll"
      >
        <el-tree
          ref="tree"
          :data="treeData"
          node-key="id"
          show-checkbox
          default-expand-all
          :props="defaultProps"
          :filter-node-method="filterAccountNode"
          @check="onTreeCheck"
        >
          <div
            class="custom-tree-node"
            :class="{ 'platform-leaf-node': !!data.url }"
            slot-scope="{ data }"
          >
            <template v-if="!data.url">
              <div class="account-group-row">
                <span class="account-group-title">{{ data.title }}</span>
                <span class="account-group-count">
                  {{ (data.children || []).length }} 个账号
                </span>
                <el-button
                  size="mini"
                  type="text"
                  @click.stop="verifyLogin(data)"
                >
                  验证登录
                </el-button>
              </div>
            </template>
            <template v-else>
              <div class="account-row">
                <div class="account-cell account-primary-cell">
                  <span class="account-platform-tag">{{ data.pt }}</span>
                  <span class="account-name" :title="accountDisplayLabel(data)">
                    {{ accountDisplayLabel(data) }}
                  </span>
                  <span
                    v-if="data.proxyDisplay"
                    class="account-proxy-chip"
                    :title="'已配置代理 ' + data.proxyDisplay"
                  >
                    代理
                  </span>
                </div>
                <div class="account-cell">
                  <el-button
                    type="text"
                    size="mini"
                    class="account-login-button"
                    :class="{
                      'is-online': data.loggedIn,
                      'is-offline': !data.loggedIn,
                    }"
                    :title="
                      data.loggedIn
                        ? '点击重新登录'
                        : '点击打开登录窗口'
                    "
                    @click.stop="reLogin(data)"
                  >
                    {{ data.loggedIn ? "已登录" : "未登录 · 重新登录" }}
                  </el-button>
                </div>
                <div class="account-cell">
                  <el-select
                    v-if="
                      platformSupportsCreativeStatement(data.pt) &&
                      isPlatformNodeChecked(data.id)
                    "
                    :value="getPlatformStatement(data.id)"
                    size="mini"
                    class="platform-statement-select"
                    popper-class="statement-select-dropdown"
                    :title="getPlatformStatementDisplay(data)"
                    @input="setPlatformStatement(data.id, $event)"
                  >
                    <el-option
                      v-for="opt in getStatementOptionsForNode(data)"
                      :key="opt.value"
                      :label="getStatementOptionPlatformLabel(opt, data.pt)"
                      :value="opt.value"
                    />
                  </el-select>
                  <span v-else class="account-muted">
                    {{
                      platformSupportsCreativeStatement(data.pt)
                        ? "勾选后设置"
                        : "—"
                    }}
                  </span>
                </div>
                <div class="account-cell">
                  <span
                    class="account-mode-label"
                    :class="{
                      'is-warning': /待|不可/.test(
                        getPlatformPublishModeLabel(data)
                      ),
                    }"
                  >
                    {{ getPlatformPublishModeLabel(data) }}
                  </span>
                </div>
              </div>
            </template>
          </div>
        </el-tree>
      </div>
      <el-empty
        v-if="treeData.length === 0"
        description="请先在右上角添加媒体平台账号"
      />
      <el-empty
        v-else-if="matchedAccountIds.length === 0"
        :image-size="72"
        description="没有符合筛选条件的账号"
      />
      </section>
      <el-form
        class="video-form publish-card publish-option-panel"
        label-position="top"
        aria-label="发布选项和账号"
      >
        <div class="publish-panel-heading">
          <h3>发布方式</h3>
          <p>设置排期和自动化选项，不影响已选账号。</p>
        </div>
        <template v-if="!dirBatchFiles.length">
          <el-form-item label="定时发布">
            <el-switch
              v-model="scheduledPublish"
              active-text="定时"
              inactive-text="立即"
            />
            <el-checkbox
              v-if="scheduledPublish"
              v-model="preferNativeSchedule"
              class="native-schedule-check"
            >
              优先原生定时
            </el-checkbox>
          </el-form-item>
          <el-form-item v-if="scheduledPublish" label="发布时间">
            <el-date-picker
              ref="publishAtInput"
              v-model="publishAt"
              type="datetime"
              value-format="yyyy-MM-dd HH:mm:ss"
              placeholder="选择年月日时分秒"
              style="width: 100%"
            />
            <p class="bt2-tip">
              原生定时请将秒设为 00；抖音、视频号由平台排期，其他平台需软件运行到发布时间。
            </p>
          </el-form-item>
        </template>
        <div v-else class="schedule-readonly">
          <span>目录批量排期</span>
          <strong>{{ confirmScheduleSummary }}</strong>
          <p>排期已在目录与声明步骤设置，可返回上一步修改。</p>
        </div>
        <el-form-item label="是否显示自动化发布过程">
          <el-switch
            v-model="thisShow"
            active-text="显示"
            inactive-text="不显示"
          />
        </el-form-item>
        <el-form-item v-if="thisShow" label="发布完是否关闭窗口">
          <el-switch
            v-model="closeWindow"
            active-text="关闭"
            inactive-text="不关闭"
          />
        </el-form-item>
        <el-form-item label="作品下载权限">
          <el-checkbox v-model="form.noDownload">
            禁止下载此作品（仅快手生效：取消勾选「允许下载此作品」并校验终态，未确认会中止发布）
          </el-checkbox>
        </el-form-item>
        <el-form-item label="添加合集">
          <el-input
            v-model="form.collection"
            clearable
            placeholder="选填，输入已有合集完整名称（当前支持抖音、小红书，匹配不到或同名歧义时中止发布）"
          />
        </el-form-item>
      </el-form>
      </div>

      <div slot="footer" class="publish-footer">
        <span class="publish-summary">{{ publishSummary }}</span>
        <el-button :disabled="publishing" @click="goBackToMeta"
          >上一步</el-button
        >
        <el-button :disabled="publishing" @click="platformVisible = false"
          >取消</el-button
        >
        <el-button type="primary" :disabled="publishing" @click="onPlatformNext"
          >下一步</el-button
        >
      </div>

      <!-- 旧的 <webview> 登录弹窗已迁移到主进程的独立 BrowserWindow，
           避免被小红书等站点的 GuestView 指纹识别后反复跳登录。
           现在点击"重新登录"会通过 openLoginWindow 调用 IPC 弹独立窗口。 -->
    </el-dialog>

    <el-dialog
      title="发布视频"
      class="publish-dialog publish-wizard-dialog"
      top="5vh"
      :close-on-click-modal="false"
      :visible.sync="attrsVisible"
      :close-on-press-escape="false"
      :show-close="!publishing"
      width="min(1080px, 94vw)"
      @open="focusStep('confirmStep')"
      @close="handleStepClose"
    >
      <template slot="title">
        <publish-wizard-header
          :step="3"
          :step-one-label="wizardStepOneLabel"
          :material-label="wizardMaterialLabel"
          :context-meta="wizardContextMeta"
        />
      </template>
      <div ref="confirmStep" class="publish-step-body confirm-step-focus" tabindex="-1">
        <div class="confirm-overview-grid">
          <div class="confirm-overview-card">
            <span>当前内容</span>
            <strong :title="wizardMaterialLabel">{{ wizardMaterialLabel }}</strong>
          </div>
          <div class="confirm-overview-card">
            <span>发布目标</span>
            <strong>{{ confirmTargetSummary }}</strong>
          </div>
          <div class="confirm-overview-card">
            <span>执行方式</span>
            <strong>{{ confirmScheduleSummary }}</strong>
          </div>
          <div class="confirm-overview-card">
            <span>默认存草稿</span>
            <strong>{{ confirmDraftSummary }}</strong>
          </div>
        </div>

        <section
          class="publish-card confirm-list"
          role="list"
          aria-label="发布清单"
        >
          <div class="publish-panel-heading">
            <h3>发布清单</h3>
            <p>核对每个账号的执行结果；需要挂载商品的账号再展开第三方属性。</p>
          </div>
          <div v-if="!checkedPlatformNodes.length" class="confirm-empty">
            请返回上一步选择发布账号。
          </div>
          <div
            v-for="row in checkedPlatformNodes"
            :key="row.id"
            class="confirm-row"
            role="listitem"
          >
            <div class="confirm-row-main">
              <div class="confirm-target">
                <span class="account-platform-tag">{{ row.pt }}</span>
                <strong>{{ row.accountName || row.phone }}</strong>
                <span v-if="row.proxyDisplay" class="account-proxy-chip">代理</span>
                <span
                  v-if="platformSupportsVideoLink(row.pt)"
                  class="confirm-attr-summary"
                >
                  {{ getPlatformAttrSummary(row) }}
                </span>
              </div>
              <span class="account-mode-label">
                {{ getPlatformPublishModeLabel(row) }}
              </span>
              <el-button
                v-if="platformSupportsVideoLink(row.pt)"
                type="text"
                size="mini"
                class="confirm-attr-toggle"
                @click="toggleAttrRow(row.id)"
              >
                {{ isAttrExpanded(row.id) ? "收起属性" : "编辑属性" }}
              </el-button>
              <span v-else class="confirm-attr-none">无需设置</span>
            </div>
            <div
              v-if="isAttrExpanded(row.id)"
              class="confirm-attr-body"
            >
              <div
                v-if="platformSupportsVideoLink(row.pt)"
                class="attrs-link-cell"
              >
              <el-select
                :value="getPlatformVideoLinkType(row.id, row.pt)"
                size="mini"
                class="attrs-link-type"
                @input="onAttrsLinkTypeChange(row, $event)"
              >
                <el-option
                  v-for="opt in getPlatformVideoLinkOptions(row.pt)"
                  :key="opt.type"
                  :label="opt.label"
                  :value="opt.type"
                  :disabled="!opt.automationSupported"
                />
              </el-select>
              <template v-if="platformVideoLinkNeedsValue(row)">
                <template v-if="platformVideoLinkIsProduct(row)">
                  <el-select
                    :value="getPlatformVideoLinkValue(row.id)"
                    size="mini"
                    filterable
                    clearable
                    class="attrs-product-select"
                    placeholder="从橱窗选择商品"
                    :loading="!!platformProductLoading[row.id]"
                    @visible-change="
                      (open) => open && loadPlatformWindowProducts(row)
                    "
                    @input="setPlatformVideoLinkValue(row.id, row.pt, $event)"
                  >
                    <el-option
                      v-for="item in getPlatformProductOptions(row.id)"
                      :key="item.productId"
                      :label="item.title + ' (' + item.productId + ')'"
                      :value="item.productId"
                    />
                  </el-select>
                  <el-button
                    type="text"
                    size="mini"
                    :loading="!!platformProductLoading[row.id]"
                    @click="loadPlatformWindowProducts(row, true)"
                    >刷新橱窗</el-button
                  >
                  <el-input
                    :value="getPlatformVideoLinkValue(row.id)"
                    size="mini"
                    clearable
                    class="attrs-product-id"
                    placeholder="或手动输入商品编号"
                    @input="setPlatformVideoLinkValue(row.id, row.pt, $event)"
                  />
                </template>
                <template v-else-if="platformVideoLinkHasEntityList(row)">
                  <!-- 服务端关键词搜索下拉：
                       · 打开时下拉为空、不请求（没有「首开加载中」）
                       · 输入即带 queryString 请求平台搜索接口（element-ui remote 模式
                         每次输入防抖后调用 remote-method）
                       · 下拉只渲染服务端返回的结果，整体替换不累加
                       · 点选某一项才写入值；回车只触发搜索不选中
                       · 清空（点 × 或删空输入）必须同时清掉下拉结果，
                         否则会残留上一次的候选
                       刻意不设 default-first-option：它的回车会自动选中第一项。
                       刻意不加 allow-create：它会把输入文本变成可选项（下拉里出现输入框）。 -->
                  <el-select
                    :value="getPlatformVideoLinkValue(row.id)"
                    size="mini"
                    filterable
                    remote
                    clearable
                    :remote-method="(q) => searchPlatformEntityOptions(row, q)"
                    :no-data-text="platformEntityNoDataText(row)"
                    class="attrs-product-select"
                    :placeholder="platformVideoLinkSearchPlaceholder(row)"
                    :loading="!!platformEntityLoading[entityOptionsKey(row)]"
                    @visible-change="(open) => handleEntityDropdownToggle(row, open)"
                    @input="onEntityValueChange(row, $event)"
                    @clear="clearPlatformEntityOptions(row)"
                    @keydown.native.enter.prevent="onEntitySearchEnter(row, $event)"
                  >
                    <el-option
                      v-for="item in getPlatformEntityOptions(row)"
                      :key="item.name"
                      :label="item.name"
                      :value="item.name"
                    >
                      <span>{{ item.name }}</span>
                      <span v-if="item.subTitle" class="attrs-entity-sub">{{
                        item.subTitle
                      }}</span>
                    </el-option>
                  </el-select>
                </template>
                <el-input
                  v-else
                  :value="getPlatformVideoLinkValue(row.id)"
                  size="mini"
                  clearable
                  class="attrs-link-value"
                  :maxlength="platformVideoLinkMaxLength(row)"
                  :placeholder="platformVideoLinkPlaceholder(row)"
                  @input="setPlatformVideoLinkValue(row.id, row.pt, $event)"
                />
                <el-input
                  v-if="platformVideoLinkNeedsShortTitle(row)"
                  :value="getPlatformVideoLinkShortTitle(row.id)"
                  size="mini"
                  clearable
                  class="attrs-link-value"
                  placeholder="商品短标题（必填，最多10字）"
                  @input="setPlatformVideoLinkShortTitle(row.id, row.pt, $event)"
                />
              </template>
            </div>
            </div>
          </div>
        </section>

      <p v-if="attrsHasProductLink" class="bt2-tip">
        抖音需填写商品链接和短标题；快手商品须先加入货架，并填写完整原名。商品无法唯一匹配或挂载失败时停止发布，请人工检查后重试。
      </p>
      <p v-if="attrsHasEntityLink" class="bt2-tip">
        挂载失败时不会直接发布：视频处理完成后会自动转存草稿并提示「需要处理」，请到视频号后台手动确认。
      </p>
      </div>

      <div slot="footer" class="publish-footer">
        <span class="publish-summary">{{ publishSummary }}</span>
        <el-button :disabled="publishing" @click="goBackToPlatform"
          >上一步</el-button
        >
        <el-button :disabled="publishing" @click="attrsVisible = false"
          >取消</el-button
        >
        <el-button
          :disabled="publishing || scheduledPublish"
          @click="handleBatchPublishToDraft"
          >发布到草稿</el-button
        >
        <el-button
          type="primary"
          :loading="publishing"
          :disabled="publishing"
          @click="handleBatchPublish"
          >发布</el-button
        >
      </div>
    </el-dialog>

    <el-dialog
      title="目录批量发布"
      class="publish-dialog"
      top="5vh"
      :close-on-click-modal="false"
      :visible.sync="dirPublishVisible"
      :close-on-press-escape="false"
      width="min(1120px, 94vw)"
      @open="focusStep('directoryPicker')"
      @close="handleStepClose"
    >
      <div class="directory-row">
        <el-button ref="directoryPicker" size="small" :disabled="dirChecking || choosingFile" @click="chooseBatchDir">
          {{ dirPath ? "重新选择目录" : "选择目录" }}
        </el-button>
        <span v-if="dirPath">{{ dirPath }}</span>
      </div>
      <div class="directory-row">
        <el-button size="small" :disabled="dirChecking || choosingFile" @click="chooseBatchXlsx">
          {{ dirXlsxRows.length ? "重新选择声明文件" : "选择声明文件 (xlsx)" }}
        </el-button>
        <el-button size="small" type="text" :disabled="choosingFile" @click="downloadBatchTemplate"
          >下载模板</el-button
        >
        <span v-if="dirXlsxError" class="mm-text-err" role="alert">{{ dirXlsxError }}</span>
        <span v-else-if="dirXlsxRows.length">已加载 {{ dirXlsxRows.length }} 条记录</span>
      </div>
      <p class="bt2-tip" style="margin-bottom: 12px">
        声明文件支持列：文件名 / 标题 / 简介 / 标签 / 视频号短标题 / 封面（选填，填图片路径，绝对路径或相对视频目录均可；视频号仅支持
        jpg/png，路径无效会阻断发布）。
      </p>

      <el-table
        v-if="dirXlsxRows.length"
        :data="dirPreviewRows"
        size="mini"
        max-height="260"
        style="width: 100%; margin-bottom: 16px"
      >
        <el-table-column label="文件名" min-width="160">
          <template slot-scope="{ row }">
            {{ row.fileName }}
            <div v-if="row.matchedFileName && row.fileName !== row.matchedFileName" class="mm-text-2">
              实际文件 {{ row.matchedFileName }}
            </div>
          </template>
        </el-table-column>
        <el-table-column
          prop="title"
          label="标题"
          min-width="160"
          show-overflow-tooltip
        />
        <el-table-column
          prop="description"
          label="简介"
          min-width="160"
          show-overflow-tooltip
        />
        <el-table-column
          prop="tags"
          label="标签"
          min-width="120"
          show-overflow-tooltip
        />
        <el-table-column
          prop="shortTitle"
          label="视频号短标题"
          min-width="140"
          show-overflow-tooltip
        />
        <el-table-column
          prop="coverPath"
          label="封面"
          min-width="120"
          show-overflow-tooltip
        />
        <el-table-column label="文件状态" width="155" fixed="right">
          <template slot-scope="{ row }">
            <span v-if="dirChecking">校验中…</span>
            <span v-else-if="!dirPath">待选择目录</span>
            <span v-else-if="row.fileError" class="mm-text-err">{{ row.fileError }}</span>
            <span v-else-if="row.resolvedPath" class="mm-text-ok">已匹配</span>
            <span v-else>待校验</span>
          </template>
        </el-table-column>
      </el-table>

      <el-form label-width="88px" style="margin-bottom: 8px">
        <el-form-item label="定时发布">
          <el-switch
            v-model="scheduledPublish"
            active-text="定时"
            inactive-text="立即"
          />
          <el-checkbox v-if="scheduledPublish" v-model="preferNativeSchedule" style="margin-left: 16px">
            优先原生定时
          </el-checkbox>
        </el-form-item>
        <el-form-item v-if="scheduledPublish" label="发布时间">
          <el-date-picker
            v-model="publishAt"
            type="datetime"
            value-format="yyyy-MM-dd HH:mm:ss"
            placeholder="选择年月日时分秒"
            style="width: 260px"
          />
          <p class="bt2-tip">时间按本机时区填写，原生定时的秒数须为 00。抖音和视频号由平台排期，其他平台使用软件定时。</p>
        </el-form-item>
      </el-form>

      <div slot="footer" class="publish-footer">
        <span class="publish-summary" aria-live="polite">{{ directorySummary }}</span>
        <el-button @click="dirPublishVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="dirChecking"
          :disabled="choosingFile || !dirPath || !dirXlsxRows.length"
          @click="onDirPublishNext"
          >下一步</el-button
        >
      </div>
    </el-dialog>
  </div>
</template>

<script>
import { ipcRenderer, nativeImage } from "electron";
import { isAbsolute } from "path";
import { isLocalImage } from "../../shared/canvasPublishPrefill.js";
import { getLocalVideoUrl, getVideoThumbnail } from "@/utils/localVideoPreview";
import moment from "moment";
import dataRequest from "@/utils/dataRequest";
import { submitPublishTask } from "@/utils/submitPublishTask";
import ptConfig from "@/utils/configUrl";
import openLoginWindow from "@/utils/openLoginWindow";
import {
  setAccountLoginFlag,
  clearAccountLoginFlag,
  isAccountLoginFlagSet,
} from "@/utils/accountLoginFlag";
import {
  CREATIVE_STATEMENT_DEFAULT,
  CREATIVE_STATEMENT_OPTIONS,
  getCreativeStatementOptionsForPlatform,
  getCreativeStatementPlatformKey,
  getCreativeStatementShortLabel,
  normalizeCreativeStatement,
  platformSupportsCreativeStatement,
} from "../../shared/creativeStatement.js";
import {
  getAccountProxyDisplay,
  isAccountProxyEnabled,
} from "../../shared/accountProxy.js";
import {
  applyXhsConservativePublishOptions,
  getXhsPlatformStaggerDelayMs,
  isXhsPlatform,
} from "../../shared/xhsPublishPolicy.js";
import { resolveEffectivePublishMode } from "../../shared/accountPublishSettings.js";
import {
  accountDisplayLabel,
  accountLoginFlagNameOf,
  buildAccountPartitionOf,
  recordAccountKeyOf,
  recordAccountNameOf,
  recordGroupOf,
} from "../../shared/accountIdentity.js";
import {
  failedPublishAccountIds,
  findPublishAccountRecord,
  uniquePublishAccounts,
} from "../../shared/publishAccountSelection.js";
import {
  buildVideoLinkOption,
  getDisplayableVideoLinkTypes,
  getVideoLinkTypeCapability,
  platformSupportsVideoLink,
  resolveVideoLinkOption,
  validateVideoLinkValue,
  VIDEO_LINK_TYPES,
} from "../../shared/videoLink.js";
import {
  isBt2SelectAllShortcut,
  isVideohaoBt2AllowedChar,
  sanitizeVideohaoBt2Input,
  validateVideohaoBt2 as validateVideohaoBt2Value,
} from "@/utils/localVideoPublishBt2";
import {
  countTitleChars,
  normalizeVideoMetadata,
  normalizeVideoTags,
  validatePlatformTitle,
} from "../../shared/videoMetadata.js";
import { resolveVideoSchedule } from "../../shared/videoSchedule.js";
import PublishWizardHeader from "./PublishWizardHeader.vue";
import AiGenerateButton from "@/components/ai/AiGenerateButton.vue";

function fileBaseName(p) {
  if (!p) return "";
  const s = String(p).replace(/\\/g, "/");
  const seg = s.split("/");
  return seg[seg.length - 1] || "";
}

function fileStem(p) {
  const b = fileBaseName(p);
  const i = b.lastIndexOf(".");
  return i > 0 ? b.slice(0, i) : b;
}

function isVideoFile(filePath) {
  return /\.(mp4|mov|mkv|avi|webm|m4v)$/i.test(filePath);
}

function videoForm(filePath, fields = {}) {
  return {
    title: String(fields.title || fileStem(filePath)).trim(),
    bt1: String(fields.bt1 || "").trim(),
    description: String(fields.description || fields.bdText || "").trim(),
    shortTitle: String(fields.shortTitle || fields.bt2Filled || "").trim(),
    coverPath: String(fields.coverPath || "").trim(),
    horizontalCoverPath: String(fields.horizontalCoverPath || "").trim(),
    noDownload: fields.noDownload === true,
    collection: String(fields.collection || "").trim(),
  };
}

/** 话题平台依赖「#词」；标签多选无 # 时自动补上，已带 # 的不重复添加 */
function formatBqFromTags(tags) {
  return normalizeVideoTags(tags)
    .map((t) => `#${t}`)
    .join(" ");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildVideoPublishRecord(payload, currentDate) {
  const data = payload.data || {};
  const scheduledTask = payload.scheduleMode === "local";
  const publishMode = payload.publishMode || "publish";
  return {
    bookName: payload.bookName,
    textOtherName: data.textOtherName || payload.textOtherName,
    textType: payload.textType || "local",
    pt: payload.pt,
    selectedFile: payload.selectedFile,
    bt: data.bt1 || data.title,
    title: data.title,
    description: data.description,
    shortTitle: data.shortTitle,
    tags: data.tags,
    bt2: data.bt2,
    bt2Filled: data.bt2Filled,
    bdText: data.bdText,
    bq: data.bq,
    creativeStatement: data.creativeStatement,
    noDownload: data.noDownload === true,
    collection: data.collection || "",
    publishOptions: payload.publishOptions,
    coverPath: data.coverPath || "",
    horizontalCoverPath: data.horizontalCoverPath || "",
    filePath: payload.filePath,
    useragent: payload.useragent,
    phone: payload.phone,
    group: payload.group,
    accountName: payload.accountName,
    accountKey: payload.accountKey,
    partition: payload.partition,
    url: ptConfig[payload.pt]?.listIndex,
    uploadUrl: payload.url,
    date: currentDate,
    useRealBrowser: Boolean(payload.useRealBrowser),
    scheduleMode: payload.scheduleMode || "immediate",
    scheduledTask,
    scheduledPublishAt: payload.scheduledPublishAt ?? null,
    scheduledPublishAtText: payload.scheduledPublishAtText || "",
    nativeScheduleAt: payload.nativeScheduleAt ?? null,
    nativeScheduleVerified: payload.nativeScheduleVerified === true,
    publishMode,
    publishToDraft: payload.publishToDraft === true,
    publishAttemptCount: 1,
    republishCount: 0,
    publishSuccessCount: 0,
    publishFailCount: 0,
    publishStatus: scheduledTask
      ? "scheduled"
      : publishMode === "draft"
      ? "drafting"
      : "publishing",
    lastPublishMessage: scheduledTask
      ? "等待定时发布"
      : publishMode === "draft"
      ? "等待保存草稿结果"
      : "等待发布结果",
    lastPublishAt: Date.now(),
  };
}

export default {
  name: "LocalVideoPublish",
  components: { PublishWizardHeader, AiGenerateButton },
  data() {
    return {
      ptConfig,
      editorId: 0,
      choosingFile: false,
      metaVisible: false,
      platformVisible: false,
      attrsVisible: false,
      previewVisible: false,
      previewFailed: false,
      thumbnailUrl: "",
      thumbnailRequest: 0,
      localFilePath: "",
      bqTags: [],
      bqComposing: false,
      platformStatements: {},
      platformVideoLinks: {},
      platformProductOptions: {},
      platformProductLoading: {},
      // 短剧/剧集搜索下拉：key 为 `${nodeId}:${linkType}`
      // options  —— 服务端返回的搜索结果（下拉渲染内容，随每次搜索整体替换）
      // searched —— 是否已搜过（用于区分「还没搜」和「搜了没结果」的提示文案）
      // seq      —— 各 key 当前的请求序号（用于丢弃乱序返回的过期结果，
      //              清空时也推进以作废在途请求）
      // componentSeq —— 全局单调序号源，只增不减（见 nextPlatformEntitySeq）
      platformEntityOptions: {},
      platformEntitySearched: {},
      platformEntitySeq: {},
      platformEntityLoading: {},
      componentSeq: 0,
      checkedPlatformIds: [],
      checkAllPlatforms: false,
      checkAllIndeterminate: false,
      batchCreativeStatement: CREATIVE_STATEMENT_DEFAULT,
      form: videoForm(),
      platformExtraVisible: false,
      accountSearch: "",
      accountPlatformFilter: "all",
      accountStatusFilter: "all",
      expandedAttrIds: [],
      thisShow: false,
      closeWindow: true,
      scheduledPublish: false,
      preferNativeSchedule: false,
      publishAt: "",
      republishContext: null,
      republishTextOtherName: "",
      treeData: [],
      taskHandlers: new Map(),
      defaultProps: {
        children: "children",
        label: "title",
      },
      dirPublishVisible: false,
      dirPath: "",
      dirXlsxRows: [], // [{fileName, title, description, tags, shortTitle, coverPath}]
      dirXlsxError: "",
      dirChecking: false,
      dirChecks: [],
      dirBatchFiles: [],
      dirSubmittedTaskKeys: [],
      publishing: false,
    };
  },
  computed: {
    editorVisible() {
      return this.metaVisible || this.dirPublishVisible || this.platformVisible || this.attrsVisible;
    },
    wizardStepOneLabel() {
      return this.dirBatchFiles.length ? "目录与声明" : "内容";
    },
    wizardMaterialLabel() {
      if (this.dirBatchFiles.length) return `${this.dirBatchFiles.length} 个视频`;
      return (
        String(this.form.bt1 || this.form.title || this.displayFileName || "").trim() ||
        "尚未填写发布内容"
      );
    },
    wizardContextMeta() {
      const parts = [];
      if (this.dirBatchFiles.length) {
        parts.push("目录批量");
      } else if (this.localFilePath) {
        parts.push("本地视频");
      }
      if (this.checkedPlatformNodes.length) {
        parts.push(`已选 ${this.checkedPlatformNodes.length} 个账号`);
      }
      if (this.scheduledPublish) parts.push("定时发布");
      return parts.join(" · ") || "三步完成发布";
    },
    accountFilterSignature() {
      return [
        this.accountSearch,
        this.accountPlatformFilter,
        this.accountStatusFilter,
      ].join("\u0000");
    },
    accountPlatformOptions() {
      return [
        ...new Set(
          this.getAllPlatformLeafNodes()
            .map((node) => node.pt)
            .filter(Boolean)
        ),
      ];
    },
    matchedAccountIds() {
      const keyword = String(this.accountSearch || "").trim().toLowerCase();
      return this.getAllPlatformLeafNodes()
        .filter((node) => {
          if (
            this.accountPlatformFilter !== "all" &&
            node.pt !== this.accountPlatformFilter
          ) {
            return false;
          }
          if (
            this.accountStatusFilter === "loggedIn" &&
            !node.loggedIn
          ) {
            return false;
          }
          if (
            this.accountStatusFilter === "loggedOut" &&
            node.loggedIn
          ) {
            return false;
          }
          if (
            this.accountStatusFilter === "defaultDraft" &&
            !node.defaultPublishToDraft
          ) {
            return false;
          }
          if (!keyword) return true;
          return [
            this.accountDisplayLabel(node),
            node.accountName,
            node.phone,
            node.pt,
            node.group,
            node.proxyDisplay,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(keyword);
        })
        .map((node) => node.id);
    },
    matchedAccountIdSet() {
      return new Set(this.matchedAccountIds);
    },
    accountFilterSummary() {
      const total = this.getAllPlatformLeafNodes().length;
      return `${this.matchedAccountIds.length} / ${total} 个账号`;
    },
    confirmTargetSummary() {
      const accounts = this.checkedPlatformNodes;
      if (!accounts.length) return "未选择账号";
      const platforms = new Set(accounts.map((account) => account.pt).filter(Boolean));
      return `${accounts.length} 个账号 · ${platforms.size} 个平台`;
    },
    confirmScheduleSummary() {
      const accounts = this.checkedPlatformNodes;
      if (!accounts.length) {
        if (!this.scheduledPublish) return "立即发布";
        if (!this.publishAt) return "定时发布 · 待选时间";
        return `${this.preferNativeSchedule ? "优先原生定时" : "软件定时"} · ${this.publishAt}`;
      }
      const publishAccounts = accounts.filter(
        (account) => !resolveEffectivePublishMode(false, account).publishToDraft
      );
      if (!publishAccounts.length) return "存草稿";
      if (!this.scheduledPublish) return "立即发布";
      if (!this.publishAt) return "定时发布 · 待选时间";
      const modes = new Set();
      for (const account of publishAccounts) {
        const schedule = this.scheduleForPlatform(account, false);
        if (!schedule.ok) return "定时待完善";
        modes.add(schedule.mode);
      }
      const modeLabel =
        modes.size > 1
          ? "平台/软件混合定时"
          : modes.has("native")
          ? "平台定时"
          : "软件定时";
      return `${modeLabel} · ${this.publishAt}`;
    },
    confirmDraftSummary() {
      const drafts = this.checkedPlatformNodes.filter(
        (account) => account.defaultPublishToDraft
      ).length;
      if (!drafts) return "无";
      if (drafts === this.checkedPlatformNodes.length) return "全部账号";
      return `${drafts} 个账号`;
    },
    dirPreviewRows() {
      return this.dirXlsxRows.map((row, index) => {
        const match = this.dirChecks[index];
        if (!match) return row;
        const fileError = match.error || match.coverError ||
          (!match.exists || !match.resolvedPath ? "视频文件未匹配" : "");
        return { ...row, ...match, fileError };
      });
    },
    directorySummary() {
      if (this.dirChecking) return "正在校验视频和封面…";
      if (!this.dirChecks.length) return "";
      const failed = this.dirPreviewRows.filter((row) => row.fileError).length;
      return failed ? `${failed} 条记录需修正，请检查目录和声明文件` : `已匹配 ${this.dirChecks.length} 个视频`;
    },
    publishSummary() {
      const accounts = this.checkedPlatformNodes;
      if (!accounts.length) return "请选择发布账号";
      const platforms = [...new Set(accounts.map((account) => account.pt))];
      const drafts = accounts.filter((account) => account.defaultPublishToDraft).length;
      const mode = this.scheduledPublish ? `定时 ${this.publishAt}` : "立即发布";
      const parts = [platforms.join("、"), `${accounts.length} 个账号`];
      if (drafts < accounts.length) parts.push(mode);
      if (drafts) parts.push(`${drafts} 个默认存草稿`);
      return parts.join(" · ");
    },
    displayFileName() {
      return fileBaseName(this.localFilePath);
    },
    localFileUrl() {
      return getLocalVideoUrl(this.localFilePath);
    },
    coverFileName() {
      return this.form.coverPath ? fileBaseName(this.form.coverPath) : "";
    },
    horizontalCoverFileName() {
      return this.form.horizontalCoverPath
        ? fileBaseName(this.form.horizontalCoverPath)
        : "";
    },
    formTitleCharCount() {
      return countTitleChars(this.form.bt1);
    },
    batchStatementOptions() {
      return CREATIVE_STATEMENT_OPTIONS;
    },
    checkedPlatformNodes() {
      // 依赖 checkedPlatformIds（响应式），避免只依赖 $refs 导致 computed 不更新；
      // 再从 treeData 里按 id 还原节点。
      const ids = this.checkedPlatformIds;
      if (!ids || ids.length === 0) return [];
      const idSet = new Set(ids);
      const result = [];
      (this.treeData || []).forEach((group) => {
        (group.children || []).forEach((child) => {
          if (child && child.url && idSet.has(child.id)) result.push(child);
        });
      });
      return result;
    },
    attrsHasProductLink() {
      return this.checkedPlatformNodes.some((node) => {
        const info = this.getPlatformVideoLinkTypeInfo(node);
        return info && ["product_url", "exact_product_name"].includes(info.selectionMode);
      });
    },
    attrsHasEntityLink() {
      return this.checkedPlatformNodes.some((node) => {
        const type = this.getPlatformVideoLinkType(node.id, node.pt);
        return type === "mini_drama" || type === "sph_series";
      });
    },
  },
  watch: {
    accountFilterSignature() {
      this.applyAccountFilters();
    },
  },
  mounted() {
    this._onGetCookieDone = (event, data) => {
      const { taskId } = data;
      const handler = this.taskHandlers.get(taskId);
      if (handler) {
        handler(data);
        this.taskHandlers.delete(taskId);
      }
    };
    ipcRenderer.on("getCookie-done", this._onGetCookieDone);
  },
  beforeDestroy() {
    this.editorId++;
    clearTimeout(this._loginRefresh);
    if (this._onGetCookieDone) {
      ipcRenderer.removeListener("getCookie-done", this._onGetCookieDone);
    }
  },
  methods: {
    accountDisplayLabel,
    platformSupportsCreativeStatement,
    /** AI 生成素材：名称（默认文件名）+ 已填的标题 / 简介 / 标签 */
    getAiContext() {
      return {
        contentType: "video",
        name: this.form.title,
        title: this.form.bt1,
        body: this.form.description,
        tags: this.bqTags,
      };
    },
    onAiTitle(value) {
      this.form.bt1 = value;
    },
    onAiBody(value) {
      this.form.description = String(value || "").slice(0, 2000);
    },
    /** 生成的标签追加到已有标签后，自动去重 */
    onAiTags(list) {
      this._pushBqTags(list);
    },
    /** 回车直接创建含逗号/空格的标签时，立即拆分成多个独立标签 */
    onBqTagsChange(list) {
      this.bqTags = normalizeVideoTags(list);
    },
    platformSupportsVideoLink,
    /** 把字符串按 # / 空格 / 逗号 / 分号 / 顿号 切成多个标签 */
    _splitBqTokens(raw) {
      if (!raw) return [];
      return (
        String(raw)
          // 在每个 # 前插入空格，保证 "#a#b" 也能切开
          .replace(/#/g, " #")
          .split(/[\s,，、;；]+/)
          .map((s) => s.trim().replace(/^#+/, "").trim())
          .filter(Boolean)
      );
    },
    _pushBqTags(list) {
      if (!Array.isArray(list) || !list.length) return 0;
      const exist = new Set((this.bqTags || []).map((t) => String(t)));
      let added = 0;
      for (const t of list) {
        const v = String(t || "").trim();
        if (!v) continue;
        if (exist.has(v)) continue;
        this.bqTags.push(v);
        exist.add(v);
        added += 1;
      }
      return added;
    },
    /** 清空 el-select 内部正在输入的搜索词 */
    _clearBqInput() {
      this.$nextTick(() => {
        const root = this.$refs.bqSelect && this.$refs.bqSelect.$el;
        if (!root) return;
        const input = root.querySelector("input.el-select__input");
        if (!input) return;
        input.value = "";
        // 同步 el-select 内部 query 状态
        input.dispatchEvent(new Event("input", { bubbles: true }));
        try {
          const sel = this.$refs.bqSelect;
          if (sel) sel.query = "";
        } catch (_) {
          /* ignore */
        }
      });
    },
    onBqPaste(e) {
      try {
        const cd = e.clipboardData || window.clipboardData;
        if (!cd) return;
        const text = cd.getData("text") || "";
        if (!text) return;
        const tokens = this._splitBqTokens(text);
        // 只有单个普通词（没有 # / 分隔符）就走原始粘贴流程
        if (tokens.length <= 1 && !/[#\s,，、;；]/.test(text)) return;
        e.preventDefault();
        e.stopPropagation();
        this._pushBqTags(tokens);
        this._clearBqInput();
      } catch (_) {
        /* ignore，回落到默认行为 */
      }
    },
    onBqCompositionStart() {
      this.bqComposing = true;
    },
    onBqCompositionEnd() {
      this.bqComposing = false;
    },
    onBqKeydown(e) {
      // 中文等 IME 组合输入中，空格用于选词，不能当作添加标签
      if (this.bqComposing || e.isComposing || e.keyCode === 229) return;
      // 只拦截空格键
      if (e.key !== " " && e.code !== "Space" && e.keyCode !== 32) return;
      const target = e.target;
      if (!target || target.tagName !== "INPUT") return;
      const raw = String(target.value || "");
      const tokens = this._splitBqTokens(raw);
      if (!tokens.length) {
        // 空内容按空格，直接阻止留下空白
        e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      this._pushBqTags(tokens);
      this._clearBqInput();
    },
    async chooseFile(channel) {
      if (this.choosingFile || this.publishing || this.dirChecking) return;
      const editor = this.editorId;
      this.choosingFile = true;
      try {
        const result = await ipcRenderer.invoke(channel);
        if (this.editorId === editor && this.editorVisible) return result;
      } catch (error) {
        if (this.editorId === editor) this.$message.error(`文件操作失败：${error.message}`);
      } finally {
        if (this.editorId === editor) this.choosingFile = false;
      }
    },
    async chooseCoverImage(field) {
      const picked = await this.chooseFile("dialog:openImageFile");
      if (picked && this.metaVisible) this.form[field] = picked;
    },
    setCanvasCover(filePath) {
      if (!this.metaVisible || !isLocalImage(filePath)) return false;
      this.form.coverPath = filePath;
      return true;
    },
    applyCanvasImage(target, filePath, returnFocus) {
      if (target !== "video-cover" || !isLocalImage(filePath) || this.publishing || this.choosingFile) return false;
      if (!this.editorVisible) {
        this.startEditor("", {}, returnFocus);
        this.metaVisible = true;
      }
      return this.setCanvasCover(filePath);
    },
    /**
     * 封面文件发布前校验（GUI 直发不经 runSingleFilePublish 的 resolveCoverPath，
     * 不在这里拦就会到上传阶段才失败，视频白传一次）：
     * 文件必须存在；勾选视频号时仅收 jpg/png（上传控件 accept 限制）。
     * @returns {string} 错误消息，空串表示通过
     */
    validateCoverPath(coverPath, platformNames = []) {
      const p = String(coverPath || "").trim();
      if (!p) return "";
      let stat = null;
      try {
        stat = require("fs").statSync(p);
      } catch (_) {
        return `封面文件不存在: ${p}`;
      }
      if (!stat.isFile()) return `封面路径不是文件: ${p}`;
      const needSph = (platformNames || []).some((pt) =>
        String(pt || "").includes("视频号")
      );
      if (needSph && !/\.(jpe?g|png)$/i.test(p)) {
        return `视频号封面仅支持 jpg/png 格式: ${p}`;
      }
      return "";
    },
    async setLocalVideo(filePath) {
      const request = ++this.thumbnailRequest;
      this.localFilePath = filePath || "";
      this.previewVisible = false;
      this.thumbnailUrl = "";
      if (!filePath) return;
      const url = await getVideoThumbnail(filePath, nativeImage);
      if (request === this.thumbnailRequest) this.thumbnailUrl = url;
    },
    openVideoPreview() {
      this._previewFocus = document.activeElement;
      this.previewFailed = false;
      this.previewVisible = true;
    },
    restorePreviewFocus() {
      if (this.metaVisible && !this.previewVisible) this._previewFocus?.focus();
      this._previewFocus = null;
    },
    focusStep(refName) {
      this.$nextTick(() => {
        const ref = this.$refs[refName];
        if (ref?.focus) ref.focus();
        else ref?.$el?.focus();
      });
    },
    focusVideoEditor() {
      this.focusStep(this.localFilePath ? "videoTitle" : "filePicker");
    },
    startEditor(filePath, fields = {}, returnFocus) {
      if (returnFocus || !this.editorVisible) this._returnFocus = returnFocus || document.activeElement;
      this.resetState(filePath, fields);
    },
    // 先选封面再添加首个视频时保留已填内容，替换已有视频仍按新建重置。
    open(filePath) {
      if (this.publishing) return;
      const replacing = this.metaVisible;
      const fields = replacing && !this.localFilePath && this.form.coverPath && filePath
        ? { ...this.form, tags: this.bqTags }
        : {};
      this.startEditor(filePath, fields);
      this.metaVisible = true;
      if (replacing) this.focusVideoEditor();
    },
    // 素材来源只预填可编辑字段。名称与实际发布标题分别映射到 title 和 bt1。
    openCanvasAsset(payload = {}) {
      const filePath = String(payload.filePath || "").trim();
      if (this.publishing || !isAbsolute(filePath) || !isVideoFile(filePath)) return false;
      if (payload.kind && payload.kind !== "video") return false;
      if ([payload.coverPath, payload.horizontalCoverPath].some((path) => path && !isLocalImage(path))) return false;
      this.startEditor(filePath, {
        title: payload.name || payload.title,
        bt1: payload.title,
        description: payload.description,
        shortTitle: payload.shortTitle,
        tags: payload.tags,
        coverPath: payload.coverPath,
        horizontalCoverPath: payload.horizontalCoverPath,
      }, payload.returnFocus);
      this.metaVisible = true;
      return true;
    },
    async reselectVideoFile() {
      const path = await this.chooseFile("dialog:openVideoFile");
      if (path && this.metaVisible) this.open(path);
    },
    // 已选文件行支持直接拖入视频文件替换（#72）
    onFileLineDrop(e) {
      const file =
        (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) ||
        null;
      if (!file) return;
      const path = file.path || "";
      if (!isVideoFile(path)) {
        this.$message.warning("请拖入视频文件（支持 mp4/mov/mkv/avi/webm/m4v）");
        return;
      }
      this.open(path);
    },
    openRepublish(payload = {}) {
      if (this.publishing) return false;
      const filePath = payload.filePath || "";
      if (!filePath) {
        this.$message.warning("缺少历史视频路径，无法重发");
        return false;
      }
      const form = payload.form || {};
      this.startEditor(filePath, form, payload.returnFocus);
      this.republishTextOtherName = payload.textOtherName || fileStem(filePath);
      this.republishContext = {
        records: Array.isArray(payload.records) ? payload.records : [],
        failedTargets: Array.isArray(payload.failedTargets)
          ? payload.failedTargets
          : [],
      };
      this.loadAccounts();
      this.checkedPlatformIds = this.resolveRepublishCheckedKeys(this.republishContext.failedTargets);
      this.applyRepublishPlatformStatements(form.creativeStatement);
      this.applyRepublishPlatformVideoLinks();
      this.showAccounts();
      return true;
    },
    resolveRepublishCheckedKeys(failedTargets = []) {
      return failedPublishAccountIds(this.treeData, failedTargets);
    },
    findRepublishRecord(pt, node) {
      return findPublishAccountRecord(this.republishContext?.records, { ...node, pt });
    },

    defaultBookName() {
      return fileStem(this.localFilePath) || "";
    },

    buildVideoPayload() {
      const bookName =
        (this.form.title && this.form.title.trim()) || this.defaultBookName();
      const bt1 = this.form.bt1.trim();
      const metadata = normalizeVideoMetadata({
        title: bt1,
        description: this.form.description,
        shortTitle: this.form.shortTitle,
        tags: this.bqTags,
      });
      return {
        bookName,
        textType: "local",
        data: {
          textOtherName:
            this.republishTextOtherName || fileStem(this.localFilePath),
          title: metadata.title,
          description: metadata.description,
          shortTitle: metadata.shortTitle,
          tags: metadata.tags,
          ...metadata.legacy,
          bq: formatBqFromTags(this.bqTags),
          coverPath: (this.form.coverPath || "").trim(),
          horizontalCoverPath: (this.form.horizontalCoverPath || "").trim(),
          noDownload: this.form.noDownload === true,
          collection: String(this.form.collection || "").trim(),
        },
      };
    },
    buildPlatformVideoPayload(platformNode, baseVideo) {
      const link = buildVideoLinkOption(
        platformNode.pt,
        this.getPlatformVideoLinkType(platformNode.id, platformNode.pt),
        this.getPlatformVideoLinkValue(platformNode.id),
        { shortTitle: this.getPlatformVideoLinkShortTitle(platformNode.id) }
      );
      if (!link.ok) throw new Error(link.error);
      return {
        ...baseVideo,
        publishOptions: {
          link: link.value,
        },
        data: {
          ...baseVideo.data,
          creativeStatement: this.getPlatformStatement(platformNode.id),
        },
      };
    },
    resetPlatformStatementState() {
      this.platformStatements = {};
      this.checkedPlatformIds = [];
      this.checkAllPlatforms = false;
      this.checkAllIndeterminate = false;
      this.batchCreativeStatement = CREATIVE_STATEMENT_DEFAULT;
    },
    resetPlatformVideoLinks() {
      this.platformVideoLinks = {};
      this.platformProductOptions = {};
      this.platformProductLoading = {};
      this.platformEntitySearched = {};
      this.platformEntityOptions = {};
      // 清掉旧的待处理请求，componentSeq 继续单调递增，避免下次搜索撞号。
      this.platformEntitySeq = {};
      this.platformEntityLoading = {};
    },
    getPlatformVideoLinkOptions(platform) {
      return getDisplayableVideoLinkTypes(platform);
    },
    getPlatformVideoLinkType(nodeId, platform) {
      const state = this.platformVideoLinks[nodeId];
      if (state && state.type) return state.type;
      const first = this.getPlatformVideoLinkOptions(platform)[0];
      return first ? first.type : "";
    },
    getPlatformVideoLinkValue(nodeId) {
      const state = this.platformVideoLinks[nodeId];
      return String((state && state.value) || "");
    },
    getPlatformVideoLinkShortTitle(nodeId) {
      return String((this.platformVideoLinks[nodeId] || {}).shortTitle || "");
    },
    setPlatformVideoLinkShortTitle(nodeId, platform, shortTitle) {
      this.$set(this.platformVideoLinks, nodeId, {
        ...this.platformVideoLinks[nodeId],
        type: this.getPlatformVideoLinkType(nodeId, platform),
        shortTitle: String(shortTitle || ""),
      });
    },
    platformVideoLinkNeedsShortTitle(row) {
      return Boolean((this.getPlatformVideoLinkTypeInfo(row) || {}).requiresShortTitle);
    },
    setPlatformVideoLinkType(nodeId, platform, type) {
      const old = this.platformVideoLinks[nodeId] || {};
      this.$set(this.platformVideoLinks, nodeId, {
        type: String(type || ""),
        value: old.type === type ? String(old.value || "") : "",
        shortTitle: old.type === type ? String(old.shortTitle || "") : "",
      });
      // 快手商品挂载尚未经真实账号实机验收（#31），选中商品时提醒用户去 QQ 群反馈
      if (
        String(type || "") === VIDEO_LINK_TYPES.PRODUCT &&
        String(platform || "").includes("快手") &&
        this.$message
      ) {
        this.$message.warning(
          "快手商品挂载暂未经过真实账号完整测试，如遇挂载失败或异常，请加入作者QQ群反馈问题"
        );
      }
    },
    setPlatformVideoLinkValue(nodeId, platform, value) {
      this.$set(this.platformVideoLinks, nodeId, {
        ...this.platformVideoLinks[nodeId],
        type: this.getPlatformVideoLinkType(nodeId, platform),
        value: String(value || ""),
      });
    },
    onAttrsLinkTypeChange(row, type) {
      this.clearPlatformEntityCache(row, type);
      this.setPlatformVideoLinkType(row.id, row.pt, type);
      if (this.platformVideoLinkIsProduct(row)) {
        this.loadPlatformWindowProducts(row);
      }
      // 短剧/剧集：切换后下拉回到空，等用户重新输入回车搜索
    },
    /**
     * 短剧/剧集走「输入即搜 + 列表选择」入口：
     * 打开下拉先铺全量目录，输入即时本地过滤，下拉只渲染返回的剧名；
     * 不提供手输兜底（平台按名称匹配，选中项即名称）。
     */
    platformVideoLinkHasEntityList(data) {
      const type = this.getPlatformVideoLinkType(data.id, data.pt);
      return (
        type === VIDEO_LINK_TYPES.MINI_DRAMA ||
        type === VIDEO_LINK_TYPES.SPH_SERIES
      );
    },
    entityOptionsKey(data) {
      return `${data.id}:${this.getPlatformVideoLinkType(data.id, data.pt)}`;
    },
    getPlatformEntityOptions(data) {
      return this.platformEntityOptions[this.entityOptionsKey(data)] || [];
    },
    platformVideoLinkSearchPlaceholder(data) {
      const type = this.getPlatformVideoLinkType(data.id, data.pt);
      const label = type === VIDEO_LINK_TYPES.SPH_SERIES ? "剧集" : "短剧";
      return `输入${label}名称搜索`;
    },
    platformEntityNoDataText(data) {
      const type = this.getPlatformVideoLinkType(data.id, data.pt);
      const label = type === VIDEO_LINK_TYPES.SPH_SERIES ? "剧集" : "短剧";
      const key = this.entityOptionsKey(data);
      if (this.platformEntityLoading[key]) return "搜索中…";
      if (!this.platformEntitySearched[key]) return `输入${label}名称搜索`;
      return "无匹配结果";
    },
    /**
     * 打开下拉：不做任何请求。
     * 刻意不预热——用户没输入关键词时不该看到加载态，
     * 首开空下拉 + 「输入名称搜索」提示才是正确状态。
     */
    handleEntityDropdownToggle(row, open) {
      if (open) return;
    },
    platformEntityRequestInfo(row) {
      const type = this.getPlatformVideoLinkType(row.id, row.pt);
      const isSeries = type === VIDEO_LINK_TYPES.SPH_SERIES;
      return {
        channel: isSeries ? "sph:list-series" : "sph:list-dramas",
        label: isSeries ? "剧集" : "短剧",
        partition: buildAccountPartitionOf(row, row.pt),
      };
    },
    /**
     * 服务端关键词搜索：输入原样作为 queryString 交给平台接口，
     * 下拉只渲染服务端返回的结果（整体替换，不累加）。
     * 输入为空则清空下拉且不发请求。
     */
    async searchPlatformEntityOptions(row, query) {
      if (!row || !platformSupportsVideoLink(row.pt)) return;
      if (!this.platformVideoLinkHasEntityList(row)) return;
      const key = this.entityOptionsKey(row);
      const keyword = String(query == null ? "" : query).trim();
      if (!keyword) {
        this.clearPlatformEntityOptions(row);
        return;
      }
      // 不拦并发：输入过程中会有多次搜索，靠自增序号丢弃过期结果，
      // 否则慢请求会卡住后续输入（「输入即搜」会变成「打字没反应」）
      const seq = this.nextPlatformEntitySeq(key);
      const { channel, label, partition } = this.platformEntityRequestInfo(row);
      this.$set(this.platformEntityLoading, key, true);
      this.$set(this.platformEntityOptions, key, []);
      try {
        const result = await ipcRenderer.invoke(channel, {
          partition,
          queryString: keyword,
        });
        // 期间用户又改了输入或点了清空：本次结果已过期，丢弃
        if (this.platformEntitySeq[key] !== seq) return;
        if (!result || result.ok !== true) {
          this.$message.warning((result && result.error) || `搜索${label}失败`);
          return;
        }
        this.$set(this.platformEntityOptions, key, result.entities || []);
        this.$set(this.platformEntitySearched, key, true);
      } catch (e) {
        if (this.platformEntitySeq[key] !== seq) return;
        this.$message.error(
          `搜索${label}失败：` + (e && e.message ? e.message : e)
        );
      } finally {
        // 只有仍是最新请求时才收掉 loading
        if (this.platformEntitySeq[key] === seq) {
          this.$set(this.platformEntityLoading, key, false);
        }
      }
    },
    /**
     * 取下一个请求序号（同时作废该 key 上所有在途请求）。
     *
     * 用自增序号而不是关键词做令牌：清空后再输入同一个词时，
     * 关键词会相同、序号不会，过期响应才不会被误认成最新结果。
     *
     * 序号取自**全局单调计数器**（componentSeq），不复用：
     * 若按 key 各自计数，resetPlatformVideoLinks 把 map 清空后计数器会从头开始，
     * 上一次会话遗留的在途响应就可能与新会话撞上同一个号而复活下拉。
     * 全局计数器只增不减，跨会话也不会撞号，故 reset 时无需（也不该）清它。
     */
    nextPlatformEntitySeq(key) {
      this.componentSeq += 1;
      this.$set(this.platformEntitySeq, key, this.componentSeq);
      return this.componentSeq;
    },
    /** 回车：立即触发搜索（不选中；选中只能由用户点选完成） */
    onEntitySearchEnter(row, event) {
      const q = (event && event.target && event.target.value) || "";
      this.searchPlatformEntityOptions(row, q);
    },
    /**
     * 清掉某行的搜索下拉结果与「已搜过」标记。
     * 用于：点 clearable 的 ×、切换挂载类型、以及输入被删空。
     * 必须同时作废在途请求（自增序号），否则清空后旧响应返回会把下拉复活。
     */
    clearPlatformEntityOptions(row) {
      if (!row) return;
      const key = this.entityOptionsKey(row);
      this.nextPlatformEntitySeq(key);
      this.$set(this.platformEntityOptions, key, []);
      this.$set(this.platformEntitySearched, key, false);
      this.$set(this.platformEntityLoading, key, false);
    },
    /**
     * el-select 的 value 变化。
     *
     * @input 有两条来源，必须区分：
     *   1) 用户点选候选项 → 值是剧名，此时**要保留**下拉（便于确认选中的是哪一条）
     *   2) clearable 的 × / 输入被删空 → 值为空，此时**要清掉**下拉，
     *      否则会残留上一次搜索的候选
     * 只按「值为空」判断即可覆盖两种清空路径。
     */
    onEntityValueChange(row, value) {
      const text = String(value == null ? "" : value);
      this.setPlatformVideoLinkValue(row.id, row.pt, text);
      if (!text.trim()) {
        this.clearPlatformEntityOptions(row);
      }
    },
    /**
     * 切换挂载类型时清掉目标类型的缓存，避免沿用上一次（可能是别的账号/别的类型）
     * 的旧列表；短剧与剧集共用同一下拉，不清会串数据。
     */
    clearPlatformEntityCache(row, type) {
      const key = `${row.id}:${type}`;
      // 先自增序号作废在途请求，再清数据；与 clearPlatformEntityOptions 行为一致
      this.nextPlatformEntitySeq(key);
      if (this.platformEntityOptions[key] !== undefined) {
        this.$delete(this.platformEntityOptions, key);
      }
      if (this.platformEntitySearched[key] !== undefined) {
        this.$delete(this.platformEntitySearched, key);
      }
      if (this.platformEntityLoading[key] !== undefined) {
        this.$delete(this.platformEntityLoading, key);
      }
    },
    getPlatformVideoLinkTypeInfo(data) {
      return getVideoLinkTypeCapability(
        data.pt,
        this.getPlatformVideoLinkType(data.id, data.pt)
      );
    },
    platformVideoLinkNeedsValue(data) {
      const info = this.getPlatformVideoLinkTypeInfo(data);
      return Boolean(info && info.inputKind !== "none");
    },
    /** 只有视频号商品使用橱窗接口；抖音 URL / 快手完整商品名独立填写。 */
    platformVideoLinkIsProduct(data) {
      const info = this.getPlatformVideoLinkTypeInfo(data);
      return Boolean(info && info.selectionMode === "product_id");
    },
    platformVideoLinkPlaceholder(data) {
      const info = this.getPlatformVideoLinkTypeInfo(data);
      return (info && info.placeholder) || "请输入编号";
    },
    platformVideoLinkMaxLength(data) {
      const info = this.getPlatformVideoLinkTypeInfo(data);
      return (info && info.maxLength) || 64;
    },
    getPlatformProductOptions(nodeId) {
      return this.platformProductOptions[nodeId] || [];
    },
    async loadPlatformWindowProducts(row, force = false) {
      if (!row || !this.platformVideoLinkIsProduct(row)) return;
      if (
        !force &&
        Array.isArray(this.platformProductOptions[row.id]) &&
        this.platformProductOptions[row.id].length
      ) {
        return;
      }
      if (this.platformProductLoading[row.id]) return;
      const editor = this.editorId;
      const partition = buildAccountPartitionOf(row, row.pt);
      this.$set(this.platformProductLoading, row.id, true);
      try {
        const result = await ipcRenderer.invoke("sph:list-window-products", {
          partition,
        });
        if (editor !== this.editorId) return;
        if (!result || result.ok !== true) {
          this.$message.warning((result && result.error) || "拉取橱窗商品失败");
          this.$set(this.platformProductOptions, row.id, []);
          return;
        }
        this.$set(this.platformProductOptions, row.id, result.products || []);
        if (!(result.products || []).length) {
          this.$message.info("橱窗暂无商品，可手动输入商品编号");
        }
      } catch (e) {
        if (editor !== this.editorId) return;
        this.$message.error(
          "拉取橱窗商品失败：" + (e && e.message ? e.message : e)
        );
      } finally {
        if (editor === this.editorId) this.$set(this.platformProductLoading, row.id, false);
      }
    },
    validatePlatformVideoLinks(platforms) {
      for (const platform of platforms || []) {
        if (!platformSupportsVideoLink(platform.pt)) continue;
        const type = this.getPlatformVideoLinkType(platform.id, platform.pt);
        if (!type || type === "none") continue;
        const checked = validateVideoLinkValue(
          platform.pt,
          type,
          this.getPlatformVideoLinkValue(platform.id),
          { shortTitle: this.getPlatformVideoLinkShortTitle(platform.id) }
        );
        if (!checked.ok) {
          return `${platform.phone} ${platform.pt}：${checked.error}`;
        }
      }
      return "";
    },
    getAllPlatformLeafNodes() {
      const leaves = [];
      (this.treeData || []).forEach((group) => {
        (group.children || []).forEach((child) => {
          if (child && child.url) leaves.push(child);
        });
      });
      return leaves;
    },
    initPlatformStatementsForLeaves(leaves, defaultValue) {
      const next = { ...this.platformStatements };
      leaves.forEach((node) => {
        if (!next[node.id]) {
          next[node.id] = normalizeCreativeStatement(defaultValue);
        }
      });
      this.platformStatements = next;
    },
    applyRepublishPlatformStatements(fallbackValue) {
      const fallback = normalizeCreativeStatement(fallbackValue);
      const next = { ...this.platformStatements };
      this.getAllPlatformLeafNodes().forEach((node) => {
        const rec = this.findRepublishRecord(node.pt, node);
        if (rec && rec.creativeStatement) {
          next[node.id] = normalizeCreativeStatement(rec.creativeStatement);
        } else if (!next[node.id]) {
          next[node.id] = fallback;
        }
      });
      this.platformStatements = next;
    },
    applyRepublishPlatformVideoLinks() {
      const next = { ...this.platformVideoLinks };
      this.getAllPlatformLeafNodes().forEach((node) => {
        const rec = this.findRepublishRecord(node.pt, node);
        const link = resolveVideoLinkOption(node.pt, rec && rec.publishOptions);
        if (link && link.enabled && link.value) {
          next[node.id] = { type: link.type, value: String(link.value), shortTitle: String(link.shortTitle || "") };
        }
      });
      this.platformVideoLinks = next;
    },
    handleCheckAllPlatforms(checked) {
      if (!this.$refs.tree) return;
      const leaves = this.getAllPlatformLeafNodes();
      const keys = checked
        ? uniquePublishAccounts(leaves, this.checkedPlatformNodes).map((node) => node.id)
        : [];
      this.$refs.tree.setCheckedKeys(keys);
      this.initPlatformStatementsForLeaves(leaves);
      this.onTreeCheck();
    },
    onTreeCheck(clicked) {
      if (!this.$refs.tree) return;
      const checked = this.$refs.tree
        .getCheckedNodes(true)
        .filter((n) => n && n.url);
      const checkedLeaves = uniquePublishAccounts(checked, clicked?.children || [clicked]);
      if (checkedLeaves.length !== checked.length) {
        this.$refs.tree.setCheckedKeys(checkedLeaves.map((node) => node.id));
      }
      this.checkedPlatformIds = checkedLeaves.map((n) => n.id);
      this.initPlatformStatementsForLeaves(checkedLeaves);
      const total = uniquePublishAccounts(this.getAllPlatformLeafNodes()).length;
      const count = checkedLeaves.length;
      this.checkAllPlatforms = total > 0 && count === total;
      this.checkAllIndeterminate = count > 0 && count < total;
    },
    /** 筛选只影响树节点展示；完整 treeData 与已勾选账号保持不变。 */
    filterAccountNode(value, data, node) {
      if (
        !String(this.accountSearch || "").trim() &&
        this.accountPlatformFilter === "all" &&
        this.accountStatusFilter === "all"
      ) {
        return true;
      }
      const item =
        data && typeof data === "object" ? data : node?.data || value;
      if (!item || typeof item !== "object") return false;
      if (item.url) return this.matchedAccountIdSet.has(item.id);
      return (item.children || []).some((child) =>
        this.matchedAccountIdSet.has(child.id)
      );
    },
    applyAccountFilters() {
      const tree = this.$refs.tree;
      if (!tree || !this.platformVisible || typeof tree.filter !== "function") {
        return;
      }
      tree.filter(this.accountFilterSignature);
    },
    getPlatformPublishModeLabel(row) {
      const effectiveMode = resolveEffectivePublishMode(false, row);
      if (effectiveMode.publishToDraft) {
        return row.defaultPublishToDraft ? "默认存草稿" : "存草稿";
      }
      if (!this.scheduledPublish) return "立即发布";
      if (!this.publishAt) return "定时待设置";
      const schedule = this.scheduleForPlatform(row, false);
      if (!schedule.ok) return "定时待完善";
      return schedule.mode === "native" ? "平台定时" : "软件定时";
    },
    getPlatformAttrSummary(row) {
      const type = this.getPlatformVideoLinkType(row.id, row.pt);
      if (!type || type === VIDEO_LINK_TYPES.NONE) return "不挂载";
      const option = this.getPlatformVideoLinkOptions(row.pt).find(
        (item) => item.type === type
      );
      const info = this.getPlatformVideoLinkTypeInfo(row);
      const complete =
        Boolean(this.getPlatformVideoLinkValue(row.id).trim()) &&
        (!info?.requiresShortTitle ||
          Boolean(this.getPlatformVideoLinkShortTitle(row.id).trim()));
      const label = option?.label || type;
      return info && info.inputKind !== "none"
        ? `${label} · ${complete ? "已填写" : "待填写"}`
        : label;
    },
    toggleAttrRow(id) {
      this.expandedAttrIds = this.expandedAttrIds.includes(id)
        ? this.expandedAttrIds.filter((item) => item !== id)
        : [...this.expandedAttrIds, id];
    },
    isAttrExpanded(id) {
      return this.expandedAttrIds.includes(id);
    },
    isPlatformNodeChecked(id) {
      return this.checkedPlatformIds.includes(id);
    },
    getPlatformStatement(id) {
      return normalizeCreativeStatement(
        this.platformStatements[id] || CREATIVE_STATEMENT_DEFAULT
      );
    },
    setPlatformStatement(id, value) {
      this.$set(this.platformStatements, id, normalizeCreativeStatement(value));
    },
    getStatementOptionsForNode(data) {
      return getCreativeStatementOptionsForPlatform(data.pt);
    },
    getStatementOptionPlatformLabel(opt, pt) {
      const key = getCreativeStatementPlatformKey(pt);
      if (key && opt.platformLabels && opt.platformLabels[key]) {
        return opt.platformLabels[key];
      }
      return opt.label;
    },
    getPlatformStatementDisplay(data) {
      return getCreativeStatementShortLabel(
        this.getPlatformStatement(data.id),
        data.pt
      );
    },
    applyBatchCreativeStatement(options = {}) {
      const { silent = false } = options;
      const batchValue = normalizeCreativeStatement(
        this.batchCreativeStatement
      );
      const targets = this.checkedPlatformNodes.filter((node) =>
        platformSupportsCreativeStatement(node.pt)
      );
      if (targets.length === 0) {
        if (!silent)
          this.$message.warning("已勾选账号中没有支持创作声明的平台");
        return;
      }
      const next = { ...this.platformStatements };
      let applied = 0;
      let fallback = 0;
      targets.forEach((node) => {
        const opts = getCreativeStatementOptionsForPlatform(node.pt);
        const matched = opts.find((opt) => opt.value === batchValue);
        if (matched) {
          next[node.id] = matched.value;
          applied += 1;
        } else {
          // 当前批量值在该平台没有对应选项时，回退到「无标注」，
          // 保证每个支持声明的子账号都有一个明确的声明值，不会留空。
          next[node.id] = CREATIVE_STATEMENT_DEFAULT;
          fallback += 1;
        }
      });
      this.platformStatements = next;
      if (applied === 0 && fallback === 0) {
        if (!silent) this.$message.warning("当前批量声明不适用于已勾选平台");
        return;
      }
      if (!silent) {
        if (fallback > 0) {
          this.$message.success(
            `已为 ${applied} 个账号设置创作声明，${fallback} 个不支持已回退为「无标注」`
          );
        } else {
          this.$message.success(`已为 ${applied} 个账号设置创作声明`);
        }
      }
    },
    isVideohaoPlatform(platform) {
      return String((platform && platform.pt) || "").includes("视频号");
    },
    validatePublishAt() {
      if (!this.scheduledPublish) return "";
      const value = String(this.publishAt || "").trim();
      if (!value) return "请选择定时发布时间";
      const dt = moment(value, "YYYY-MM-DD HH:mm:ss", true);
      if (!dt.isValid()) return "定时发布时间格式应为 YYYY-MM-DD HH:mm:ss";
      if (!dt.isAfter(moment())) return "定时发布时间必须是未来时间";
      return "";
    },
    scheduleForPlatform(platform, isDraftMode) {
      return resolveVideoSchedule({
        platform: platform.pt,
        publishAt: this.scheduledPublish ? this.publishAt : null,
        preferNativeSchedule: this.scheduledPublish && this.preferNativeSchedule,
        draft: resolveEffectivePublishMode(isDraftMode, platform).publishToDraft,
      });
    },
    validatePlatformSchedules(platforms, isDraftMode) {
      for (const platform of platforms) {
        const schedule = this.scheduleForPlatform(platform, isDraftMode);
        if (!schedule.ok) return schedule.error;
      }
      return "";
    },
    validateVideohaoBt2(value) {
      return validateVideohaoBt2Value(value);
    },
    validatePlatformTitles(platforms, title) {
      for (const p of platforms || []) {
        const res = validatePlatformTitle(p && p.pt, title);
        if (!res.ok) return res.error;
      }
      return "";
    },
    warnBt2SpecialPunctuation() {
      this.$message.warning("概括短标题不能包含特殊标点符号");
    },
    onBt2Input(value) {
      const nextValue = sanitizeVideohaoBt2Input(value);
      if (nextValue === value) return;
      this.form.shortTitle = nextValue;
      this.warnBt2SpecialPunctuation();
    },
    onBt2Keydown(e) {
      if (isBt2SelectAllShortcut(e)) {
        const target = e.target;
        if (target && typeof target.select === "function") {
          e.preventDefault();
          e.stopPropagation();
          target.select();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = String(e.key || "");
      if (key.length !== 1 || isVideohaoBt2AllowedChar(key)) return;
      e.preventDefault();
      e.stopPropagation();
      this.warnBt2SpecialPunctuation();
    },

    onMetaNext() {
      if (!this.metaVisible || this.choosingFile) return;
      if (!this.localFilePath) {
        this.$message.warning("请先点击选择或拖入视频文件");
        this.focusStep("filePicker");
        return;
      }
      if (!this.form.bt1 || !this.form.bt1.trim()) {
        this.$message.warning("请填写标题");
        this.focusStep("videoTitle");
        return;
      }
      const nextBt2 = sanitizeVideohaoBt2Input(this.form.shortTitle);
      if (nextBt2 !== this.form.shortTitle) {
        this.form.shortTitle = nextBt2;
        this.platformExtraVisible = true;
        this.warnBt2SpecialPunctuation();
        this.focusStep("bt2Input");
        return;
      }
      this.showAccounts();
    },
    showAccounts() {
      if (!this.treeData.length) this.loadAccounts();
      this.initPlatformStatementsForLeaves(this.getAllPlatformLeafNodes());
      this.dirPublishVisible = false;
      this.metaVisible = false;
      this.platformVisible = true;
      const editor = this.editorId;
      this.$nextTick(() => {
        if (editor !== this.editorId || !this.platformVisible) return;
        this.applyAccountFilters();
        this.$refs.tree?.setCheckedKeys(this.checkedPlatformIds);
        this.onTreeCheck();
      });
    },
    goBackToMeta() {
      if (this.publishing) return;
      this.platformVisible = false;
      this.attrsVisible = false;
      if (this.dirBatchFiles.length) {
        this.dirPublishVisible = true;
        this.dirBatchFiles = [];
      } else {
        this.metaVisible = true;
      }
    },
    onPlatformNext() {
      if (!this.platformVisible || this.publishing) return;
      const platforms = this.checkedPlatformNodes;
      if (!platforms.length) {
        this.$message.warning("请至少选择一个平台");
        return;
      }
      if (!this.dirBatchFiles.length) {
        const publishAtError = this.validatePublishAt();
        if (publishAtError) {
          this.$message.warning(publishAtError);
          this.$nextTick(() => this.$refs.publishAtInput?.focus?.());
          return;
        }
      }
      const targetIds = new Set(platforms.map((node) => node.id));
      const expanded = new Set(
        this.expandedAttrIds.filter((id) => targetIds.has(id))
      );
      platforms.forEach((node) => {
        if (
          platformSupportsVideoLink(node.pt) &&
          this.getPlatformVideoLinkType(node.id, node.pt) !==
            VIDEO_LINK_TYPES.NONE
        ) {
          expanded.add(node.id);
        }
      });
      this.expandedAttrIds = [...expanded];
      // 先打开第 3 步，再关第 2 步，避免 platform close 误触发 resetState
      this.attrsVisible = true;
      this.platformVisible = false;
      const editor = this.editorId;
      this.$nextTick(() => {
        if (editor !== this.editorId || !this.attrsVisible) return;
        platforms
          .filter((node) => platformSupportsVideoLink(node.pt))
          .forEach((node) => {
            if (this.getPlatformVideoLinkType(node.id, node.pt) === "product") {
              this.loadPlatformWindowProducts(node);
            }
            // 短剧/剧集不预取：初始下拉为空，等用户输入回车再搜索
          });
      });
    },
    goBackToPlatform() {
      if (this.publishing) return;
      this.platformVisible = true;
      this.attrsVisible = false;
    },

    handleStepClose() {
      // 每个步骤共用同一编辑状态，仅在最后一个对话框关闭时释放。
      if (this.editorVisible) return;
      this.resetState();
      const trigger = this._returnFocus;
      this._returnFocus = null;
      this.$nextTick(() => {
        if (!this.editorVisible && trigger?.isConnected) trigger.focus();
      });
    },

    resetState(filePath = "", fields = {}) {
      this.editorId++;
      clearTimeout(this._loginRefresh);
      this.choosingFile = false;
      this.metaVisible = false;
      this.platformVisible = false;
      this.attrsVisible = false;
      this.dirPublishVisible = false;
      this.setLocalVideo(filePath);
      this.form = videoForm(filePath, fields);
      this.platformExtraVisible = Boolean(
        this.form.shortTitle || this.form.horizontalCoverPath
      );
      this.accountSearch = "";
      this.accountPlatformFilter = "all";
      this.accountStatusFilter = "all";
      this.expandedAttrIds = [];
      this.bqTags = normalizeVideoTags(fields.tags || fields.bq);
      this.bqComposing = false;
      this.treeData = [];
      this.resetPlatformStatementState();
      this.resetPlatformVideoLinks();
      this.thisShow = false;
      this.closeWindow = true;
      this.scheduledPublish = false;
      this.preferNativeSchedule = false;
      this.publishAt = "";
      this.republishContext = null;
      this.republishTextOtherName = "";
      this.dirPath = "";
      this.dirXlsxRows = [];
      this.dirXlsxError = "";
      this.dirChecking = false;
      this.dirChecks = [];
      this.dirBatchFiles = [];
      this.dirSubmittedTaskKeys = [];
    },

    loadAccounts() {
      try {
        const raw = localStorage.getItem("accountTree");
        const parsed = raw ? JSON.parse(raw) : {};
        this.treeData = this.formatAccountTree(parsed);
      } catch (e) {
        this.treeData = [];
        console.error("账号树加载失败", e);
      }
    },

    formatAccountTree(rawTree) {
      return Object.keys(rawTree).map((phone) => {
        const node = rawTree[phone];
        return {
          id: phone,
          title: phone,
          children: (node.children || []).map((child) => ({
            id: child.meta.id,
            pt: child.meta.pt,
            // phone 保留完整记录值；分组/账号名/登录主键按新分组模型透传
            phone: child.meta.phone,
            group: recordGroupOf(child.meta),
            accountName: recordAccountNameOf(child.meta),
            accountKey: recordAccountKeyOf(child.meta),
            partition: buildAccountPartitionOf(child.meta, child.meta.pt),
            date: child.meta.date,
            url: child.meta.url,
            // 透传账号"默认发布到草稿"设置，让 resolveEffectivePublishMode 能识别
            defaultPublishToDraft: Boolean(child.meta.defaultPublishToDraft),
            // 透传"使用真实浏览器"设置，让 puppeteerFile 走本地 Chrome 自动化
            useRealBrowser: Boolean(child.meta.useRealBrowser),
            proxyDisplay: getAccountProxyDisplay(child.meta.proxy),
            proxyEnabled: isAccountProxyEnabled(child.meta.proxy),
            loggedIn: (() => {
              const name = accountLoginFlagNameOf(child.meta, child.meta.pt);
              if (isAccountLoginFlagSet(name)) return true;
              const cookies = document.cookie.split(";");
              for (const c of cookies) {
                const [key, value] = c.trim().split("=");
                if (key == name && value == "true") return true;
              }
              return false;
            })(),
          })),
        };
      });
    },

    verifyLogin(parent) {
      const children = parent.children || [];
      children.forEach((child) => {
        this.checkLoginStatus(child);
      });
    },

    checkLoginStatus(i) {
      const taskId = Date.now() + Math.random();
      const partition = buildAccountPartitionOf(i, i.pt);
      ipcRenderer.send("getCookie", {
        taskId,
        partition,
        url: i.url,
        pt: i.pt,
        name: accountLoginFlagNameOf(i, i.pt),
      });
      this.taskHandlers.set(taskId, (data) => {
        const flagName = data.flagName || accountLoginFlagNameOf(i, i.pt);
        if (data.success) {
          if (data.result) {
            setAccountLoginFlag(flagName, data.loginExpiresAtMs);
            try {
              document.cookie = data.result;
            } catch (e) {
              /* file:// 打包页面对 document.cookie 限制严格，已用 localStorage */
            }
          } else {
            clearAccountLoginFlag(flagName);
          }
        } else {
          clearAccountLoginFlag(flagName);
          console.error(
            `[${recordAccountKeyOf(i)}${i.pt}] 登录状态失败:`,
            data.error
          );
        }
        this.refreshAccountLoginFlags();
      });
    },

    refreshAccountLoginFlags() {
      // 只更新登录标识，替换树数据会清空正在编辑的账号勾选。
      for (const account of this.getAllPlatformLeafNodes()) {
        const flagName = accountLoginFlagNameOf(account, account.pt);
        account.loggedIn = isAccountLoginFlagSet(flagName) ||
          document.cookie.split(";").some((item) => item.trim() === `${flagName}=true`);
      }
      this.applyAccountFilters();
    },

    async reLogin(item) {
      const editor = this.editorId;
      const partition = buildAccountPartitionOf(item, item.pt);
      try {
        const result = await openLoginWindow({ ...item, partition });
        if (result && result.ok === false) {
          this.$message.error(result.message || "打开登录窗口失败");
        } else if (result && result.reused) {
          this.$message.info("已切换到已打开的登录窗口");
        }
      } catch (e) {
        this.$message.error(
          "打开登录窗口失败：" + (e && e.message ? e.message : e)
        );
      }
      if (editor !== this.editorId) return;
      clearTimeout(this._loginRefresh);
      this._loginRefresh = setTimeout(this.refreshAccountLoginFlags, 2000);
    },

    retainFailedAccounts(accounts) {
      const failed = uniquePublishAccounts(accounts);
      const ids = failed.map((account) => account.id);
      this.checkedPlatformIds = ids;
      this.$refs.tree?.setCheckedKeys(ids);
      this.onTreeCheck();
      this.$emit("published");
    },

    async handleBatchPublish() {
      return this.submitBatchPublish("publish");
    },

    async handleBatchPublishToDraft() {
      return this.submitBatchPublish("draft");
    },

    async submitBatchPublish(mode = "publish") {
      if (this.publishing || !this.attrsVisible) return;
      this.publishing = true;
      try {
        return await this.doSubmitBatchPublish(mode);
      } finally {
        this.publishing = false;
      }
    },

    async doSubmitBatchPublish(mode = "publish") {
      const isDraftMode = mode === "draft";
      // Directory batch mode
      if (this.dirBatchFiles && this.dirBatchFiles.length > 0) {
        return this.submitDirBatchPublish(mode);
      }
      if (!this.localFilePath) {
        this.$message.warning("未选择视频文件");
        return;
      }
      const checked = this.$refs.tree.getCheckedNodes(true);
      const platforms = uniquePublishAccounts(checked.filter((item) => item.url));
      if (platforms.length === 0) {
        this.$message.warning("请至少选择一个平台");
        return;
      }
      const linkError = this.validatePlatformVideoLinks(platforms);
      if (linkError) {
        this.$message.warning(linkError);
        return;
      }
      if (
        isDraftMode &&
        platforms.some((p) => String(p.pt || "").includes("头条"))
      ) {
        this.$message.warning("暂无头条草稿");
        return;
      }
      if (isDraftMode && this.scheduledPublish) {
        this.$message.warning("发布到草稿不支持定时发布，请关闭定时发布后再试");
        return;
      }
      const titleError = this.validatePlatformTitles(platforms, this.form.bt1);
      if (titleError) {
        this.$message.warning(titleError);
        return;
      }
      const hasVideohao = platforms.some(this.isVideohaoPlatform);
      if (hasVideohao && this.form.shortTitle && this.form.shortTitle.trim()) {
        // 仅当用户填写了短标题时才校验规则（6～16 字、无特殊标点）
        const bt2Error = this.validateVideohaoBt2(this.form.shortTitle);
        if (bt2Error) {
          this.$message.warning(bt2Error);
          return;
        }
      }
      if (!isDraftMode) {
        const publishAtError = this.validatePublishAt();
        if (publishAtError) {
          this.$message.warning(publishAtError);
          return;
        }
      }
      const coverError = this.validateCoverPath(
        this.form.coverPath,
        platforms.map((p) => p.pt)
      );
      if (coverError) {
        this.$message.error(coverError);
        return;
      }
      const hCoverError = this.validateCoverPath(
        this.form.horizontalCoverPath,
        []
      );
      if (hCoverError) {
        this.$message.error(hCoverError);
        return;
      }
      const baseVideo = this.buildVideoPayload();
      const selectedFile = fileBaseName(this.localFilePath);
      const currentDate = moment().format("YYYY-MM-DD");
      const scheduleError = this.validatePlatformSchedules(platforms, isDraftMode);
      if (scheduleError) return this.$message.warning(scheduleError);
      let submitted = 0;
      let draftSubmitted = 0;
      let scheduledSubmitted = 0;
      const failedAccounts = [];

      platforms.sort((a, b) => {
        if (a.pt.includes("视频号")) return -1;
        if (b.pt.includes("视频号")) return 1;
        return 0;
      });

      for (const p of platforms) {
        const partition = buildAccountPartitionOf(p, p.pt);
        const shouldShow = this.thisShow;
        const shouldCloseWindowAfterPublish = shouldShow
          ? this.closeWindow
          : true;
        const video = this.buildPlatformVideoPayload(p, baseVideo);
        const effectiveMode = resolveEffectivePublishMode(isDraftMode, p);
        const schedule = this.scheduleForPlatform(p, isDraftMode);
        const publishPayload = applyXhsConservativePublishOptions({
          ...p,
          ...video,
          ...schedule.fields,
          textOtherName: video.data.textOtherName,
          selectedFile,
          publishMode: effectiveMode.publishMode,
          publishToDraft: effectiveMode.publishToDraft,
          url: this.ptConfig[p.pt].upload,
          show: shouldShow,
          closeWindowAfterPublish: shouldCloseWindowAfterPublish,
          useragent: this.ptConfig[p.pt].useragent,
          partition,
          filePath: this.localFilePath,
          date: currentDate,
        });
        const record = buildVideoPublishRecord(publishPayload, currentDate);
        const previous = schedule.mode === "local"
          ? null
          : this.findRepublishRecord(p.pt, p);
        const accepted = await submitPublishTask({
          record,
          previous,
          payload: publishPayload,
        }, dataRequest, ipcRenderer);
        if (!accepted) {
          failedAccounts.push(p);
          continue;
        }
        submitted++;
        if (schedule.mode === "local") {
          scheduledSubmitted++;
          continue;
        }
        if (isXhsPlatform(p.pt)) {
          await sleep(getXhsPlatformStaggerDelayMs());
        } else if (p.pt === "视频号") {
          await sleep(4000);
        }
        if (effectiveMode.publishToDraft) draftSubmitted++;
      }

      if (scheduledSubmitted) {
        ipcRenderer.send("scheduledPublish:refresh");
      }
      if (failedAccounts.length) {
        this.retainFailedAccounts(failedAccounts);
        this.$message.error(
          `已提交 ${submitted} 个平台任务，另有 ${failedAccounts.length} 个未确认。请核对发布历史后重试`
        );
        return;
      }
      if (submitted === 0) {
        this.$message.warning("没有提交新的发布任务");
        return;
      }
      let successMessage = `已提交 ${submitted} 个平台发布`;
      if (draftSubmitted === submitted) {
        successMessage = `已提交 ${submitted} 个平台保存草稿`;
      } else if (scheduledSubmitted === submitted) {
        successMessage = `已创建 ${submitted} 个平台定时发布任务`;
      }
      this.$message.success(successMessage);
      this.attrsVisible = false;
      this.platformVisible = false;
      this.$emit("published");
    },

    openDirectory() {
      if (this.publishing) return;
      this.startEditor();
      this.dirPublishVisible = true;
    },

    async chooseBatchDir() {
      const result = await this.chooseFile("dialog:openBatchDir");
      if (!result || !this.dirPublishVisible) return;
      this.dirPath = result;
      await this.checkDirectory();
    },

    async chooseBatchXlsx() {
      const result = await this.chooseFile("dialog:openBatchXlsx");
      if (!result || !this.dirPublishVisible) return;
      if (result.error) {
        this.dirXlsxError = "xlsx 解析失败：" + result.error;
        this.dirXlsxRows = [];
        this.dirChecks = [];
        return;
      }
      this.dirXlsxError = "";
      this.dirXlsxRows = result;
      await this.checkDirectory();
    },

    async downloadBatchTemplate() {
      const result = await this.chooseFile("dialog:downloadBatchTemplate");
      if (!result) return;
      if (result.ok) {
        this.$message.success("模板已下载到 " + result.path);
      } else {
        this.$message.error("模板下载失败：" + (result.error || "未知错误"));
      }
    },

    async checkDirectory() {
      if (!this.dirPath || !this.dirXlsxRows.length || this.dirChecking) return false;
      const editor = this.editorId;
      this.dirChecking = true;
      this.dirChecks = [];
      this.dirXlsxError = "";
      try {
        // 按声明行匹配，允许同一视频在不同行使用不同封面。
        const response = await ipcRenderer.invoke("resolveBatchFiles", {
          dirPath: this.dirPath,
          fileNames: this.dirXlsxRows.map((row) => row.fileName),
          coverPaths: this.dirXlsxRows.map((row) => row.coverPath),
        });
        if (editor !== this.editorId || !this.dirPublishVisible) return false;
        if (!response?.ok || response.results?.length !== this.dirXlsxRows.length) {
          throw new Error(response?.error || "文件校验结果不完整，请重试");
        }
        this.dirChecks = response.results;
        return true;
      } catch (error) {
        if (editor === this.editorId) this.dirXlsxError = `校验失败：${error.message}`;
        return false;
      } finally {
        if (editor === this.editorId) this.dirChecking = false;
      }
    },

    async onDirPublishNext() {
      if (!this.dirPublishVisible || this.dirChecking || this.choosingFile) return;
      if (!this.dirPath) {
        this.$message.warning("请先选择目录");
        return;
      }
      if (!this.dirXlsxRows.length) {
        this.$message.warning("请先选择声明文件");
        return;
      }
      const publishAtError = this.validatePublishAt();
      if (publishAtError) {
        this.$message.warning(publishAtError);
        return;
      }
      // 再检查一次，覆盖预览后在资源管理器中修正、移动或删除文件的情况。
      if (!(await this.checkDirectory())) return;
      const invalid = this.dirPreviewRows.find((row) => row.fileError);
      if (invalid) {
        this.$message.error(`${invalid.fileName}：${invalid.fileError}`);
        return;
      }
      this.dirBatchFiles = this.dirPreviewRows.map((row) => ({
        ...row,
        fileName: row.matchedFileName || row.fileName,
      }));
      this.showAccounts();
    },

    async submitDirBatchPublish(mode = "publish") {
      const isDraftMode = mode === "draft";
      const checked = this.$refs.tree.getCheckedNodes(true);
      const platforms = uniquePublishAccounts(checked.filter((item) => item.url));
      if (platforms.length === 0) {
        this.$message.warning("请至少选择一个平台");
        return;
      }
      // 目录批量尚未传递账号级挂车参数，显式阻断，不能静默丢弃后裸发。
      if (platforms.some((row) =>
        /抖音|快手/.test(String(row.pt || "")) &&
        this.getPlatformVideoLinkType(row.id, row.pt) !== "none"
      )) {
        this.$message.warning("目录批量暂不支持抖音/快手商品挂载，请改用单视频发布，或明确选择「无」后重试");
        return;
      }
      if (
        isDraftMode &&
        platforms.some((p) => String(p.pt || "").includes("头条"))
      ) {
        this.$message.warning("暂无头条草稿");
        return;
      }
      if (isDraftMode && this.scheduledPublish) {
        this.$message.warning("发布到草稿不支持定时发布，请关闭定时发布后再试");
        return;
      }
      const hasVideohao = platforms.some(this.isVideohaoPlatform);
      if (hasVideohao) {
        const badCoverRow = this.dirBatchFiles.find(
          (r) => r.coverResolved && !/\.(jpe?g|png)$/i.test(r.coverResolved)
        );
        if (badCoverRow) {
          this.$message.error(
            `视频号封面仅支持 jpg/png 格式（文件 ${badCoverRow.fileName}）: ${badCoverRow.coverResolved}`
          );
          return;
        }
      }

      for (const fileRow of this.dirBatchFiles) {
        const stem = fileRow.fileName.replace(/\.[^/.]+$/, "");
        const rowTitle = (fileRow.title || stem).trim();
        const rowTitleError = this.validatePlatformTitles(platforms, rowTitle);
        if (rowTitleError) {
          this.$message.warning(`文件 ${fileRow.fileName}: ${rowTitleError}`);
          return;
        }
      }

      const currentDate = moment().format("YYYY-MM-DD");
      const scheduleError = this.validatePlatformSchedules(platforms, isDraftMode);
      if (scheduleError) return this.$message.warning(scheduleError);

      const path = require("path");
      let submitted = 0;
      let draftSubmitted = 0;
      let scheduledSubmitted = 0;
      let failedCount = 0;
      const failedAccounts = [];

      for (const [rowIndex, fileRow] of this.dirBatchFiles.entries()) {
        // 优先使用 onDirPublishNext 里 IPC 解析好的真实路径（已做存在性 + 后缀补全）。
        // 兜底：老入口或刷新后 resolvedPath 丢失时，回退到 dirPath + fileName 拼接。
        const filePath =
          fileRow.resolvedPath || path.join(this.dirPath, fileRow.fileName);
        const stem = fileRow.fileName.replace(/\.[^/.]+$/, "");
        const bt1 = (fileRow.title || stem).trim();
        const description = String(fileRow.description || "").trim();
        const shortTitle = String(fileRow.shortTitle || "").trim();
        // tags: comma-separated -> space-separated with # prefix for hashtag platforms
        const rawTags = String(fileRow.tags || "").trim();
        const tagList = rawTags
          ? rawTags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
          : [];
        const bookName = bt1;
        const selectedFile = fileRow.fileName;
        const textOtherName = stem;

        // 视频号短标题非必填；仅校验 xlsx 中显式填写的值。
        const bt2FilledForVideohao = (() => {
          if (!hasVideohao || !shortTitle) return "";
          const bt2Error = this.validateVideohaoBt2(shortTitle);
          if (bt2Error) {
            console.warn(
              `文件 ${fileRow.fileName}: ${bt2Error}，将跳过视频号短标题`
            );
            return "";
          }
          return shortTitle;
        })();

        platforms.sort((a, b) => {
          if (a.pt.includes("视频号")) return -1;
          if (b.pt.includes("视频号")) return 1;
          return 0;
        });

        for (const p of platforms) {
          const partition = buildAccountPartitionOf(p, p.pt);
          const taskKey = JSON.stringify([p.pt, partition, rowIndex, filePath]);
          if (this.dirSubmittedTaskKeys.includes(taskKey)) continue;
          const shouldShow = this.thisShow;
          const shouldCloseWindowAfterPublish = shouldShow
            ? this.closeWindow
            : true;
          const creativeStatement = this.getPlatformStatement(p.id);
          const effectiveMode = resolveEffectivePublishMode(isDraftMode, p);
          const schedule = this.scheduleForPlatform(p, isDraftMode);

          // Format bq for this platform
          const hashtagPlatforms = new Set(["视频号", "抖音", "快手"]);
          let bq;
          if (hashtagPlatforms.has(p.pt)) {
            bq = tagList
              .map((t) => (t.startsWith("#") ? t : "#" + t))
              .join(" ");
          } else {
            bq = tagList.map((t) => t.replace(/^#/, "")).join(" ");
          }
          const metadata = normalizeVideoMetadata(
            {
              title: bt1,
              description,
              shortTitle: bt2FilledForVideohao,
              tags: tagList,
            },
            p.pt
          );

          const publishPayload = applyXhsConservativePublishOptions({
            ...p,
            ...schedule.fields,
            bookName,
            textType: "local",
            data: {
              textOtherName,
              title: metadata.title,
              description: metadata.description,
              shortTitle: metadata.shortTitle,
              tags: metadata.tags,
              ...metadata.legacy,
              bq,
              creativeStatement,
              coverPath: fileRow.coverResolved || "",
              noDownload: this.form.noDownload === true,
              collection: String(this.form.collection || "").trim(),
            },
            textOtherName,
            selectedFile,
            publishMode: effectiveMode.publishMode,
            publishToDraft: effectiveMode.publishToDraft,
            url: this.ptConfig[p.pt].upload,
            show: shouldShow,
            closeWindowAfterPublish: shouldCloseWindowAfterPublish,
            useragent: this.ptConfig[p.pt].useragent,
            partition,
            filePath,
            date: currentDate,
          });
          const record = buildVideoPublishRecord(publishPayload, currentDate);
          const accepted = await submitPublishTask({
            record,
            payload: publishPayload,
          }, dataRequest, ipcRenderer);
          if (!accepted) {
            failedAccounts.push(p);
            failedCount++;
            continue;
          }
          this.dirSubmittedTaskKeys.push(taskKey);
          submitted++;
          if (schedule.mode === "local") {
            scheduledSubmitted++;
            continue;
          }
          if (isXhsPlatform(p.pt)) {
            await sleep(getXhsPlatformStaggerDelayMs());
          } else if (p.pt === "视频号") {
            await sleep(4000);
          }
          if (effectiveMode.publishToDraft) draftSubmitted++;
        }
      }

      if (scheduledSubmitted) {
        ipcRenderer.send("scheduledPublish:refresh");
      }
      if (failedCount) {
        this.retainFailedAccounts(failedAccounts);
        this.$message.error(
          `已提交 ${submitted} 个目录任务，另有 ${failedCount} 个未确认。请核对发布历史后重试`
        );
        return;
      }

      if (submitted === 0) {
        this.$message.warning("没有提交新的发布任务");
        return;
      }
      let successMessage = `已提交 ${submitted} 个目录批量发布任务`;
      if (draftSubmitted === submitted) {
        successMessage = `已提交 ${submitted} 个目录批量保存草稿任务`;
      } else if (scheduledSubmitted === submitted) {
        successMessage = `已创建 ${submitted} 个目录批量定时发布任务`;
      }
      this.$message.success(successMessage);
      this.attrsVisible = false;
      this.platformVisible = false;
      this.dirBatchFiles = [];
      this.dirSubmittedTaskKeys = [];
      this.dirPath = "";
      this.dirXlsxRows = [];
      this.$emit("published");
    },
  },
};
</script>

<style src="./publishDialog.css"></style>
<style scoped>
.ai-field-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.ai-field-row > :first-child {
  flex: 1;
  min-width: 0;
}
.publish-wizard-dialog :deep(.el-dialog) {
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--card);
}
.publish-wizard-dialog :deep(.el-dialog__header) {
  padding: 16px 24px 14px;
  border-bottom: 1px solid var(--line);
}
.publish-wizard-dialog :deep(.el-dialog__title) {
  display: block;
  width: 100%;
  color: var(--text);
  font-size: inherit;
  line-height: 1.4;
}
.publish-wizard-dialog :deep(.el-dialog__headerbtn) {
  top: 18px;
  right: 20px;
}
.publish-wizard-dialog :deep(.el-dialog__body) {
  padding: 16px 22px 18px;
  overscroll-behavior: contain;
}
.publish-wizard-dialog :deep(.el-dialog__footer) {
  padding: 13px 22px;
}
.publish-card {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-soft);
}
.publish-panel-heading {
  margin-bottom: 14px;
}
.publish-panel-heading h3 {
  margin: 0;
  color: var(--text);
  font-size: 15px;
  line-height: 1.4;
}
.publish-panel-heading p {
  margin: 4px 0 0;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.5;
}
.publish-form-section-title {
  margin-bottom: 14px;
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
}
.field-hint {
  margin-top: 4px;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.5;
}
.field-hint.is-error {
  color: var(--err);
}
.editor-step-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(280px, 0.8fr);
  gap: 16px;
  align-items: start;
}
.meta-form {
  grid-column: 1;
  grid-row: 1;
  min-width: 0;
  margin-bottom: 0;
  padding: 18px 18px 4px;
}
.publish-preview-panel {
  position: sticky;
  top: 0;
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
  padding: 16px;
}
.file-field-row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  margin-bottom: 14px;
}
.file-thumb {
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 9;
  padding: 0;
  border: 1px dashed var(--line);
  border-radius: var(--radius-md);
  background: var(--bg);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.file-thumb:hover,
.file-thumb:focus-visible {
  border-color: var(--acc);
  outline-color: var(--acc);
}
.file-thumb i {
  font-size: 44px;
  color: var(--text-2);
}
.file-thumb-image {
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
.file-meta {
  min-width: 0;
}
.file-name {
  font-size: 14px;
  color: var(--text);
  overflow-wrap: anywhere;
}
.file-name strong {
  color: var(--text-2);
  font-weight: 500;
}
.file-tip {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-2);
}
.file-actions {
  margin-top: 4px;
}
.file-actions .el-button {
  padding: 0;
  margin-right: 12px;
}
.preview-status-list {
  margin: 0;
  border-top: 1px solid var(--line);
}
.preview-status-list > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
}
.preview-status-list > div + div {
  border-top: 1px solid var(--line);
}
.preview-status-list dt {
  flex: none;
  color: var(--text-2);
  font-size: 12px;
}
.preview-status-list dd {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 12px;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.preview-status-list dd.is-error {
  color: var(--err);
}
.cover-field-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.cover-name {
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-2);
  overflow-wrap: anywhere;
}
.platform-extra-section {
  margin-top: 2px;
  padding-top: 6px;
  border-top: 1px solid var(--line);
}
.platform-extra-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 8px 0;
  border: 0;
  background: transparent;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
.platform-extra-toggle > span {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.platform-extra-toggle strong {
  font-size: 13px;
}
.platform-extra-toggle small,
.platform-extra-toggle i {
  color: var(--text-2);
  font-size: 12px;
}
.platform-extra-toggle:hover strong,
.platform-extra-toggle:focus-visible {
  color: var(--acc);
  outline-color: var(--acc);
}
.platform-extra-body {
  padding-top: 6px;
}
.platform-extra-body :deep(.el-form-item:last-child) {
  margin-bottom: 8px;
}
.directory-row {
  margin-bottom: 16px;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.bt2-tip {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-2);
}
.video-form {
  min-width: 0;
  margin-bottom: 0;
}
.account-step-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 304px);
  gap: 16px;
  align-items: start;
}
.account-step-focus:focus,
.confirm-step-focus:focus {
  outline: none;
}
.account-panel {
  --account-columns: minmax(0, 1.65fr) minmax(96px, 0.72fr) minmax(124px, 0.86fr)
    minmax(96px, 0.72fr);
  grid-column: 1;
  grid-row: 1;
  min-width: 0;
  padding: 16px;
}
.publish-option-panel {
  grid-column: 2;
  grid-row: 1;
  padding: 16px;
}
.publish-option-panel :deep(.el-form-item) {
  margin-bottom: 14px;
}
.publish-option-panel :deep(.el-form-item:last-child) {
  margin-bottom: 0;
}
.publish-option-panel :deep(.el-form-item__label) {
  padding-bottom: 4px;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.5;
}
.native-schedule-check {
  margin-left: 12px;
}
.schedule-readonly {
  margin-bottom: 14px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg);
}
.schedule-readonly span,
.schedule-readonly strong {
  display: block;
}
.schedule-readonly span {
  color: var(--text-2);
  font-size: 12px;
}
.schedule-readonly strong {
  margin-top: 3px;
  color: var(--text);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.schedule-readonly p {
  margin: 6px 0 0;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.5;
}
.account-filter-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.account-search-input {
  flex: 1 1 180px;
  min-width: 140px;
}
.account-filter-select {
  width: 112px;
}
.account-result-count {
  margin-left: auto;
  color: var(--text-2);
  font-size: 12px;
  white-space: nowrap;
}
.platform-tree-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 10px;
}
.account-selected-count {
  color: var(--text-2);
  font-size: 12px;
}
.batch-statement-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}
.batch-statement-label {
  font-size: 12px;
  color: var(--text-2);
}
.batch-statement-select {
  width: 156px;
}
.account-list-head {
  display: grid;
  grid-template-columns: var(--account-columns);
  gap: 8px;
  padding: 8px 14px 8px 64px;
  border: 1px solid var(--line);
  border-bottom: 0;
  border-radius: var(--radius-md) var(--radius-md) 0 0;
  background: var(--bg);
  color: var(--text-2);
  font-size: 11px;
}
.account-tree-scroll {
  max-height: min(46vh, 390px);
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 0 0 var(--radius-md) var(--radius-md);
  background: var(--bg);
  overscroll-behavior: contain;
}
.custom-tree-node {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  width: 100%;
}
.custom-tree-node.platform-leaf-node {
  width: 100%;
}
.account-group-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
}
.account-group-title {
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
}
.account-group-count {
  color: var(--text-2);
  font-size: 11px;
}
.account-group-row .el-button {
  padding: 0;
  margin-left: auto;
  font-size: 12px;
}
.account-row {
  display: grid;
  grid-template-columns: var(--account-columns);
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
  padding: 2px 0;
}
.account-cell {
  min-width: 0;
}
.account-primary-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}
.account-platform-tag,
.account-proxy-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}
.account-platform-tag {
  border: 1px solid var(--line);
  background: var(--acc-soft);
  color: var(--acc);
}
.account-proxy-chip {
  border: 1px solid var(--line);
  color: var(--text-2);
}
.account-name {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-login-button {
  padding: 0;
  font-size: 12px;
  white-space: nowrap;
}
.account-login-button.is-online {
  color: var(--ok);
}
.account-login-button.is-offline {
  color: var(--err);
}
.account-muted,
.confirm-attr-none {
  color: var(--text-2);
  font-size: 12px;
}
.account-mode-label {
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.45;
}
.account-mode-label.is-warning {
  color: var(--warn);
}
.platform-statement-select {
  width: 100%;
  max-width: 156px;
}
:deep(.platform-statement-select .el-input__inner) {
  height: 26px;
  padding: 0 24px 0 8px;
  font-size: 12px;
  line-height: 26px;
}
.confirm-overview-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.confirm-overview-card {
  min-width: 0;
  padding: 11px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-soft);
}
.confirm-overview-card span,
.confirm-overview-card strong {
  display: block;
}
.confirm-overview-card span {
  color: var(--text-2);
  font-size: 11px;
}
.confirm-overview-card strong {
  margin-top: 4px;
  overflow: hidden;
  color: var(--text);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.confirm-list.publish-card {
  padding: 16px;
}
.confirm-empty {
  padding: 20px 0 8px;
  color: var(--text-2);
  font-size: 13px;
}
.confirm-row {
  padding: 11px 0;
  border-top: 1px solid var(--line);
}
.confirm-row-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 10px;
}
.confirm-target {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.confirm-target strong {
  min-width: 0;
  color: var(--text);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.confirm-attr-summary {
  color: var(--text-2);
  font-size: 12px;
}
.confirm-attr-toggle {
  padding: 0;
  font-size: 12px;
}
.confirm-attr-body {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}
.attrs-link-cell {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.attrs-entity-sub {
  margin-left: 6px;
  color: var(--text-2);
  font-size: 12px;
}
.attrs-link-type {
  flex: 0 1 120px;
  min-width: 100px;
}
.attrs-product-select,
.attrs-link-value {
  flex: 1 1 170px;
  min-width: 140px;
  max-width: 240px;
}
.attrs-product-id {
  flex: 0 1 160px;
  min-width: 130px;
}
:deep(.el-tree-node__content) {
  height: auto;
  min-height: 36px;
  align-items: center;
  padding-top: 4px;
  padding-bottom: 4px;
}
:deep(.el-tree-node__content > .el-checkbox) {
  margin-right: 6px;
}
@media (max-width: 900px) {
  .editor-step-layout,
  .account-step-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .meta-form {
    grid-column: 1;
    grid-row: 2;
  }
  .publish-preview-panel {
    position: static;
    grid-column: 1;
    grid-row: 1;
  }
  .account-panel {
    grid-column: 1;
    grid-row: 1;
  }
  .publish-option-panel {
    grid-column: 1;
    grid-row: 2;
  }
  .confirm-overview-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .account-panel {
    --account-columns: minmax(0, 1fr) auto;
  }
  .account-list-head {
    display: none;
  }
  .account-tree-scroll {
    border-top: 1px solid var(--line);
    border-radius: var(--radius-md);
  }
  .account-row {
    row-gap: 5px;
  }
  .account-row .account-cell:nth-child(3) {
    grid-column: 1;
  }
  .account-row .account-cell:nth-child(4) {
    grid-column: 2;
  }
  .batch-statement-wrap {
    width: 100%;
    margin-left: 0;
  }
  .confirm-row-main {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .confirm-target {
    grid-column: 1 / -1;
  }
}
@media (max-width: 560px) {
  .publish-wizard-dialog :deep(.el-dialog__header) {
    padding: 14px 16px 12px;
  }
  .publish-wizard-dialog :deep(.el-dialog__body) {
    padding: 14px;
  }
  .meta-form :deep(.el-form-item__label) {
    float: none;
    display: block;
    width: auto !important;
    padding-right: 0;
    text-align: left;
  }
  .meta-form :deep(.el-form-item__content) {
    margin-left: 0 !important;
  }
  .confirm-overview-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<style>
.statement-select-dropdown {
  min-width: 260px !important;
}
.statement-select-dropdown .el-select-dropdown__item {
  height: auto;
  line-height: 1.45;
  padding-top: 8px;
  padding-bottom: 8px;
  white-space: normal;
}
</style>
