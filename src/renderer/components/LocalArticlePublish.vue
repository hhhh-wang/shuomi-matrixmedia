<template>
  <div>
    <el-dialog
      class="publish-dialog"
      title="填写文章内容"
      :close-on-click-modal="false"
      :visible.sync="metaVisible"
      :close-on-press-escape="false"
      :width="articlePlatform === '头条' ? 'min(800px, 94vw)' : 'min(1120px, 94vw)'"
      top="5vh"
      @open="focusEditor"
      @close="handleClose"
    >
      <div class="article-editor" :class="{ 'document-only': articlePlatform === '头条' }">
      <el-form label-width="88px" class="meta-form" @submit.native.prevent>
        <el-form-item label="发布平台">
          <el-radio-group v-model="articlePlatform" @change="onArticlePlatformChange">
            <el-radio-button label="百家号">百家号文章</el-radio-button>
            <el-radio-button label="掘金">掘金 Markdown</el-radio-button>
            <el-radio-button label="头条">头条文档导入</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-alert v-if="articlePlatform === '头条'" type="info" :closable="false" title="头条会从文档自动填入标题和正文，标题最多 30 字，文档最大 15 MB。" />
        <el-form-item v-if="articlePlatform !== '头条'" label="文章标题">
          <div class="ai-field-row">
            <el-input ref="titleInput" v-model="form.title" placeholder="请输入文章标题" />
            <ai-generate-button
              :active="metaVisible"
              kind="title"
              :get-context="getAiContext"
              @generated="onAiTitle"
            />
          </div>
        </el-form-item>
        <el-form-item v-if="articlePlatform !== '头条'" label="正文">
          <div class="ai-field-row">
            <el-input
              ref="contentInput"
              v-model="form.content"
              type="textarea"
              :rows="8"
              :placeholder="articlePlatform === '百家号' ? '请输入正文，支持分段和本地插图' : '请输入 Markdown 正文，或选择 .md / .txt 文件'"
            />
            <ai-generate-button
              :active="metaVisible"
              kind="body"
              :get-context="getAiContext"
              @generated="onAiBody"
            />
          </div>
          <div style="margin-top: 6px">
            <el-button size="mini" :disabled="pickingFile" @click="insertBodyImage()">插入本地图片</el-button>
            <el-button
              v-if="articlePlatform === '百家号' && $listeners['select-canvas-image']"
              size="mini"
              @click="$emit('select-canvas-image', 'inline')"
            >插入硕米TV图片</el-button>
          </div>
        </el-form-item>
        <el-form-item label="文章文件">
          <el-button ref="fileButton" size="mini" :disabled="pickingFile" @click="selectArticleFile"
            >{{ articlePlatform === '头条' ? '选择 .docx/.pdf/.txt 文档' : articlePlatform === '百家号' ? '选择 .md/.txt/.docx/.pdf 文件' : '选择 .md/.txt 文件' }}</el-button>
          <span v-if="articleFilePath" class="file-name" :title="articleFilePath">{{
            articleFileName
          }}</span>
          <el-button
            v-if="articleFilePath"
            type="text"
            size="mini"
            style="margin-left: 8px"
            @click="replaceArticleFile('')"
            >清除</el-button
          >
          <p v-if="articlePlatform === '百家号'" class="form-tip">百家号按段落和本地插图解析 Markdown。使用 .docx 或 .pdf 时请清空正文框。</p>
          <p v-if="usesTypedContent && articleFilePath" class="form-tip">将使用正文框内容。清空正文框可改用文件。</p>
        </el-form-item>
        <el-form-item v-if="articlePlatform !== '头条'" label="封面图片">
          <el-button size="mini" :disabled="pickingFile" @click="selectCoverImage">选择封面图片</el-button>
          <el-button
            v-if="$listeners['select-canvas-image']"
            size="mini"
            @click="$emit('select-canvas-image', 'cover')"
          >从硕米TV选择</el-button>
          <span v-if="coverPath" class="file-name" :title="coverPath">{{ coverFileName }}</span>
          <el-button v-if="coverPath" type="text" size="mini" @click="coverPath = ''">清除封面</el-button>
        </el-form-item>
        <el-form-item v-if="articlePlatform === '掘金'" label="分类">
          <el-input v-model="form.category" placeholder="默认 前端" />
        </el-form-item>
        <el-form-item v-if="articlePlatform === '掘金'" label="标签">
          <div class="ai-field-row">
            <el-select
              v-model="tags"
              multiple
              filterable
              allow-create
              default-first-option
              no-data-text="请输入标签"
              placeholder="输入标签，回车添加为条目"
              style="width: 100%"
            ></el-select>
            <ai-generate-button
              :active="metaVisible"
              kind="tags"
              :get-context="getAiContext"
              @generated="onAiTags"
            />
          </div>
        </el-form-item>
        <el-form-item v-if="articlePlatform === '掘金'" label="摘要">
          <el-input
            v-model="form.summary"
            type="textarea"
            :rows="3"
            placeholder="选填"
          />
        </el-form-item>
        <el-form-item v-if="articlePlatform === '百家号'" label="保存模式">
          <el-switch
            v-model="saveAsDraft"
            active-text="存草稿（仅百家号）"
            inactive-text="立即发布"
            @change="onDraftSwitchChange"
          />
        </el-form-item>
        <el-form-item v-if="articlePlatform !== '头条'" label="定时发布">
          <el-switch
            v-model="scheduledPublish"
            active-text="定时"
            inactive-text="立即"
            @change="onScheduleSwitchChange"
          />
        </el-form-item>
        <el-form-item v-if="scheduledPublish && articlePlatform !== '头条'" label="发布时间">
          <el-date-picker
            ref="publishTime"
            v-model="publishAt"
            type="datetime"
            value-format="yyyy-MM-dd HH:mm:ss"
            placeholder="选择年月日时分秒"
            style="width: 260px"
          />
          <p class="form-tip">
            定时任务会立即进入发布历史，到点后自动发布；如果程序关闭错过时间，会显示任务过期。
          </p>
        </el-form-item>
      </el-form>
      <aside v-if="articlePlatform !== '头条'" class="article-preview" aria-label="文章素材预览">
        <img v-if="coverUrl" :key="coverUrl" :src="coverUrl" :alt="coverFileName" />
        <h3>{{ form.title || '文章预览' }}</h3>
        <p v-if="form.content.trim()" class="preview-text">{{ form.content }}</p>
        <p v-else-if="articleFileName">正文取自 {{ articleFileName }}</p>
        <p v-else class="form-tip">输入正文或选择文章文件</p>
      </aside>
      </div>
      <div slot="footer" class="publish-footer">
        <span class="publish-summary">{{ articlePlatform }} · {{ modeLabel }}</span>
        <el-button @click="metaVisible = false">取消</el-button>
        <el-button type="primary" :disabled="pickingFile" @click="onMetaNext">下一步</el-button>
      </div>
    </el-dialog>

    <el-dialog
      class="publish-dialog"
      title="选择文章发布账号"
      :close-on-click-modal="false"
      :visible.sync="platformVisible"
      :close-on-press-escape="false"
      :show-close="!submitting"
      width="min(800px, 94vw)"
      top="5vh"
      @close="handleClose"
    >
      <p class="confirm-title">{{ articlePlatform === '头条' ? articleFileName : form.title }}</p>
      <el-form class="article-form" :disabled="submitting">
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
      </el-form>

      <el-divider content-position="left">{{ articlePlatform }}账号选择</el-divider>

      <el-tree
        v-if="treeData.length > 0"
        ref="tree"
        :key="articlePlatform"
        :data="treeData"
        node-key="id"
        show-checkbox
        default-expand-all
        :props="defaultProps"
        @check="onTreeCheck"
      >
        <span class="custom-tree-node" slot-scope="{ data }">
          <template v-if="!data.url">
            <span>{{ data.title }}</span>
            <el-button
              size="mini"
              type="text"
              class="verify-button"
              @click.stop="verifyLogin(data)"
              >验证登录</el-button
            >
          </template>
          <template v-else>
            <span>{{ accountDisplayLabel(data) }}</span>
            <span
              class="login-state"
              :style="{ color: data.loggedIn ? 'green' : 'red' }"
            >
              <span v-if="data.loggedIn" class="login-ok" @click="reLogin(data)"
                >登录√</span
              >
              <span v-else @click="reLogin(data)">❌重新登录</span>
            </span>
          </template>
        </span>
      </el-tree>
      <el-empty
        v-if="treeData.length === 0"
        :description="`请先添加${articlePlatform}平台账号`"
      />

      <div slot="footer" class="publish-footer">
        <el-alert v-if="articlePlatform === '头条'" type="warning" :closable="false"
          title="头条文章将公开发布，账号的「默认发布到草稿」设置仅适用于视频。" />
        <span class="publish-summary" aria-live="polite">{{ articlePlatform }} · {{ selectedAccounts.length }} 个账号 · {{ modeLabel }}</span>
        <el-button ref="backButton" :disabled="submitting" @click="backToEditor">上一步</el-button>
        <el-button :disabled="submitting" @click="platformVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleBatchPublish">{{
          articlePlatform === "头条" ? "确认公开发布" : scheduledPublish ? "确认定时" : saveAsDraft ? "存草稿" : "发布"
        }}</el-button>
      </div>

      <!-- 旧的 <webview> 登录弹窗已迁移到主进程的独立 BrowserWindow，
           避免被 GuestView 指纹识别反复跳登录。点击"重新登录"会走 IPC 弹独立窗口。 -->
    </el-dialog>
  </div>
