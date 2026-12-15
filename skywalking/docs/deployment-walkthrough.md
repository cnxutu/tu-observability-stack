# SkyWalking 接入图与部署分步讲解

先看 [接入关系图](diagrams/agent-integration.html)，再打开 [部署决策与接入导览（Archify Story）](diagrams/deployment-story.html)。HTML 下载后用本地浏览器打开即可，不依赖部署服务器；GitHub 文件页不会直接执行 HTML。Story 默认暂停，支持“上一步 / 下一步”和四个阶段的直接跳转；进入新阶段时切换局部图，不再沿一张长图逐点移动。每步下方分成输入、动作、完成条件和异常出口四块。控件只演示流程，不执行部署命令；手动导览由本工程增强脚本提供，底图、时间轴与播放能力来自 Archify。

本页是 [部署操作手册](../DEPLOYMENT.md) 的可视化导读，依据当前工作区的 Compose、接入片段和手册整理，不是运行时拓扑自动发现，也不是服务器健康快照。图示包含尚未提交的教程与配置内容，不将其标记为某个已提交版本的源码证据。实际操作以主手册、目标配置和本次授权为准。

手动导览以颜色标识进度：**当前讲解节点为绿色，相关连线及箭头为橙色，其余节点淡化**。同一阶段保持完整图面，不逐点缩放；跨阶段切换到对应局部图。开场与结束展示阶段全貌。播放仍可使用，手动前后翻页、阶段跳转或直接选段会暂停播放，立即更新高亮与说明。高亮只表示当前讲解位置，不表示服务器健康状态，也不代表所有相邻分支都会执行。

## 接入关系

![SkyWalking 同机 Docker 接入关系：业务 JVM 内的 Agent 上报 OAP，OAP 访问 BanyanDB；浏览器和本地 AI 通过 Horizon 查询](diagrams/agent-integration.svg)

- **业务采集路径**：Agent 加载在业务 JVM 中，经同机业务 Docker 网络向 skw-oap:11800 上报；OAP 分析后访问 BanyanDB。Agent 不是独立的业务容器。
- **人工查询路径**：浏览器访问 Horizon；Horizon 通过 OAP 查询，浏览器不直连 BanyanDB。
- **AI 查询路径**：本地 AI 通过 POST /api/mcp 和专用 viewer token 访问 Horizon，复用观测数据。模型在客户端侧运行，当前不启用 Horizon 内置 AI。
- **默认网络范围**：只有 UI 发布宿主机端口，默认绑定 loopback；OAP、BanyanDB 不发布。不同宿主机的 Agent 需要另行设计受限上报入口，不能把 skw-oap 或 Docker bridge 网络名当成跨主机地址。
- **数据范围**：当前采集 Trace 与应用指标，时间型数据保留一天；没有启用 SkyWalking 业务日志采集。

## 按步骤做什么

[打开四阶段互动导览](diagrams/deployment-story.html) · [原顺序清单图](diagrams/deployment-workflow.html)

首次部署沿下表推进；已有部署从受影响步骤进入，先核实已有状态，不能无差别重跑初始化。Story 共 16 段：开场、四阶段的 14 个讲解点、结束交接。以下分支图是主要导览，原 11 步长图保留为顺序核对清单。

| 阶段 | 图上可以判断什么 | 进入下一阶段前应留下什么 |
| --- | --- | --- |
| [01 准备与路径选择](diagrams/deployment-preparation.html) | 首次部署 / 已有更新；资源不足时暂缓 | 范围、容量基线、目录归属、配置备份与发布差异 |
| [02 观测栈部署](diagrams/deployment-stack.html) | 镜像直拉 / 离线传输；凭据首次生成 / 已有保留 | 镜像身份、配置校验、目录权限、健康/登录/查询结果 |
| [03 业务探针接入](diagrams/deployment-agent.html) | 同机 / 跨主机；网络与插件条件通过后再合并 | 可达的上报入口、适用 Agent 副本、原 Compose 差异与单服务验收 |
| [04 分层验收与退出](diagrams/deployment-acceptance.html) | 验收通过 / 健康但无数据 / 业务或资源回归 | 继续接入、只读定位或定向恢复的证据，以及未决项 |

### 准备阶段：从场景而非命令开始

![准备阶段分支：首次部署和已有更新按条件进入备份，资源不足时暂缓](diagrams/deployment-preparation.svg)

已有部署不重跑账号初始化；首次部署也先核实目录是否已有文件。两条路径都需要保留恢复所需的基线，新目录记录初始状态。资源不足时停在准备阶段，不能把“能启动”当成容量验收。

### 观测栈阶段：获取方式与验收分别处理

![镜像获取分直拉和离线，在镜像核实后汇合，再完成配置、应用与观测栈验收](diagrams/deployment-stack.svg)

离线是直拉不可用时的替代路径；已核实的本机缓存可复用。下载完成不等于镜像身份已验证，容器健康也不等于业务 Trace 已可查。现有 UI/MCP 更新只应用受影响组件，避免连带重启存储和业务。

