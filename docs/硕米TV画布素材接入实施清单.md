# 硕米TV画布素材接入硕米矩阵实施清单

本清单对应[客户端重构计划 R3](./客户端重构计划.md#r3-接入硕米tv画布素材)。第 1 至 5 节共 36 项，逐项验收后在本文勾选。第 4 节中的 IPC 和退出处理随连接、浏览、下载分步接入。第 6 节的 4 项来源标记待首期稳定后单独评估。实测结果和下一步写入[重构交接](./重构交接.md)。

本文列出从 MatrixMedia 桌面端登录硕米TV、读取画布用户素材、下载到本机并交给现有视频或文章发布界面的实施范围。首期沿用硕米TV现有登录会话和素材接口，目标是只改 MatrixMedia，不修改画布后端。

## 首期目标与范围

用户在 MatrixMedia 中连接自己的硕米TV账号，浏览已同步到硕米TV服务端的图片、视频和文本素材，选择素材后下载到本机并预填发布表单。用户检查标题、正文、平台选项与账号后，继续使用 MatrixMedia 当前发布确认、任务队列和结果回执。

首期覆盖以下操作。

- 单个视频素材导入到现有视频发布表单。
- 文本素材导入到掘金或百家号文章正文。头条继续遵循文档导入格式和平台原有限制。
- 图片素材选择为视频封面、文章封面或百家号文章插图。
- 在 MatrixMedia 中保持硕米TV登录状态，支持重新检查会话和主动退出。
- 发布账号由用户在 MatrixMedia 内选择，发布仍由用户在现有表单中确认。

首期不包含独立图片笔记、多图作品、自动公开发布、团队素材共享、画布后端专用 API Token、画布页面直接调用 MatrixMedia 本机接口，以及 CLI/MCP 的画布账号管理入口。发布过程继续复用 GUI 现有能力。

## 推荐数据流

```mermaid
flowchart LR
    A[MatrixMedia 画布连接设置] --> B[隔离的 Electron 画布会话]
    B --> C[硕米TV登录页和 HttpOnly Cookie]
    C --> D[MatrixMedia 主进程读取素材列表]
    D --> E[获取单项资源下载授权]
    E --> F[下载到 MatrixMedia 本地素材缓存]
    F --> G[视频或文章发布表单预填]
    G --> H[用户检查素材并选择平台账号]
    H --> I[现有发布队列、平台上传和结果记录]
```

## 硕米TV现有接口合同

### 登录与会话

- `POST /api/auth/login` 处理网页登录并以 `Set-Cookie` 设置 `open_ai_canvas_session`。成功响应中的 `data.user` 标识当前用户。登录页应在独立的 Electron `session partition` 中打开，让 Cookie 留在该 Chromium 会话里。
- `GET /api/auth/session` 检查登录态。会话失效时也可能返回成功响应，此时 `data.user` 为 `null`。
- `POST /api/auth/logout` 撤销当前会话并清除 Cookie。
- 会话当前有效期为 30 天，未发现刷新接口、桌面 Bearer Token 或设备授权流程。登录成功后续 API 通过同一 Electron session 的 Cookie 鉴权。
- 硕米TV 的 OIDC、LinuxDO、微信入口用于登录身份提供方。登录完成后仍是画布 Cookie 会话，不构成 MatrixMedia 的 Bearer Token。

对应实现位于画布仓库的 `backend/internal/handler/auth.go`、`backend/internal/auth/auth.go`。现有认证读取 Cookie，画布业务接口按当前用户和资源归属检查身份。

### 素材列表、详情与格式

- `GET /api/assets?page=1&pageSize=40&kind=video` 可分页查询素材。`kind` 首期使用 `image`、`video` 和 `text`。接口还支持 `category`、`folderId`、`uncategorized`、`status` 与 `q` 筛选。服务端每页最多返回 120 项。
- 分页响应包含 `assets`、`kindCounts`、`categoryCounts`、`folderCounts`、`page`、`pageSize`、`total` 和 `hasMore`。素材列表经过精简，按需调用 `GET /api/assets/:id` 或 `POST /api/assets/batch` 获取详情。
- 文本素材使用 `asset.data.content`。图片和视频素材通常通过 `asset.data.storageKey` 指向资源，图片展示字段为 `data.dataUrl`，视频展示字段为 `data.url`。不要把浏览器展示 URL 当成本地文件路径。
- 画布节点正文保存在 `node.metadata.content`，格式信息可能位于 `textFormat` 或 `richText`。首期先从素材库导入文本。若后续增加直接从画布节点导入，需要单独读取画布项目内容并验证富文本到平台正文的转换。
- 素材列表的 metadata 经过裁剪。依赖完整正文、图片引用或其他 metadata 时，应读取详情。

### 资源访问与下载

- 从 `resource:<资源ID>` 中解析稳定资源 ID。对未同步、无效或非资源型 key 不创建下载任务。
- `POST /api/resources/access` 一次签发 1 到 100 个访问描述。首期请求项为 `{ "resourceId": "...", "purpose": "download", "variant": "original", "downloadName": "..." }`。响应逐项包含 `access` 或 `error`。
- `access` 含 `url`、`delivery`、`expiresAt`、`refreshAt` 和 `actualVariant` 等字段。下载地址应立即使用，不应作为长期凭据保存。
- `GET /api/resources/:id/file?purpose=download` 可下载文件。使用对象存储时可能返回带签名的 307 重定向，本机存储时可能直接返回文件流。客户端需分辨站内地址和对象存储签名地址，只对配置的硕米TV API origin 使用画布 Cookie，跟随跨 origin 重定向时不要携带 Cookie。
- 资源必须处于 ready 状态。访问签名、私有 OSS 源站或 CDN 未配置等错误应按后端 `reason` 展示，不能把失败当作资源不存在。
- 上传暂存失败的媒体可能只保存在原浏览器 IndexedDB，并有页面级 object URL。MatrixMedia 无法通过服务端素材 API 下载这类媒体，界面应提示用户先完成画布同步。

建议读取和对照的画布源码包括 `backend/internal/handler/user_data.go`、`backend/internal/app/resource_access.go`、`backend/internal/assets/access.go`、`backend/internal/handler/resource_delivery.go`、`web/src/services/api/user-data.ts`、`web/src/services/api/resources.ts` 和 `web/src/stores/use-asset-store.ts`。

## MatrixMedia 改造清单

2026-12-15，第 1 至 5 节已在 Windows x64、MatrixMedia 0.16.0、Electron 24.8.8 完成本地验收。操作记录与复测入口见[首期验证结果](#首期验证结果)。第 6 节由产品另行决定。

### 1. 硕米TV连接设置与隔离会话

- [x] 首期连接设置入口曾位于 `src/renderer/views/projectDetail/index.vue`。当前硕米TV连接按钮位于 `src/renderer/layout/components/Navbar.vue` 的顶部“添加媒体账号”区域，连接设置仍支持填写硕米TV网页地址和 API 地址，API 地址默认从网页地址推导为 `/api`，也支持自部署时单独指定。
- [x] 新增 `src/main/services/canvasLoginWindowManager.js` 管理硕米TV登录窗口生命周期。
- [x] 用独立的持久会话分区，例如 `persist:matrixmedia-canvas`。该分区不得与抖音、快手或其他平台账号分区共用。
- [x] 登录窗口加载用户配置的硕米TV真实登录页，启用 `nodeIntegration: false` 和 `contextIsolation: true`。限制登录导航到配置的站点和登录需要的身份提供方，防止窗口被意外导航到无关站点。
- [x] 登录后由主进程通过该分区检查 `/api/auth/session`，只向渲染层返回连接状态、用户显示名和会话有效性。
- [x] 在 `src/main/services/canvasConnectionStore.js` 保存非敏感连接配置，如站点地址、API 地址和上次确认的用户标识。Cookie 留在 Electron session 中，不复制到 Vue、localStorage、命令行参数或普通 JSON 配置。
- [x] 显式退出时先请求 `/api/auth/logout`，再清除硕米TV站点对应的会话数据和连接状态。普通关闭 MatrixMedia 时保留持久会话。

登录窗口使用 `session.fromPartition` 创建的 `persist:matrixmedia-canvas`。主进程通过 Electron `net.request` 在同一会话中检查身份。选择“切换账号”会先退出原身份，随后打开登录页，关闭该窗口后保持未登录。

### 2. 主进程 API 客户端和素材读取

- [x] 新增 `src/main/services/canvasClient.js`，封装 API 地址校验、Cookie 会话请求、当前登录用户校验、素材分页、详情查询和资源访问授权。
- [x] API 客户端只接受 MatrixMedia 持久化的站点/API 配置、分页参数和画布资源 ID。渲染进程不得传入任意网络地址或 Cookie。
- [x] API 地址校验协议、主机、路径和端口。生产连接要求 HTTPS，用户明确配置的本机开发地址可以使用 HTTP。需要带 Cookie 的请求固定绑定硕米TV的 Electron session，并限定到配置的 API origin。签名 CDN 地址不使用画布 Cookie。
- [x] 使用 Electron `net.request` 并绑定硕米TV session，例如现有 `sphAuthProbe.js` 的 `session` 和 `useSessionCookies` 配置。普通 Axios 请求不会自动读取该 session 的 Cookie。
- [x] MatrixMedia 主进程的 session 网络请求不经过浏览器 CORS，不需要将 MatrixMedia 网站地址加入硕米TV `CANVAS_CORS_ORIGINS`。登录窗口仍从配置的硕米TV站点加载实际登录页。
- [x] 素材分页首期覆盖图片、视频和文本，返回客户端所需的标题、素材 ID、类型、资源 key、MIME、大小、尺寸、时长和同步状态。
- [x] 当素材详情需要正文或其他精简掉的 metadata 时，明确调用素材详情接口。对富文本格式解析不完整的内容应提示用户检查，不要静默丢失格式。
- [x] 正确区分登录过期、素材未同步、资源非 ready、签名过期、存储源站不可下载、网络失败和用户无权访问。

### 3. 安全下载和本地缓存

- [x] 新增 `src/main/services/canvasResourceDownload.js`，使用资源 ID 申请短期下载地址，将文件流写到 MatrixMedia 本机缓存。
- [x] 缓存目录放在 `app.getPath("userData")/canvas-imports/`，按资源 ID 或安全生成的唯一 ID 分目录。使用服务端返回 MIME 和文件魔数确定扩展名，远端文件名只作为显示文本。
- [x] 下载流程采用临时文件写入、完成后原子重命名。校验类型、大小、下载超时和目标路径，失败时清理对应的 `.partial` 文件。
- [x] 对 307 等重定向逐跳检查协议与目标地址。对相同的硕米TV API origin 使用会话 Cookie。跨 origin 对象存储 URL 只使用其自身签名，不透传 Cookie 或 MatrixMedia 令牌。
- [x] 支持下载取消和进度回报。短期签名过期时重新申请签名，禁止持久化签名 URL。
- [x] 本地素材要保留到用户清理缓存，至少不能在视频发布任务仍读取文件时删除。提供缓存目录位置和清理入口或明确的容量策略。
- [x] 不将下载素材、Cookie 或签名 URL 上传到 MatrixMedia 以外的服务器。发布上传仍由用户当前选择的平台流程执行。

`src/main/services/downloadFile.js` 可参考下载进度与保存体验，`src/main/services/resolvePublishFile.js` 可参考流式下载、大小限制和失败清理。两者分别是通用下载和视频远程 URL 下载，不能直接承载需要画布 Cookie、资源签名处理和图片/文章支持的完整流程。

### 4. IPC 边界与主进程生命周期

- [x] 新增 `src/main/services/canvasIpc.js`，提供连接状态、打开登录窗口、退出、素材分页、详情和下载等 IPC。
- [x] 在 `src/main/services/ipcMain.js` 的 `Mainfunc` 中注册 IPC，并由 `src/main/services/windowManager.js` 现有初始化流程接入。
- [x] 每个 IPC handler 都用 `isInternalAppUrl` 校验调用方，拒绝登录窗口、平台窗口和外部网站发出的请求。参考 `matrix:server-token` handler 的验证方式。
- [x] IPC 参数只允许分页/筛选值、素材 ID 和所需平台类型。下载路径由主进程生成并返回，不能让渲染层指定任意路径。
- [x] 在 `src/main/index.js` 的退出生命周期关闭硕米TV登录窗口并取消未完成下载。正常应用退出不得误清已授权会话。
- [x] 账号切换必须使旧账号在途的素材请求和下载失效，避免旧身份响应覆盖新身份状态。

### 5. 桌面素材浏览与发布表单预填

- [x] 在 `src/renderer/views/videoManager/index.vue` 的发布工具栏增加“从硕米TV导入”入口，并提供连接状态、素材类型、搜索/分页、下载状态和错误提示。
- [x] 新增渲染层 API 包装，例如 `src/renderer/api/canvasIntegration.js`。前端只获取脱敏连接信息、素材数据和已验证的本地路径。
- [x] 在 `src/renderer/components/LocalVideoPublish.vue` 增加画布视频导入方法，例如 `openCanvasAsset(payload)`。预填本地视频路径、标题及可用的简介和标签，打开现有 metadata 编辑步骤。
- [x] 在 `src/renderer/components/LocalArticlePublish.vue` 增加画布文本导入方法，例如 `openCanvasArticle(payload)`。设置平台、标题、正文、标签、摘要、封面和可选本地文件后打开现有文章编辑步骤。
- [x] 图片作为视频封面或文章封面时先下载到缓存，再把本地路径交给原表单。百家号正文插图需要把画布图片资源映射为本地文件，并生成平台已有的 `![图片](本地路径)` 形式。
- [x] 检查 `textFormat` 和 `richText` 转换。首期只承诺实现并验证纯文本和 Markdown，其他格式在 UI 中提示检查或暂不支持。
- [x] 将画布文本导入头条时，遵循现有 `.docx`、`.pdf`、`.txt` 文档导入、标题校验和发布行为。测试未确认纯正文可可靠转为头条文档前，只允许已有平台支持的文件素材进入该流程。
- [x] 预填完成后仍经过原来的平台账号选择、模式确认、任务队列和发布结果回执。导入按钮本身不触发发布。

视频表单已有 `open(filePath)`，位于 `src/renderer/components/LocalVideoPublish.vue`。该方法会按新视频重置表单，因此应新增支持元数据的画布导入入口，不应通过历史重发方法 `openRepublish(payload)` 导入。文章表单有 `open()` 与 `buildArticlePayload()`，位于 `src/renderer/components/LocalArticlePublish.vue`。历史重发入口也带有旧的重发上下文，不应充当新的素材导入接口。

现有文章内容中本地插图的解析边界见 `src/main/services/upLoad/bjhArticle.js` 和 `docs/cli.md`。现有小红书视频发布器处理的是视频文件，首期图片不应作为“小红书图片笔记”能力对外描述。

### 后续体验优化

- [x] 在共享素材图库增加视频、图片、文字分类筛选和服务端分页，分类切换回第一页，并按图库入口隔离分页请求。
- [ ] 由用户人工检查两个模块中的分类筛选、素材缩略图和分页。

以下各项属于首期验收后的桌面操作复核，不改变第 1 至 5 节已记录的首期验收状态。2026-12-16，硕米矩阵顶部导航已在添加媒体账号区域提供硕米TV连接入口；账号数据和媒体平台管理均已接入共享素材图库；导入选择器显示缩略图及预览状态；缓存位于 app.getPath(userData)/canvas-imports，按当前账号、API 地址和资源 ID 校验并复用，拒绝符号链接缓存根目录。Node 20.20.2 下全量测试 110/110，主进程和渲染层构建成功；定向素材测试 6/6 通过，接近 20 GiB 上限的缓存替换回归 1/1 通过，git diff --check 通过。桌面已实际看到两处图库和导入选择器的图片/视频缩略图、硕米TV连接入口及已连接状态、连接设置和实际缓存目录位置。首次下载新建了素材文件与校验清单；重复选择同一素材后编辑表单即时打开，缓存文件数量与修改时间不变。

- [ ] 在硕米矩阵桌面端复核顶部导航“添加媒体账号”区域的硕米TV连接入口。检查登录、会话状态、切换身份、显式退出，并确认添加普通平台账号的操作可正常完成。
- [x] 在添加媒体账号区域通过顶部硕米TV连接入口打开连接设置，实际看到连接状态和本地缓存目录路径。登录、切换身份、退出与普通平台添加账号流程仍未操作。
- [x] 在“账号数据”和“媒体平台管理”实际看到硕米TV图片/视频素材图库缩略图及对应素材卡片。
- [x] 在“从硕米TV导入”选择器中实际看到图片和视频素材缩略图。
- [x] 在 1100 × 900 窄窗口打开“从硕米TV导入”，图片/视频缩略图、搜索栏、分页与取消/导入操作均可见。最高层主窗口随后检测到手动输入，本轮未进一步改变其窗口尺寸。
- [x] 桌面端首次导入同一视频后编辑表单打开并显示本地文件，缓存新增素材文件及校验清单；再次选择同一视频后编辑表单即时打开，缓存文件数量、大小和修改时间未变化。自动化用例另以新建下载服务实例验证从磁盘命中完整缓存且无授权/网络请求。
- [ ] 在不打断当前桌面应用的前提下，以隔离 Electron profile 完成真实应用重启后再次导入，核对磁盘缓存仍被复用。缓存实际位于 %APPDATA%/matrix-video/canvas-imports，即 app.getPath(userData)/canvas-imports。当前已直接证实新服务实例的磁盘复用，但本轮未关闭正在运行的桌面应用，真实应用重启仍待验。

另需核对图库与导入选择器的连接切换、会话过期、加载失败、无素材、无预览、搜索和翻页状态，并完成登录/身份切换和普通平台账号操作验收。记录素材类型、重复导入及重启后的缓存命中结果和实际缓存路径。
### 6. 发布历史来源标记

这项可在素材导入稳定后实施。

- [ ] 确认是否需要在 MatrixMedia 本地发布记录中标注硕米TV来源。
- [ ] 若实施，记录 `sourceApp`、`sourceProjectId`、`sourceAssetId` 或 `sourceNodeId` 等稳定标识。禁止记录 Cookie、签名 URL 或临时访问令牌。
- [ ] 检查记录新增和重发更新、发布回执归并、`cli history --json`、MCP `list_history` 与 CSV 导出是否完整保留这些来源字段。
- [ ] 来源字段只描述本地素材来源。若将它作为发布参数或回执语义公开，需要按仓库发布能力约定同步 CLI、MCP、GUI 展示和文档。

相关记录入口包括 `src/renderer/components/LocalVideoPublish.vue` 的新任务/历史写入处、`src/renderer/components/LocalArticlePublish.vue` 的文章记录生成处、`src/renderer/views/videoManager/index.vue` 的发布回执处理和历史导出。

## 首期验证结果

在仓库根目录用 Node 20.20.2 执行 `node scripts/run-tests.js canvas-connection-store canvas-auth-session canvas-resource-download canvas-ipc canvas-publish-prefill`，5/5 通过。IPC 用例覆盖 10 个调用入口、重复登录、切号时仍在返回的请求、在途下载、断网退出和关闭应用。下载用例覆盖签名过期后重试、类型与尺寸校验、超时和部分文件清理。

隔离窗口使用两组发布账号、两条原有历史、合成视频与图片。临时验收工具和脱敏截图曾保存在本机 e2e/artifacts/client-r3-ui/（由 Git 忽略）；脚本已在验证后清理，结果记录仍保留。下表中的桌面场景使用本机模拟素材源和 Electron 实际窗口，主窗为 1500 × 900，窄窗为 1000 × 720、缩放 110%。

| 操作 | 实测结果 |
| --- | --- |
| 从发布工具栏进入连接设置，同页切换标签，填写默认及自定义 API 地址，取消登录、登录、托盘恢复、切换身份、重启 | 首次打开聚焦网页地址。重启后显示新身份。显式退出后，素材来源显示未登录，发布账号的隔离样本仍在。 |
| 浏览、搜索、翻页、切换素材账号、会话过期 | 22 条视频分两页，空搜索有提示。未同步、处理中、失败、已删除均禁止导入。延迟列表返回后仍显示新账号，切号中断下载，过期后可重新登录。 |
| 导入视频、改标题、改封面、取消、重开本地视频 | 标题、简介和标签正确。图片下载失败或取消后保留已改标题。跨端口 307 下载收到的 Cookie 数为 0，视频和封面与样本逐字节相同。发布目标初始为空，选中一条测试账号到确认页后取消，可重新选本地视频。 |
| 导入掘金 Markdown、文章封面、百家号纯文本及正文插图 | 正文、摘要和标签与详情相符，插图引用本地缓存文件。富文本出现转为纯文本或 Markdown 的提示。取消后新建的文章标题、正文为空。 |
| 在编辑器中选择图片，再进入连接设置 | 初测时原编辑框的遮罩挡住项目详情。改为在当前选图窗口显示连接设置后，能返回选图，视频标题、文章标题均保留。关闭编辑器后遮罩数为 0。 |
| 下载中退出，再次启动 | 临时文件清理完毕，完整的缓存仍可读取。正常退出保留素材身份，显式退出清掉该身份。全程活动任务与发布 IPC 均为 0，两条历史摘要保持 `b003f064af02`。 |

另用本机硕米TV Web 构建、Go 路由和临时 SQLite 库联调；当时由临时本机验证服务脚本构建并打开站点 /login（相关脚本已在验证后清理），完成测试账号登录、回到连接页显示身份、退出登录。站点的 /traffic/events 返回 403，登录与退出成功。临时 API 验收脚本核对会话、列表、正文、下载与用户切换（脚本已在验证后清理）。图片首次授权返回 resource_access_failed，重试后图片 124651 字节、视频 286447 字节均与原文件一致。

第三方身份提供方跳转和签名分发错误使用离线用例验证，生产 OIDC、LinuxDO、微信、OSS 与 CDN 仍待部署环境复核。用户反馈已从硕米TV导入素材并通过抖音 GUI 一键发布测试；素材来源链路的生产可用性已获得用户实测反馈。平台回执、活动中心、草稿核验及窗口关闭语义见[客户端计划](./客户端重构计划.md#r4-核对队列活动中心与历史)，不据本反馈推断 OIDC/第三方登录或最终 OSS/CDN 域名均已验收。

## MatrixMedia 文件与测试

### 新增实现文件

- `src/main/services/canvasLoginWindowManager.js` 管理独立画布登录窗口。
- `src/main/services/canvasConnectionStore.js` 持久化网站/API 地址与非敏感连接状态。
- `src/main/services/canvasClient.js` 实现会话请求、素材查询和短期资源签发。
- `src/main/services/canvasResourceDownload.js` 实现流式、安全下载和缓存清理。
- `src/main/services/canvasIpc.js` 接入受限的主进程调用接口。
- `src/renderer/api/canvasIntegration.js` 包装新增 IPC。
- `scripts/test-canvas-connection-store.js`、`scripts/test-canvas-auth-session.js`、`scripts/test-canvas-resource-download.js`、`scripts/test-canvas-ipc.js`、`scripts/test-canvas-publish-prefill.js` 覆盖各自单元。
- 在 `scripts/tests.json` 登记新增脚本。

### 可参考的现有文件和测试

- 窗口与 IPC 安全可参考 `src/main/services/accountLoginWindowManager.js`、`src/main/services/windowNavigationGuard.js`、`src/main/services/ipcMain.js`、`scripts/test-window-navigation-guard.js` 和 `scripts/test-ai-content-ipc.js`。
- Electron session 请求可参考 `src/main/services/sphAuthProbe.js`。
- 凭据落盘实现可参考 `src/main/services/aiKeyStore.js` 和 `scripts/test-ai-key-store.js`。硕米TV Cookie 仍由 Electron session 保管，首期不需要另存 Cookie 或 Bearer Token。
- 视频和文章预填可参考 `src/renderer/components/LocalVideoPublish.vue`、`src/renderer/components/LocalArticlePublish.vue`、`scripts/test-local-video-publish-bt2.js`、`scripts/test-article-republish.js` 和 `scripts/test-publish-article-args.js`。
- 视频 URL 下载可参考 `src/main/services/resolvePublishFile.js` 与 `scripts/test-resolve-publish-file.js`，需要扩展到资源类型校验、画布会话和跨 origin 签名重定向。

### 硕米TV侧首期验证

首期复用现有后端合同，不需修改画布后端。实际接入时检查下列情形。

- 用已登录画布账号查询 `/api/auth/session`，并确认画布登出或会话过期后状态能正确更新。
- 分页列出个人素材库中的文本、图片和视频，并验证素材归属与类型筛选。
- 分别下载本地资源、对象存储签名资源和 CDN 资源，检查重定向过程没有把 Cookie 发到硕米TV API origin 之外。
- 验证 pending、failed、deleted 和用户无权限资源会给出明确提示，不会生成可发布本地路径。
- 验证未同步的浏览器 IndexedDB 素材不会显示成可下载素材，并提示用户先完成同步。
- 若部署使用私有 OSS 源站，检查 `/api/resources/access` 的机器可读失败原因，并在设置提示缺少的源站/CDN配置。

画布仓库相关测试包括 `backend/internal/handler/user_data_page_test.go`、`backend/internal/app/user_data_page_test.go`、`backend/internal/assets/access_test.go`、`backend/internal/app/resource_access_batch_test.go`、`backend/internal/app/resource_oss_cdn_test.go`、`backend/internal/handler/resource_delivery_test.go` 和 `web/test/user-data-sync-media.test.ts`。

## 发布契约与验证要求

- 画布连接、素材查询和下载属于 MatrixMedia GUI 导入流程，不增加视频或文章发布元数据，不改变现有 CLI/MCP 发布参数、退出码和回执。
- 如果实现中增加新的发布参数、平台支持、回执状态或历史字段，需要审查 `docs/cli.md`、`docs/mcp.md`、`docs/http-api.md`、GUI 记录展示、CLI history 与 MCP history 是否需要对应合同。
- 首期测试至少覆盖主进程会话隔离、登录状态、资源 ID 校验、重定向不泄漏 Cookie、下载类型/大小/取消/部分文件清理、跨账号切换和 GUI 表单预填。
- 交付时验证 MatrixMedia GUI 可通过硕米TV连接下载素材并打开正确发布表单。现有 GUI/CLI/MCP 发布路径继续使用同一份已下载本地素材。
- 如果改到 MatrixMedia 的发布主链路，应按仓库要求提供 GUI、CLI、MCP 等价能力的测试证据，并针对受影响平台执行 `node e2e/run.js -p <平台> --yes`。普通导入流程不自动触发平台发布。

硕米TV Cookie 会话方案不需要改写画布登录合同。后续若要求由系统浏览器授权并取得可撤销、可续期且带 scope 的桌面 Token，再单独评估画布端设备授权、Token 签发/刷新/撤销、Bearer 验证与相应文档和测试。