</template>

<script>
import { ipcRenderer } from "electron";
import { pathToFileURL } from "url";
import { isAbsolute } from "path";
import { canvasTextError, isLocalImage } from "../../shared/canvasPublishPrefill.js";
import moment from "moment";
import dataRequest from "@/utils/dataRequest";
import { submitPublishTask } from "@/utils/submitPublishTask";
import ptConfig from "@/utils/configUrl";
import openLoginWindow from "@/utils/openLoginWindow";
import { buildArticleRepublishState, parseArticleTags } from "@/utils/articleRepublish";
import AiGenerateButton from "@/components/ai/AiGenerateButton.vue";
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
  setAccountLoginFlag,
  clearAccountLoginFlag,
  isAccountLoginFlagSet,
} from "@/utils/accountLoginFlag";
import {
  formatMarkdownImageInsert,
  hasDocumentContentConflict,
  isDocumentImportFile,
  isSupportedArticleFileExt,
  isSupportedArticlePlatform,
  resolveArticleUploadUrl,
  validateBjhTitle,
} from "../../shared/articleContent.js";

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

function formatTags(tags) {
  return (Array.isArray(tags) ? tags : [])
    .map((t) => String(t).trim())
    .filter(Boolean)
    .join(" ");
}

function initialArticleState() {
  return {
    articlePlatform: "掘金",
    articleFilePath: "",
    coverPath: "",
    form: { title: "", content: "", category: "前端", summary: "" },
    tags: ["前端", "Electron"],
    thisShow: false,
    closeWindow: true,
    saveAsDraft: false,
    scheduledPublish: false,
    publishAt: "",
    republishContext: null,
    treeData: [],
    selectedAccounts: [],
    pickingFile: false,
  };
}