### 探针阶段：先网络，再适配，最后重建

![同机 Docker 与跨主机在网络就绪后汇合，随后完成 Agent 插件适配、原业务 Compose 合并及逐服务接入](diagrams/deployment-agent.svg)

跨主机入口是前置设计条件，并非当前模板已开放的能力。基础 Agent、MVC 6 与 Gateway 的插件选择写在该阶段说明中；通过实际版本核实后使用适用副本。每次只重建并验收一个目标服务，网关另查设备会话与重连。

### 验收阶段：三个出口，不把无数据直接当业务故障

![验收通过后交接；健康但无链路时保留证据定位；有业务或资源回归时停止扩大并定向恢复](diagrams/deployment-acceptance.svg)

“无 Trace”先沿时间窗、Agent、网络、插件与采样定位；“业务回归”才进入对应恢复评估。恢复完成也需要记录证据，不能把恢复结果写成链路验收成功。

### 操作清单与主手册索引

| 步骤 | 需要做的事情 | 完成条件 / 停止条件 | 详细入口 |
| --- | --- | --- | --- |
| 01 确认范围 | 核实目标、环境用途、观测栈目录、业务 Compose、网络、UI 入口和权限；区分同机与跨机接入 | 输入唯一明确；路径归属不明、网络/端口冲突时停止 | [主手册第 1 节](../DEPLOYMENT.md#1-确认本次输入) |
| 02 检查资源 | 工作站完成静态校验；获准后检查目标 Docker/Compose、CPU、可用内存、Swap 活动、磁盘及既有健康状态 | 有足够余量；不能把主机缓存、Swap 总量当成可用内存，也不顺手修复既有异常 | [主手册第 2 节](../DEPLOYMENT.md#2-本地审核与目标预检) |
| 03 备份与发布 | 在部署目录外备份配置、环境参数与容器基线；只发布审核文件并核对哈希 | 备份受限且可用于恢复；已有数据、Agent、日志和凭据保持 | [主手册第 3 节](../DEPLOYMENT.md#3-发布审核过的配置) |
| 04 准备镜像 | 准备固定版 OAP、BanyanDB、Horizon 镜像；核实架构、image ID 与来源 | image inspect 成功；直拉失败走离线分支，不换 latest 绕过 | [镜像准备](../DEPLOYMENT.md#4-准备镜像) / [离线传输](image-transfer.md) |
| 05 配置与凭据 | 配置观测栈 .env、一天 TTL、管理员哈希；首次生成 MCP viewer 凭据；核实目录权限 | Compose config --quiet 成功；脚本不得覆盖已有凭据，不输出 token/hash | [参数与账号](../DEPLOYMENT.md#5-创建环境参数和账号) / [MCP](mcp.md#首次部署或首次启用) |
| 06 启动观测栈 | 首次按 BanyanDB → OAP → UI 依赖启动，先检查登录、查询和实际客户端可达性 | 三组件稳定且查询正常；超时先取证，不自动重启业务 | [启动与更新](../DEPLOYMENT.md#6-启动或应用变更) |
| 07 准备探针 | 获准后校验 Java Agent 包与签名；按实际 JDK/框架选择基础或独立插件副本，准备日志目录 | Agent 可加载、目录可读写；MVC 6 / Gateway 插件不能污染共享基础目录 | [Agent 准备](../README.md#部署前检查与准备) / [插件与接入](../README.md#启动观测栈与业务接入) |
| 08 合并业务配置 | 按键追加 Agent 环境项和挂载，业务 .env 提供 SKW_ROOT；保留镜像、原 JVM 参数、端口、网络和制品 | 解析差异只有获准变更，保留已有 JAVA_TOOL_OPTIONS；不把讨论中的可选开关当成现成配置 | [业务改动与新增服务指南](product-compose-changes.md#后续新增一个-docker-服务需要改哪里) |
| 09 逐服务重建 | 在获准中断窗口，使用原业务 Compose 的服务名执行 up -d --no-deps；逐个验收再继续 | 不先 down、不用 restart 应用新环境；网关需检查设备会话和消息恢复 | [业务接入操作](../README.md#启动观测栈与业务接入) |
| 10 验收与回退 | 用安全只读请求确认实际 Span 和时间窗；检查资源、错误与非目标容器；验证 MCP 认证和真实查询 | 健康、Trace 与业务无回归分别验证；失败即停止扩大接入并定向恢复 | [验证与交接](../DEPLOYMENT.md#7-验证与交接) / [回滚](../DEPLOYMENT.md#8-停止与回滚) |
| 11 留存交接 | 记录版本/哈希、备份、更新组件、资源与查询证据，列明未验证项 | 真实地址及凭据路径只放受限本机记录；无等负载对照不宣称 Agent 精确增量 | [交接表](../DEPLOYMENT.md#7-验证与交接) |

顺序清单第 10 步只有验证通过才通往成功交接；阶段分支图把“无数据定位”和“回归后恢复”分别画成出口，三种结果都要记录各自证据，不表示每次部署都执行回退。

## 两个部署目录如何分工

| 位置 | 维护内容 | 接入一个业务服务通常涉及什么 |
| --- | --- | --- |
| 观测栈目录，例如 /home/data/skw | compose.yaml、config、独立 .env、data、secrets、Agent 制品与日志 | 复用已验证 Agent，新增该服务日志目录；不因新增业务服务就重建存储 |
| 业务部署目录，例如 /home/data/product-compose | 原 docker-compose.yaml、业务 .env 与原有制品/挂载 | 在目标服务追加 Agent 环境项和挂载，按需补 SKW_ROOT，再只重建目标服务 |
| 本地 AI 客户端 | MCP URL、认证环境变量与受限令牌文件 | 配置客户端能访问的 UI MCP 地址；不把管理员密码或 token 放到仓库 |

上面的路径是部署示例，不能据此推断新机器路径、权限或运行状态。业务 Compose 与观测栈的 .env 不会互相自动继承。

## 图示维护与重新生成

使用 Archify：来源 [tt-a1i/archify](https://github.com/tt-a1i/archify)，本次工具源码版本 3383334ae2d443457af080e4f611e94c26cf12a6。工具仅用于本机文档生成，不加入部署镜像，不要求目标服务器安装 Node.js。

可编辑源文件：

- [接入关系 JSON](diagrams/agent-integration.json)。
- [部署流程 JSON](diagrams/deployment-workflow.json)：节点 explanation 包含动作与条件。
- [分步讲解 JSON](diagrams/deployment-story.json)：场景、锚点和中文说明。
- 四份阶段分支图：[准备](diagrams/deployment-preparation.json)、[观测栈](diagrams/deployment-stack.json)、[探针](diagrams/deployment-agent.json)、[验收](diagrams/deployment-acceptance.json)。
- [Story 多图编排](diagrams/deployment-choreography.json)：四个视图、16 段时间轴和高亮节点；与讲解 JSON 保持段序一致。

手册更新时先核实真实配置，再同步 JSON、HTML 和 SVG，保留组件关系方向、授权边界与失败条件。不要直接编辑压缩后的生成 HTML。普通、具备必要文件系统能力的终端可按下方命令重新生成；archify_skill_dir 替换为实际安装路径，工作目录为本工程根目录：

~~~powershell
$archify_skill_dir = '<Archify 安装目录>'
node "$archify_skill_dir/bin/archify.mjs" finalize architecture skywalking/docs/diagrams/agent-integration.json skywalking/docs/diagrams/agent-integration.html --quality showcase --json
node "$archify_skill_dir/bin/archify.mjs" finalize workflow skywalking/docs/diagrams/deployment-workflow.json skywalking/docs/diagrams/deployment-workflow.html --quality showcase --json
foreach ($phase in @('deployment-preparation', 'deployment-stack', 'deployment-agent', 'deployment-acceptance')) {
    node "$archify_skill_dir/bin/archify.mjs" finalize architecture "skywalking/docs/diagrams/$phase.json" "skywalking/docs/diagrams/$phase.html" --quality showcase --json
    if ($LASTEXITCODE -ne 0) { throw "阶段图生成失败：$phase" }
    node "$archify_skill_dir/bin/archify.mjs" export-svg architecture "skywalking/docs/diagrams/$phase.json" "skywalking/docs/diagrams/$phase.svg" --theme light --quality showcase --json
    if ($LASTEXITCODE -ne 0) { throw "阶段图导出失败：$phase" }
}
node "$archify_skill_dir/bin/archify.mjs" story stage skywalking/docs/diagrams/deployment-choreography.json skywalking/docs/diagrams/deployment-story.html --json
node scripts/enhance-archify-story.mjs skywalking/docs/diagrams/deployment-story.html skywalking/docs/diagrams/deployment-story.json
node "$archify_skill_dir/bin/archify.mjs" export-svg architecture skywalking/docs/diagrams/agent-integration.json skywalking/docs/diagrams/agent-integration.svg --theme light --quality showcase --json
node "$archify_skill_dir/bin/archify.mjs" export-svg workflow skywalking/docs/diagrams/deployment-workflow.json skywalking/docs/diagrams/deployment-workflow.svg --theme light --quality showcase --json
~~~

每条命令成功后再执行下一条；发生校验或输出冲突时先检查证据，不覆盖其他人的文件或伪造成功回执。

本次 Windows 沙箱禁止 Archify 安全发布流程所需的硬链接，finalize 未完成。图示使用同版 Archify 的内存编译/渲染接口生成，执行 schema、布局、HTML/SVG 结构检查，Story 检查步骤与实际节点引用；这些结果不等同于官方 finalize 全流程通过。浏览器显示与交互的实际核验结果见 [本次验证记录](../../docs/verification.md)。