export default {
  components: { AiGenerateButton },
  name: "LocalArticlePublish",
  data() {
    return {
      ptConfig,
      metaVisible: false,
      platformVisible: false,
      submitting: false,
      ...initialArticleState(),
      taskHandlers: new Map(),
      defaultProps: {
        children: "children",
        label: "title",
      },
    };
  },
  computed: {
    articleFileName() {
      return fileBaseName(this.articleFilePath);
    },
    coverFileName() {
      return fileBaseName(this.coverPath);
    },
    coverUrl() {
      return this.coverPath ? pathToFileURL(this.coverPath).href : "";
    },
    usesTypedContent() {
      return this.articlePlatform !== "头条" && this.form.content.trim() &&
        !hasDocumentContentConflict(this.articlePlatform, this.form.content, this.articleFilePath);
    },
    modeLabel() {
      if (this.saveAsDraft) return "存草稿";
      if (this.scheduledPublish) return `软件定时 ${this.publishAt || ""}`;
      return this.articlePlatform === "头条" ? "公开发布" : "立即发布";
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
    this.pendingPicker = null;
    clearTimeout(this.loginRefresh);
    this.taskHandlers.clear();
    if (this._onGetCookieDone) {
      ipcRenderer.removeListener("getCookie-done", this._onGetCookieDone);
    }
  },
  methods: {
    accountDisplayLabel,
    /** AI 生成素材：文章文件名 + 已填的标题 / 正文 / 摘要 / 标签 */
    getAiContext() {
      return {
        contentType: "article",
        name: this.articleFilePath ? this.articleFileName : "",
        title: this.form.title,
        body: this.form.content || this.form.summary,
        tags: this.tags,
      };
    },
    onAiTitle(value) {
      this.form.title = value;
    },
    onAiBody(value) {
      if (this.articleFilePath) {
        this.$message.info("AI 生成的内容已填入正文框，发布时将使用正文框内容，已选择的文章文件不会被使用");
      }
      this.form.content = value;
    },
    onAiTags(list) {
      const exist = new Set(this.tags.map(String));
      (list || []).forEach((t) => {
        if (!exist.has(t)) {
          this.tags.push(t);
          exist.add(t);
        }
      });
    },
    startEntry(returnFocus) {
      this.returnFocus = returnFocus || document.activeElement;
      this.resetState();
    },
    open() {
      if (this.metaVisible || this.platformVisible) return;
      this.startEntry();
      this.metaVisible = true;
    },

    // 只取新文章允许预填的字段。等素材下载、校验成功后再替换当前编辑内容。
    openCanvasArticle(payload = {}) {
      if (this.submitting) return false;
      const platform = String(payload.platform || "掘金").trim();
      const file = String(payload.articleFilePath || payload.filePath || "").trim();
      if (!isSupportedArticlePlatform(platform)) {
        this.$message.warning("请选择掘金、百家号或头条文章平台");
        return false;
      }
      if (platform === "头条" && (!file || payload.kind === "text" || String(payload.content || "").trim())) {
        this.$message.warning("头条只支持导入已有的 .docx、.pdf 或 .txt 文档");
        return false;
      }
      if (file && (!isAbsolute(file) || !isSupportedArticleFileExt(platform, file))) {
        this.$message.warning(`请先下载${platform}支持的本地文章文件`);
        return false;
      }
      if (!file || payload.content || payload.kind === "text") {
        const error = canvasTextError({ ...payload, platform });
        if (error) {
          this.$message.warning(error);
          return false;
        }
      }
      if (payload.coverPath && !isLocalImage(payload.coverPath)) {
        this.$message.warning("请先下载可用的本地封面图片");
        return false;
      }
      this.startEntry(payload.returnFocus);
      this.articlePlatform = platform;
      this.articleFilePath = file;
      if (platform !== "头条") {
        this.form = {
          title: String(payload.title || fileStem(file)),
          content: String(payload.content || ""),
          category: String(payload.category || "前端"),
          summary: String(payload.summary || payload.description || ""),
        };
        this.coverPath = payload.coverPath || "";
        this.tags = Array.isArray(payload.tags) ? payload.tags.slice() : parseArticleTags(payload.tags);
      }
      this.platformVisible = false;
      this.metaVisible = true;
      return true;
    },

    setCanvasCover(path) {
      if (!this.metaVisible || this.articlePlatform === "头条" || !isLocalImage(path)) return false;
      this.coverPath = path;
      return true;
    },

    applyCanvasImage(target, filePath, returnFocus) {
      if (!["article-cover", "article-inline"].includes(target) || !isLocalImage(filePath)) return false;
      if (this.platformVisible || this.submitting || this.pickingFile) return false;
      if (!this.metaVisible) {
        this.startEntry(returnFocus);
        if (target === "article-inline") this.articlePlatform = "百家号";
        this.metaVisible = true;
      }
      if (target === "article-cover") return this.setCanvasCover(filePath);
      if (this.articlePlatform !== "百家号") return false;
      if (isDocumentImportFile(this.articleFilePath)) {
        this.$message.warning("请先清除已选的 .docx 或 .pdf 文档，再在正文中插图");
        return false;
      }
      return this.insertLocalImage(filePath);
    },

    openRepublish(payload = {}) {
      if (this.metaVisible || this.platformVisible) return false;
      const sample = payload.sample || {};
      const state = buildArticleRepublishState(sample);
      this.startEntry(payload.returnFocus);
      this.articlePlatform = isSupportedArticlePlatform(sample.pt) ? sample.pt : "掘金";
      this.articleFilePath = state.articleFilePath;
      this.coverPath = state.coverPath;
      this.form = state.form;
      this.tags = state.tags;
      this.saveAsDraft =
        this.articlePlatform === "百家号" && (sample.publishMode === "draft" || sample.publishToDraft === true);
      this.republishContext = {
        records: Array.isArray(payload.records) ? payload.records : [],
        failedTargets: Array.isArray(payload.failedTargets)
          ? payload.failedTargets
          : [],
      };
      this.showAccounts(this.republishContext.failedTargets);
      return true;
    },

    async insertBodyImage(path) {
      if (!this.metaVisible || this.articlePlatform === "头条") return false;
      if (path && (this.articlePlatform !== "百家号" || !isLocalImage(path))) return false;
      const filePath = path || await this.chooseFile("dialog:openImageFile");
      return this.insertLocalImage(filePath);
    },

    insertLocalImage(path) {
      const snippet = formatMarkdownImageInsert(path);
      if (!snippet) return false;
      const textarea =
        this.$refs.contentInput &&
        this.$refs.contentInput.$el &&
        this.$refs.contentInput.$el.querySelector("textarea");
      const current = String(this.form.content || "");
      if (textarea && typeof textarea.selectionStart === "number") {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        this.form.content =
          current.slice(0, start) + snippet + current.slice(end);
        this.$nextTick(() => {
          if (!this.metaVisible || !textarea.isConnected) return;
          textarea.focus();
          textarea.setSelectionRange(start + snippet.length, start + snippet.length);
        });
      } else {
        this.form.content = current + snippet;
      }
      return true;
    },

    onDraftSwitchChange(val) {
      if (val) {
        this.scheduledPublish = false;
        this.publishAt = "";
      }
    },

    onScheduleSwitchChange(val) {
      if (val) {
        this.saveAsDraft = false;
      } else {
        this.publishAt = "";
      }
    },

    onArticlePlatformChange() {
      this.pendingPicker = null;
      this.pickingFile = false;
      this.articleFilePath = "";
      this.selectedAccounts = [];
      this.republishContext = null;
      if (this.articlePlatform !== "百家号") this.saveAsDraft = false;
      if (this.articlePlatform === "头条") {
        this.scheduledPublish = false;
        this.publishAt = "";
      }
      this.focusEditor();
    },

    async chooseFile(channel) {
      if (!this.metaVisible || this.pickingFile) return;
      const request = {};
      this.pendingPicker = request;
      this.pickingFile = true;
      try {
        const path = await ipcRenderer.invoke(channel);
        if (this.pendingPicker !== request || !this.metaVisible || !path) return;
        if (channel === "dialog:openArticleFile" && hasDocumentContentConflict(this.articlePlatform, this.form.content, path)) {
          await this.$confirm(
            "当前正文框已有内容，导入 .docx/.pdf 文档需清空正文框，是否清空并使用所选文档？",
            "提示",
            {
              confirmButtonText: "清空并使用文档",
              cancelButtonText: "取消",
              type: "warning",
            }
          );
          if (this.pendingPicker !== request || !this.metaVisible) return;
          this.form.content = "";
        }
        return path;
      } catch (err) {
        if (this.pendingPicker === request && err !== "cancel" && err !== "close") {
          this.$message.error("打开文件失败，请重新选择");
        }
      } finally {
        if (this.pendingPicker === request) {
          this.pendingPicker = null;
          this.pickingFile = false;
        }
      }
    },

    async selectArticleFile() {
      const path = await this.chooseFile(this.articlePlatform === "头条" ? "dialog:openToutiaoArticleFile" : "dialog:openArticleFile");
      if (!path) return;
      if (!isSupportedArticleFileExt(this.articlePlatform, path)) {
        this.$message.warning(`${this.articlePlatform}不支持此文件格式，请重新选择`);
        return;
      }
      this.replaceArticleFile(path);
    },

    replaceArticleFile(path) {
      if (this.articlePlatform !== "头条" && (!this.form.title.trim() || this.form.title === fileStem(this.articleFilePath))) {
        this.form.title = fileStem(path);
      }
      this.articleFilePath = path;
    },

    async selectCoverImage() {
      const path = await this.chooseFile("dialog:openImageFile");
      if (path) this.coverPath = path;
    },

    buildArticlePayload() {
      const title = this.articlePlatform === "头条" ? this.articleFileName : this.form.title.trim();
      return {
        bookName: title,
        textType: "article",
        data: {
          title,
          content: this.articlePlatform === "头条" ? "" : this.form.content,
          articleFilePath: this.articleFilePath,
          coverPath: this.articlePlatform === "头条" ? "" : this.coverPath,
          category: this.articlePlatform === "头条" ? "" : this.form.category.trim() || "前端",
          tags: this.articlePlatform === "头条" ? "" : formatTags(this.tags),
          summary: this.articlePlatform === "头条" ? "" : this.form.summary.trim(),
        },
        textOtherName: title,
        selectedFile: fileBaseName(this.articleFilePath),
      };
    },

    validateArticleMeta() {
      if (this.articlePlatform === "头条") {
        if (!this.articleFilePath) return "请选择头条文章文档";
        if (!isSupportedArticleFileExt("头条", this.articleFilePath)) return "头条文档仅支持 .docx / .pdf / .txt";
        if (this.scheduledPublish) return "头条文档暂不支持定时发布";
        return "";
      }
      if (!this.form.title || !this.form.title.trim()) return "请填写文章标题";
      if (this.articlePlatform === "百家号") {
        try {
          validateBjhTitle(this.form.title);
        } catch (error) {
          return error.message;
        }
      }
      if (!this.form.content.trim()) {
        if (!this.articleFilePath) return "请填写正文或选择文章文件";
        if (!isSupportedArticleFileExt(this.articlePlatform, this.articleFilePath)) {
          return `${this.articlePlatform}不支持此文章文件，请重新选择`;
        }
      }
      if (hasDocumentContentConflict(this.articlePlatform, this.form.content, this.articleFilePath)) {
        return "使用 .docx / .pdf 文档时，请清空正文框或清除所选文档";
      }
      return this.validatePublishAt();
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

    onMetaNext() {
      if (!this.metaVisible || this.pickingFile) return;
      const error = this.validateArticleMeta();
      if (error) {
        this.$message.warning(error);
        this.focusEditor();
        return;
      }
      this.showAccounts(this.selectedAccounts);
    },

    showAccounts(targets) {
      this.metaVisible = false;
      this.platformVisible = true;
      this.loadAccounts(targets);
      this.$nextTick(() => {
        if (!this.platformVisible) return;
        const firstNode = this.$refs.tree?.$el.querySelector('[role="treeitem"]');
        (firstNode || this.$refs.backButton?.$el)?.focus();
      });
    },

    backToEditor() {
      if (this.submitting || !this.platformVisible) return;
      this.platformVisible = false;
      this.metaVisible = true;
    },

    focusEditor() {
      this.$nextTick(() => {
        if (!this.metaVisible) return;
        if (this.articlePlatform === "头条") this.$refs.fileButton?.$el.focus();
        else if (!this.form.title.trim()) this.$refs.titleInput?.focus();
        else if (!this.form.content.trim() && !this.articleFilePath) this.$refs.contentInput?.focus();
        else if (this.validatePublishAt()) this.$refs.publishTime?.focus();
        else this.$refs.titleInput?.focus();
      });
    },

    handleClose() {
      if (this.metaVisible || this.platformVisible) return;
      this.resetState();
      const target = this.returnFocus;
      this.returnFocus = null;
      this.$nextTick(() => {
        if (this.metaVisible || this.platformVisible) return;
        if (typeof target === "function") target();
        else (target?.$el || target)?.focus?.();
      });
    },

    resetState() {
      this.pendingPicker = null;
      this.taskHandlers.clear();
      clearTimeout(this.loginRefresh);
      Object.assign(this, initialArticleState());
    },

    loadAccounts(targets = this.selectedAccounts) {
      try {
        const raw = localStorage.getItem("accountTree");
        const parsed = raw ? JSON.parse(raw) : {};
        this.treeData = this.formatAccountTree(parsed);
      } catch (e) {
        this.treeData = [];
        console.error("账号树加载失败", e);
      }
      const checkedKeys = this.resolveRepublishCheckedKeys(targets);
      this.$nextTick(() => {
        if (!this.platformVisible) return;
        const tree = this.$refs.tree;
        tree?.setCheckedKeys(checkedKeys);
        this.selectedAccounts = tree ? tree.getCheckedNodes(true).filter((item) => item.url) : [];
      });
    },

    formatAccountTree(rawTree) {
      return Object.keys(rawTree)
        .map((phone) => {
          const node = rawTree[phone] || {};
          const children = (node.children || [])
            .filter(
              (child) =>
                child &&
                child.meta &&
                String(child.meta.pt || "").trim() === this.articlePlatform
            )
            .map((child) => {
              // 新分组模型：保留完整 phone 并透传身份字段，登录态按 accountKey 判定
              const flagName = accountLoginFlagNameOf(child.meta, child.meta.pt);
              return {
                id: child.meta.id,
                pt: child.meta.pt,
                phone: child.meta.phone,
                group: recordGroupOf(child.meta),
                accountName: recordAccountNameOf(child.meta),
                accountKey: recordAccountKeyOf(child.meta),
                partition: buildAccountPartitionOf(child.meta, child.meta.pt),
                date: child.meta.date,
                url: child.meta.url,
                loggedIn: (() => {
                  if (isAccountLoginFlagSet(flagName)) return true;
                  const cookies = document.cookie.split(";");
                  for (const c of cookies) {
                    const [key, value] = c.trim().split("=");
                    if (key == flagName && value == "true") return true;
                  }
                  return false;
                })(),
              };
            });
          return {
            id: phone,
            title: phone,
            children,
          };
        })
        .filter((group) => group.children.length > 0);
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
        if (this.platformVisible) this.loadAccounts();
      });
    },

    async reLogin(item) {
      const form = this.form;
      const partition = buildAccountPartitionOf(item, item.pt);
      try {
        const result = await openLoginWindow({ ...item, partition });
        if (result && result.ok === false) {
          this.$message.error(result.message || "打开登录窗口失败");
        } else if (result && result.reused) {
          this.$message.info("已切换到已打开的登录窗口");
        }
      } catch (e) {
        this.$message.error("打开登录窗口失败：" + (e && e.message ? e.message : e));
      }
      if (!this.platformVisible || form !== this.form) return;
      clearTimeout(this.loginRefresh);
      this.loginRefresh = setTimeout(() => {
        if (this.platformVisible && form === this.form) this.loadAccounts();
      }, 2000);
    },

    onTreeCheck(clicked) {
      const checked = this.$refs.tree.getCheckedNodes(true).filter((node) => node.url);
      const selected = uniquePublishAccounts(checked, clicked?.children || [clicked]);
      this.selectedAccounts = selected;
      if (selected.length !== checked.length) {
        this.$refs.tree.setCheckedKeys(selected.map((node) => node.id));
      }
    },
    resolveRepublishCheckedKeys(failedTargets = []) {
      return failedPublishAccountIds(this.treeData, failedTargets);
    },
    findRepublishRecord(pt, node) {
      return findPublishAccountRecord(this.republishContext?.records, { ...node, pt });
    },

    buildPushRecord(article, p, partition, currentDate, extra = {}) {
      const uploadUrl = resolveArticleUploadUrl(p.pt, this.ptConfig[p.pt]);
      const publishMode = this.saveAsDraft ? "draft" : "publish";
      return {
        bookName: article.bookName,
        textOtherName: article.textOtherName,
        textType: "article",
        pt: p.pt,
        selectedFile: article.selectedFile,
        bt: article.data.title,
        bq: article.data.tags,
        content: article.data.content,
        articleFilePath: article.data.articleFilePath,
        coverPath: article.data.coverPath,
        category: article.data.category,
        summary: article.data.summary,
        useragent: this.ptConfig[p.pt].useragent,
        phone: p.phone,
        group: p.group,
        accountName: p.accountName,
        accountKey: p.accountKey,
        partition,
        url: this.ptConfig[p.pt].listIndex,
        uploadUrl,
        date: currentDate,
        publishMode,
        publishAttemptCount: 1,
        republishCount: 0,
        publishSuccessCount: 0,
        publishFailCount: 0,
        publishStatus: "publishing",
        lastPublishMessage:
          publishMode === "draft" ? "等待保存草稿" : "等待发布结果",
        lastPublishAt: Date.now(),
        ...extra,
      };
    },

    async handleBatchPublish() {
      if (this.submitting || !this.platformVisible) return;
      const error = this.validateArticleMeta();
      if (error) {
        this.$message.warning(error);
        this.backToEditor();
        return;
      }
      if (this.saveAsDraft && this.scheduledPublish) {
        this.$message.warning("存草稿与定时发布不能同时开启");
        this.backToEditor();
        return;
      }
      const checked = this.$refs.tree ? this.$refs.tree.getCheckedNodes(true) : [];
      const platforms = uniquePublishAccounts(checked.filter((item) => item.url && item.pt === this.articlePlatform));
      if (platforms.length === 0) {
        this.$message.warning(`请选择${this.articlePlatform}账号`);
        return;
      }
      if (this.saveAsDraft && platforms.some((p) => p.pt === "掘金")) {
        this.$message.warning("掘金暂不支持存草稿，请取消勾选掘金或切换为立即发布");
        this.backToEditor();
        return;
      }
      this.submitting = true;
      try {
        await this.submitArticles(platforms);
      } catch (error) {
        this.$message.error("提交中断，请先检查发布历史和活动中心再重试");
      } finally {
        this.submitting = false;
      }
    },

    async submitArticles(platforms) {
      const publishMode = this.saveAsDraft ? "draft" : "publish";
      const article = this.buildArticlePayload();
      const currentDate = moment().format("YYYY-MM-DD");
      const scheduledAtText = String(this.publishAt || "").trim();
      const scheduledAtMs = this.scheduledPublish
        ? moment(scheduledAtText, "YYYY-MM-DD HH:mm:ss", true).valueOf()
        : null;
      const failed = [];
      for (const account of platforms) {
        const partition = buildAccountPartitionOf(account, account.pt);
        const scheduled = this.scheduledPublish ? {
          scheduledTask: true,
          scheduledPublishAt: scheduledAtMs,
          scheduledPublishAtText: scheduledAtText,
          publishStatus: "scheduled",
          lastPublishMessage: "等待定时发布",
        } : { scheduledTask: false };
        const record = this.buildPushRecord(article, account, partition, currentDate, scheduled);
        const accepted = await submitPublishTask({
          record,
          previous: this.findRepublishRecord(account.pt, account),
          payload: {
            ...account,
            ...article,
            publishMode,
            url: record.uploadUrl,
            show: this.thisShow,
            closeWindowAfterPublish: this.thisShow ? this.closeWindow : true,
            useragent: record.useragent,
            partition,
            date: currentDate,
          },
        }, dataRequest, ipcRenderer);
        if (!accepted) failed.push(account);
      }

      const submitted = platforms.length - failed.length;
      if (submitted && this.scheduledPublish) ipcRenderer.send("scheduledPublish:refresh");
      if (failed.length) {
        this.$message.error(`已提交 ${submitted} 个文章任务，另有 ${failed.length} 个未确认。请核对发布历史后重试`);
        this.selectedAccounts = failed;
        this.$refs.tree?.setCheckedKeys(failed.map((item) => item.id));
        this.$emit("published");
        return;
      }
      const successMessage = this.scheduledPublish
        ? `已创建 ${platforms.length} 个账号定时文章任务`
        : this.saveAsDraft
        ? `已提交 ${platforms.length} 个账号保存文章草稿`
        : `已提交 ${platforms.length} 个账号文章发布`;
      this.$message.success(successMessage);
      this.platformVisible = false;
      this.$emit("published");
    },
  },
};
</script>

<style src="./publishDialog.css"></style>
<style scoped>
.article-editor {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

.article-editor.document-only {
  display: block;
}

.article-preview {
  position: sticky;
  top: 0;
  max-height: calc(90vh - 176px);
  overflow: auto;
  padding: 0 16px 12px 24px;
  border-left: 1px solid var(--line);
  color: var(--text);
  overflow-wrap: anywhere;
  user-select: text;
}

.article-preview img {
  max-width: 100%;
  max-height: 180px;
  object-fit: contain;
}

.article-preview h3,
.confirm-title {
  margin: 0 0 12px;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--text);
  overflow-wrap: anywhere;
}

.preview-text {
  white-space: pre-wrap;
  line-height: 1.7;
}

@media (max-width: 1099px) {
  .article-editor {
    display: block;
  }
  .article-preview {
    display: none;
  }
}

.ai-field-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.ai-field-row > :first-child {
  flex: 1;
  min-width: 0;
}
.meta-form > .el-form-item {
  margin-bottom: 14px;
}

.meta-form > .el-alert {
  margin-bottom: 16px;
}

.file-name {
  display: inline-block;
  margin-left: 10px;
  color: var(--text-2);
  max-width: calc(100% - 10px);
  line-height: 1.5;
  word-break: break-all;
}

.form-tip {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-2);
}

.article-form {
  margin-bottom: 16px;
}

.custom-tree-node {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
}

.verify-button,
.login-state {
  margin-left: 5px;
}

.login-ok {
  padding-left: 10px;
  cursor: pointer;
}
</style>
