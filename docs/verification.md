# 本地验证记录

日期：2026-12-15。对象：本仓库首期 SkyWalking 模块的本地未提交文件。

## 已完成

| 验证 | 结果 | 覆盖范围 |
| --- | --- | --- |
| npm ci --ignore-scripts | passed | 使用锁文件安装唯一的 YAML 校验依赖 |
| npm test | passed，7 项 | YAML、Compose 正反例、网络/端口、持久化路径、必填参数、账号变量、业务配置合并 |
| git diff --check 及逐个新增文件的 no-index --check | passed | 空仓库中的新增文件也检查空白问题 |
| 忽略规则 | passed | .env、Agent、运行数据、日志和下载目录被忽略；.env.example 可入库 |
| 人工实现审查 | completed | 对照会话确认边界检查版本、目录、权限准备、日志轮转、重建和回滚说明；没有修改业务工程 |

本机工具：Node.js 24.18.0、Docker Compose 5.1.3。测试仅调用 compose config，不需要 Docker 引擎。CI 定义使用 Node.js 22 与 runner 的 Compose，尚未在 GitHub 运行。

账号变量用人工构造的非认证测试字符串，不是可用哈希。已通过 Compose --environment 验证美元符号保留，并根据 Compose canonical 输出的转义规则检查渲染结果；不代表真实登录成功。

## 外部来源核实

- OAP 11.1.0 的 bydb.yml 默认接受 BanyanDB API 0.11；BanyanDB 0.11.0 官方 API 映射为 0.11。
- Agent 9.8.0 官方 JDK 支持覆盖 Java 8，接入示例使用的日志和参数采集变量在 agent.config 中存在。
- BanyanDB 四类 root-path 参数、Horizon 配置和运行路径已对照固定 tag 源码。BanyanDB 镜像基于 BusyBox，探针采用其 wget；探针在实际发布镜像中的运行仍待确认。
- Horizon UI 1.1.0 的公开镜像 manifest 查询成功，包含 Linux amd64/arm64。
- Agent TGZ、SHA512、ASC 三个官方归档地址的 HEAD 均返回 HTTP 200；没有下载制品或完成签名验证。
- Docker Hub 的 OAP/BanyanDB manifest 查询超时，不能确认当前网络能拉取对应镜像。

## 尚未执行与部署门槛

本机 Docker Linux 引擎未运行，本轮没有启动引擎或容器，也没有连接服务器、修改业务 Compose、提交或推送。

以下结论仍须在后续批准的运行验证中取得证据：

1. 目标主机架构与镜像获取、UI 原生 argon2 哈希生成和登录、各组件真实启动及健康探针。
2. 数据目录和 Agent 日志目录权限、业务 Java 进程成功加载 Agent、OAP 的 DNS 和 gRPC 可达性。
3. 一个安全只读业务请求的 trace、实际 JDBC/客户端 span、接入前后业务和资源基线。
4. 重建容器后查询保留期内 trace，证明全部必要数据已持久化；TTL 与实际磁盘增长需持续观察。

结论：本地配置和静态验证已完成，可进入人工审核；尚未达到“已部署”或“trace 已跑通”的证据标准。

## 后续开发环境部署验证（2026-12-15）

在本地初次交付后，经用户授权完成镜像准备及观测栈部署。本节补充实际结果；以上本地验证记录保留为当时证据。运行目标的主机、连接、路径及凭据只保存在本地/目标环境，不写入工程。

部署定义来自提交 81c59c5，实际配置为 OAP 11.1.0、BanyanDB 0.11.0、Horizon UI 1.1.0。没有接入业务 Agent，也没有修改业务 Compose 或重建业务服务。

| 验证 | 结果与边界 |
| --- | --- |
| 镜像准备 | passed：三个 Linux amd64 镜像就绪；OAP/BanyanDB 归档传输 SHA256 及导入 image ID 一致 |
| Compose 配置 | passed：远端 config --quiet 成功；使用已有镜像启动，没有重新拉取 |
| 组件启动 | passed：BanyanDB、OAP、UI 均 running/healthy，检查时重启次数为 0 |
| UI HTTP | passed：首页及 /api/health 返回 200 |
| UI 认证 | passed：远端随机密码生成、Argon2id 哈希、登录与会话校验成功；密码及环境文件权限 0600 |
| OAP 查询 | passed：从 UI 容器执行 GraphQL 查询，返回版本 11.1.0-d34eff2、层列表与 GENERAL 服务数 0 |
| 网络边界 | passed：只有 UI 发布到宿主机 loopback，OAP/BanyanDB 无宿主机端口绑定 |
| 数据路径 | passed：绑定目录中已生成 measure、property、stream、trace；尚未执行带 trace 的重建恢复试验 |
| 业务隔离 | passed：业务容器启动时间未变，原有 unhealthy 状态保留，没有作为本轮问题修改 |

空载单次资源采样：BanyanDB 约 244 MiB、OAP 约 1.77 GiB、UI 约 108 MiB；不是业务负载下的容量或稳定性结论。

启动日志观察：OAP 出现两条 swversion 日志格式符错误，以及不支持 VirtualThreadScheduledExecutor 指标绑定和重复 Gauge 注册的告警。查询验证成功，暂未修改上游日志或指标配置；后续负载验证继续观察。没有观测到 BanyanDB ERROR 级日志。

当前结论：观测栈已部署且基础功能验证通过。真实业务 trace、跨调用传播、业务性能影响以及 trace 持久化恢复仍未验证，需要后续业务 Agent 接入和安全测试请求。

## UI 指定内网 IP 访问验证（2026-12-15）

用户明确批准内网访问后，先在本地工程增加 UI_BIND_IP 参数并通过静态校验，再同步到部署环境，仅重建 UI。工程模板保留 127.0.0.1 默认值，实际节点 IP 只写入远端本地 .env。已备份原 Compose、环境模板、UI 配置与实际 .env；实际 .env 权限仍为 0600，账号凭据保持不变。

| 验证 | 结果与证据 |
| --- | --- |
| 变更前基线 | passed：npm test 原有 7 项通过，已记录相关容器 ID 和启动时间 |
| 本地配置校验 | passed：npm test 7 项通过；覆盖指定 IP、缺省 loopback、端口和哈希插值 |
| 配置一致性 | passed：Compose、环境模板、Horizon 配置三个本地/远端文件 SHA256 一致 |
| 远端 Compose | passed：配置解析成功，仅 UI 端口绑定变化，OAP/BanyanDB 定义及 UI 凭据环境保留 |
| UI 重建 | passed：仅更新 ui，随后 running/healthy；未拉取新镜像 |
| 本机内网直连 | passed：绕过本机 HTTP 代理，直接访问节点 IP 的首页和 /api/health，均返回 200 |
| 内网地址认证 | passed：通过相同内网 URL 与 Origin 登录及会话校验均返回 200；匿名 /api/auth/me 返回 401 |
| 影响范围 | passed：OAP、BanyanDB、业务容器 ID 与启动时间均与变更前相同；业务既有 unhealthy 未修改 |
| 发布边界 | passed：UI 只绑定指定内网 IP；OAP/BanyanDB 仍无宿主机端口发布；未改防火墙 |
| 自查 | passed：git diff --check 通过，变更限于绑定参数、相关说明、测试及验证记录 |

结论：当前工作站可通过节点内网 IP 直接访问 UI，登录验证通过。其他网络客户端的可达性取决于其路由和防火墙，未逐台验证。仍使用 HTTP；本次没有引入 HTTPS、接入业务 Agent 或验证真实业务 trace。配置和验证记录保留为本地未提交改动。

## 部署手册整理验证（2026-12-15）

新增模块内 DEPLOYMENT.md 和 docs/image-transfer.md，根 AGENTS.md 与两级 README 均提供按任务进入的导航。手册覆盖输入确认、预检、首次/已有部署分支、镜像直拉/离线导入、账号与权限、启动、内网访问、验收和回滚，并区分观测栈与业务 Agent 的授权和完成标准。

验证：npm test 7 项通过；本地 Markdown 链接及锚点 18 处检查通过；git diff --check 与两份新增文档的 no-index 空白检查通过。人工对照现有 Compose 和本次实际部署证据核对命令及参数。尝试 Git Bash 的 bash -n 时进程被本机权限限制阻止（NtCreateDirectoryObject / 0xC0000022），因此未取得 Bash 自动语法检查结果；手册中的完整新机流程及账号示例未重新执行。本次只维护本地文档与入口，没有访问或修改远端，也没有提交或推送。

## 巡检服务 Agent 接入验证（2026-12-15）

用户授权备份业务 Compose 并实施。先备份 Compose 和运行基线，核对业务镜像 ID、有效入口、环境参数、已有挂载及外置 app.jar 的修改时间和 SHA256。目标原本没有业务 .env，本次新增的 .env 只提供 SKW_ROOT，权限 0600；Compose 同样保持 0600。未修改业务源码或切换业务制品。

Agent 9.8.0 通过本地及远端 SHA512 校验，Apache 官方 KEYS 中的签名公钥验证 ASC 成功，签名指纹 D360AB2AB20B28403270E2CBE8608938DB25E06B。在相同业务镜像、无网络的临时 JVM 中先验证 Agent 加载，再追加环境项与只读 Agent/可写日志两个挂载。完整 Compose 解析差异证明其余服务和原参数保持。

仅重建 b-inspection-platform，应用启动完成，重启次数为 0。Flyway 报告 schema up to date / No migration necessary。业务原健康检查路径仍返回 404，既有 unhealthy 保留；未登录只读查询仍为 HTTP 200、业务码 401，与接入前一致。

- OAP 中出现 b-inspection-platform 服务；Agent 日志采样 ERROR 和 Exception 均为 0。
- 安全只读测试端点可查到 2 条 Tomcat HTTP 入口 trace，未使用鉴权绕过，不保存业务返回。
- 实际业务流量抽样 5 条 trace：可见 RocketMQ 消费、MySQL JDBC、Feign、Redisson 与定时任务 span，抽样错误 span 为 0；不代表所有业务均无错误。
- 当时 20 个业务容器中只有 b-ins 被重建，三个观测组件均未重建，业务镜像 ID 未变。
- 单次资源采样：业务约 1.52 GiB、OAP 约 1.85 GiB、BanyanDB 约 253 MiB、UI 约 124 MiB；未执行性能压测。

查询过程中，保存完整响应的命令曾被平台自动审批拦截且未执行，后改为仅输出聚合验收摘要的查询。API 与时区适配见模块部署手册，未修改采集配置来掩盖查询差异。

结论：巡检单服务的真实采集、上报、存储和查询已通过。下游内部 span、跨服务传播、持续负载和 trace 重建恢复仍需分别验证。回滚以部署机受限目录内的本次备份为准，仅恢复此次 Agent 配置并重建该服务，保留日志和观测数据。

## IoT 服务与网关接入验证（2026-12-15）

巡检测试通过后，用户授权继续接入 c-iot-server 与 c-iot-gateway。两个目标运行服务 c-iot、c-iot-gateway 原本均在运行，实际健康接口为 UP；没有依据历史快照启动已停止服务。变更前单独备份当前 Compose、.env、20 个业务容器基线、目标镜像和外置 app.jar 摘要。核对业务环境、有效入口、原挂载、镜像标签与运行 ID 一致，挂载 JAR 早于容器启动。未更新任何业务制品或协议配置。

复用已验证签名的 Agent 9.8.0，分别在两个业务镜像做无网络 JVM 加载测试并通过。两个服务的 Agent 名称与日志目录各自独立。完整解析比较证明只追加 Agent 环境项和两个挂载，巡检及其他业务定义不变。按 c-iot 启动和上报验证通过后，再重建网关的顺序实施。c-iot 原有 TDengine/MySQL 初始化入口保持，Flyway 日志报告无待执行迁移。

| 验证 | 结果与边界 |
| --- | --- |
| 服务状态 | passed：c-iot 为 running/healthy；网关无 Docker healthcheck，但 HTTP /actuator/health 返回 200/UP；两者重启次数 0 |
| 采集注册 | passed：OAP GENERAL 列表包含 b-inspection-platform、c-iot、c-iot-gateway |
| IoT trace | passed：抽样可读 MQ 收发、JDBC、HTTP/Feign 和缓存 span |
| 巡检/IoT 关联 | passed：一次抽样 8 条中 3 条同 trace 包含两个服务；后续 50 条中有 15 条包含两者 |
| 网关/IoT 关联 | passed：网关 12 条样本中 5 条同 trace 包含两者；该批样本错误 span 为 0 |
| 单条三服务 trace | not verified：本次样本未捕获三个服务同时出现，不将两段关联当成完整设备链路保证 |
| Agent 日志 | 网关采样无 ERROR；c-iot 初始化时有 1 条 Druid PoolingAddDruidDataSourceInterceptor / URLParser 空指针，健康与采集仍成功，未修改插件掩盖该异常 |
| 巡检错误 span | 抽样 3 条错误均为原有 /actuator/health，与接入前已存在的 404 探针一致；未修改探针 |
| 变更隔离 | passed：对比本次接入前 20 个业务容器，只重建 c-iot 与 c-iot-gateway；巡检与观测组件保持 |
| 容量 | 单次采样 c-iot 约 1.10 GiB、网关约 778 MiB、OAP 约 1.86 GiB、BanyanDB 约 389 MiB，不是性能承诺 |

当前结论：三个服务均已接入，形成两段有实测证据的跨服务关联。协议设备重连、单事件贯穿三服务、持续性能和持久化恢复未完整验证；没有触发设备控制或伪造设备事件。Druid 拦截异常与既有健康探针错误保留为后续独立问题，不扩大为业务代码改造。IoT 接入示例已保存在模块 examples/iot-agent.patch.yaml；配置、手册与验证记录仍为本地未提交改动。

## 统一一天保留期（2026-12-15）

用户要求保留时间统一一天，暂不接入日志采集。本地修改环境模板、Compose 默认值和说明，现有 7 项静态校验通过后，同步目标环境。先备份 Compose、实际 .env 和环境模板，再按键将现有五个 TTL 参数设为 1，并补齐 bydb.yml 其他时间型分组的 TTL 映射。小时/日指标与 metadata 的分段周期同步设为 1 天，避免默认 5/15 天分段大于保留期。所有其他 Compose 服务定义及原有凭据保持。

仅重建 OAP，随后 running/healthy、重启次数 0。日志显示 11 个 sw_* 分组完成更新。通过 BanyanDB 实际 /api/v1/group/schema/lists 回读确认：全部 11 个时间型分组 TTL=1 DAY，segmentInterval=1 DAY；包括 trace、Zipkin/OTLP、records、各日志记录组、分钟/小时/日指标和 metadata。sw_property 与系统 _deletion_task 没有时间型 TTL，保留管理数据语义，不强行清理。

验证：UI /api/health 返回 200；OAP GraphQL 返回三个业务服务，最近时间窗抽样 3 条 trace 可查询。对比变更前容器 ID，只有 OAP 改变，UI、BanyanDB 和三个业务容器均未重建。没有新增日志收集器、日志上报配置或改变文件日志轮转。保留期生效不代表已实测跨一天的过期删除；BanyanDB 后台按分段生命周期清理，删除后不能靠调大 TTL 恢复。

## 业务部署文件改动说明（2026-12-15）

基于当前会话已取得的远端执行、备份和差异比较证据，整理模块 docs/product-compose-changes.md，并从 README/DEPLOYMENT 建立入口。实际业务目录变更为修改 docker-compose.yaml 的三个服务、首次新增仅含 SKW_ROOT 的 .env，没有删除原有业务文件；观测栈改动与业务改动分别列明。文档提供下一服务接入所需文件、10 个环境项、两个挂载、目录与网络条件、重建和回滚边界。

本次只新增说明与导航，未再访问远端，也未修改配置或接入片段。已核对三个服务及环境项/挂载数量与 YAML 片段一致；25 处本地 Markdown 链接/锚点、已跟踪差异及新增说明的空白检查通过。此前运行与静态验证结论保持，不将本次文档校验表述为重新执行部署。

## 视频、系统、标签与统一网关接入（2026-12-15）

用户授权继续接入四个运行服务。先在目标机受限目录备份当前业务 Compose、.env、全容器基线和目标镜像 ID。四服务 Compose 环境项、有效入口、命令、原挂载与运行容器一致，镜像标签仍指向原 image ID。均从镜像中的分层应用启动，没有 external/app.jar；不以当前本地源码或旧 JDK 描述替代实际运行事实。分别在原业务镜像完成无网络 JVM Agent 加载测试后，追加 10 个环境项、只读 Agent 和独立可写日志挂载，完整解析验证非目标服务与原参数不变。

按视频、系统、标签、统一网关顺序逐个重建。视频实际 Java 21 / Boot 3.4.4 / MVC 6.2.5 / Tomcat 10.1.39：基础 Agent 可上报定时任务，但 HTTP 需启用 MVC 6.x optional 插件，因此新建 -spring6 副本并只对该副本添加插件，视频额外重建一次。统一网关实际 Gateway 3.1.9 / WebFlux 5.3.39，独立 -gateway 副本仅启用 Gateway 3.x 插件；未叠加 WebFlux server 或 Netty HTTP 插件。系统和标签复用基础 Agent，已运行服务的 Agent 目录未被改动。

| 验证对象 | 实际结果 |
| --- | --- |
| 视频 c-video-center | running/healthy、重启次数 0；原健康接口 HTTP 200、业务码 0；MVC 6 适配后查到 3 条 HTTP/Tomcat trace，样本错误 span 为 0 |
| 系统 c-system | running/healthy，健康 UP、重启次数 0；真实 HTTP、JDBC、缓存 span 可查；5 条样本中 3 条含 c-system/c-iot/c-iot-gateway，样本错误 span 为 0 |
| 标签 c-tag | running/healthy，健康 UP、重启次数 0；15 条样本可查 HTTP、JDBC、缓存 span，样本错误 span 为 0 |
| 统一网关 c-gateway | 原无 Docker healthcheck，应用健康接口 HTTP 200/UP、重启次数 0；2 条样本包含 c-gateway/c-system 和 WebFlux 客户端 span，无错误 span |
| Agent 日志 | 四个 Agent 各自最近 1800 行采样 ERROR/Exception 为 0 |
| 变更隔离 | 全容器 ID/StartedAt 对比只有本次四个服务变化；原三个业务服务、BanyanDB/OAP/UI 均未重建；四个业务 image ID 均保持 |
| 采集服务数 | OAP GENERAL 查询包含全部七个目标业务服务 |
| 本地配置验证 | npm test 增加公共服务合并及独立 Agent 目录检查，8 项通过；28 处文档链接/锚点、已跟踪差异及新增片段空白检查通过 |

视频启动期间有 config/jwk.json 读取失败的应用错误，文件存在，原因本次未诊断；健康与 trace 验收通过不替代鉴权正确性或媒体业务测试，没有自动改动 JWK 或鉴权参数。系统、标签 Flyway 日志均显示无待执行迁移。统一网关测试的未知/无权限路径返回业务码 404，不将其当作成功转发的证据，跨服务结论来自实际可查询 trace。

单次采样：视频约 1.11 GiB、系统约 985 MiB、标签约 798 MiB、统一网关约 605 MiB、OAP 约 1.89 GiB、BanyanDB 约 364 MiB；不是持续性能或容量结论。没有发起设备控制、媒体播放、权限写入或生产数据操作；SIP/媒体会话、鉴权业务和所有路由完整性未专项验证。日志集中采集仍未接入，一天保留配置保持。

公共服务接入片段及文件变更指南已同步到本地工程，实际备份和脱敏结果保存在目标机本次备份目录。所有本轮本地改动未提交或推送。

## GENERAL 中文显示名称调整（2026-12-15）

用户批准先修改本地工程再更新 UI。保存 Horizon UI v1.1.0 官方完整 general.i18n.zh-CN.json，仅将 alias 从“普通应用”改为“设备巡检平台”，Compose 新增只读单文件挂载到 /app/bundled_templates/layers/general.i18n.zh-CN.json，继续使用 readonly 模板模式。远端与原镜像模板 JSON 结构对比证明只有 alias 变化，其他翻译保持。GENERAL 层 key、七个服务名、数据和权限不变，中文菜单和页面层标题共用该显示名；不是产品分组或访问隔离。

本地 npm test 9 项通过，包含中文模板与只读挂载检查。远端先备份原 Compose、UI 配置、镜像内原中文模板和所有容器 ID/StartedAt；解析对比确认只新增 UI 模板挂载，随后仅重建 UI。重建后 running/healthy，登录返回 200；带 X-Horizon-Locale: zh-CN 的 /api/menu 返回 GENERAL 名称“设备巡检平台”、服务数 7、OAP reachable=true；英文返回 General Service、服务数 7。已验证菜单数据接口，未执行浏览器截图检查。

本地/远端中文 JSON 文件 SHA256 一致，为 379d31b5897b1b3b6267b02ad874f0187b74c419a5804632a705a1131ec7b118。对比全容器基线，仅 skw-ui-1 的 ID 和启动时间变化，模板挂载为只读；未重建 OAP、BanyanDB 或业务服务。UI 重建清空旧内存会话，需重新登录或刷新。部署手册已补充首次发布该文件的要求。此次改动未提交或推送。

## 启用只读 Horizon MCP（2026-12-15）

用户授权启用现有服务器的 MCP 并提供本地 AI 连接方法。先核实 SSH 路由、现有 UI/OAP/BanyanDB 健康状态，备份 Compose、Horizon 配置、.env 和全容器 ID/StartedAt/image 基线；实际地址、备份路径与凭据路径只保存在受限本机交接记录。

Horizon 配置启用 MCP，新增仅有内置 viewer 角色的 mcp-viewer 用户；随机独立密码仅生成哈希后丢弃。Compose 新增 HORIZON_MCP_VIEWER_HASH 和只读凭据目录挂载。脚本生成随机 API token，服务端凭据清单保存 SHA-256 摘要、角色上限及 90 天有效期，原始分发件权限 0600，经 SSH 传输到当前工作站受限目录；令牌和哈希未输出或纳入 Git。内置 AI、日志采集和业务 Agent 配置没有改变。

| 验证项 | 实际结果 |
| --- | --- |
| 本地静态验证 | npm test 9 项通过，覆盖 viewer 配置、缺少独立哈希拒绝渲染及只读凭据挂载；git diff --check 通过 |
| 初始化脚本 | Windows python 命中不可运行系统别名；在目标机 Python 3 语法检查通过并成功初始化；重复运行拒绝覆盖，.env 与原始令牌文件哈希未变 |
| 生效配置差异 | 新旧完整 Compose 解析对比，仅 UI 新增 viewer 哈希与只读凭据挂载；发布文件 SHA256 与本地一致 |
| 容器更新 | 仅重建 UI，running/healthy，image ID 保持；全容器比较只有 UI 的 ID/StartedAt 改变，业务/OAP/BanyanDB 保持 |
| 认证 | 匿名与错误令牌 POST /api/mcp 均为 401；专用 token 的 /api/auth/me 为 200 且 roles 仅 viewer；原管理员登录和会话均为 200 |
| MCP 协议 | initialize 成功，协议 2025-03-26，server skywalking-horizon 1.1.0，tools/list 返回 29 个工具 |
| 本机实际访问 | Windows 工作站绕过代理直连，check_horizon_health、list_services、show_traces 均成功；c-tag 最近 60 分钟返回 10 条带 Span 的 Trace，未输出 SQL/参数/业务内容 |
| 客户端接入边界 | 已准备本机 Codex TOML 片段和令牌文件；未修改全局 Codex 配置，未将 MCP 动态注入当前对话，不把 HTTP 协议 smoke 表述为 Codex 客户端已连接 |

新增 [MCP 初始化与连接手册](../skywalking/docs/mcp.md) 和模块初始化脚本，并更新首次部署入口。实现审查核对凭据不覆盖、令牌只存摘要、角色上限、目录权限、镜像固定、不拉镜像及仅 UI 更新边界。内网 HTTP 不加密 bearer token，客户端可用 SSH 隧道或 HTTPS；viewer 不是产品间数据隔离。此次改动未提交或推送。

## Archify 接入图与部署分步讲解（2026-12-15）

用户要求将接入关系图和每步操作讲解加入部署教程。本轮只修改本地教程、图示源文件/产物和文档增强脚本；未访问或修改服务器，未调整运行配置，保留此前未提交改动。新增 skywalking/docs/deployment-walkthrough.md，从根 README、模块 README 和 DEPLOYMENT.md 建立入口。

图示使用 Archify 官方源码 3383334ae2d443457af080e4f611e94c26cf12a6，依据当前工作区教程与配置编写，不标记为已提交源码证据或实时运行拓扑。接入图区分 Agent 上报、Horizon 查询和本地 AI MCP 路径；说明默认仅发布 UI、跨主机需要另行设计上报入口、业务和观测栈 .env 分开维护、未启用日志采集。部署流程包含范围/容量/备份/镜像/凭据/启动/Agent/合并/重建/验收/交接，失败只定向回退。

交付两份 Archify 原生交互图、两份样式内嵌静态 SVG、原生 Story Stage 和三个 JSON 源文件。scripts/enhance-archify-story.mjs 在原生 Stage 上增加上一步/下一步、完整操作说明和默认暂停；不修改 Archify 包，不执行部署命令。Story 为 14 段，保留异常回退的条件语义。

| 验证项 | 实际结果 |
| --- | --- |
| Archify finalize | 未通过：Windows 沙箱的 fs.link 返回 EPERM，无法安全发布校验记录；独立 validate 的临时 HTML 发布也受同类限制。不将其表述为完整发布或官方浏览器门禁通过 |
| 替代编译与结构检查 | 使用同版 Archify 内存编译/渲染接口及原有 schema、布局校验器；两图各 9 项 HTML/SVG 检查通过、composition issues 为 0，Story schema 和实际节点引用检查通过；未修改或关闭校验器 |
| 静态视觉检查 | 将两份内嵌样式 SVG 以 1000px 宽栅格化后实际查看，核对中文、连线、节点顺序与第 10 步通过条件；这是静态 SVG 检查，不是浏览器截图 |
| Story DOM smoke | JSDOM 中加载原生 Stage 与增强脚本；14 段逐步前进、后退、首尾限制、直接选段、默认暂停及完整说明通过，脚本错误为 0。SVG 动画与布局 API 使用替身，不据此声明真实浏览器显示通过 |
| 真实浏览器 | not executed：Playwright 启动 Chrome 时 crash server failed to launch 并退出；可用的浏览器控制工具也因 helper 路径缺失无法启动 |
| 本地文档与静态验证 | 53 处本地链接/Markdown 锚点通过，三份 HTML 内嵌 JSON/JavaScript 语法通过，现有 npm test 9 项通过，git diff --check 通过 |

操作指令、完成条件和停止条件已对照现有主手册；HTML/JSON 不包含真实节点 IP、令牌、哈希或业务 payload。渲染和 DOM 检查依赖保存在本机工具目录，未加入工程运行依赖。本轮没有 commit、push 或部署；真实浏览器中播放、文字排版和导出视频仍需后续人工或可用浏览器验证。

## 部署导览增加阶段分支（2026-12-15）

用户反馈原图偏线性。本轮将导览丰富为四份阶段分支图：准备阶段区分首次/更新/条件不足；观测栈区分直拉/离线并汇合到镜像核实；探针接入区分同机/跨机，入口就绪后再适配插件与合并配置；验收区分通过/无数据定位/业务或资源回归后的恢复。原 11 步长图保留为顺序清单，不再作为主要动态讲解图。

Story 更新为四视图、16 段（开场、14 个讲解点、结束），底图随阶段切换。新增四阶段跳转导航，每个讲解点展示输入、动作、完成条件与异常出口四张说明卡；保持默认暂停、前后翻页与直接选段。增强控件尊重原生导出锁定状态，不能在视频导出期间改动时间轴。新增 deployment-choreography.json 保存多图编排，中文讲解仍由 deployment-story.json 维护；两者顺序对应。

四份阶段图使用同版 Archify 内存编译与原校验器生成，每份 9 项 HTML/SVG 结构检查通过、composition issues 为 0；Story schema、四视图节点引用与时间轴编排检查通过。探针图从过高的初版布局调整为两行，节点、边、标签与含义保持；静态 SVG 以 1100px 宽栅格化，实际查看四份图的文字、分支与汇合，方向与现有教程一致。

JSDOM 交互检查通过：16 段前后翻页、首尾限制、四阶段直接跳转与当前阶段标识、四类说明内容同步、原生选段、初始暂停和导出锁定，脚本错误为 0。65 处本地链接/Markdown 锚点通过，7 份 HTML 内嵌 JS/JSON 语法通过，现有 npm test 9 项通过，git diff --check 通过。

这仍是 DOM 模拟与静态图检查，未重新宣称真实浏览器布局/动画/视频导出通过；此前记录的浏览器启动与 Archify 硬链接发布限制仍适用。本轮仅修改本地教程图示及增强脚本，不访问服务器、不修改部署配置、不提交或推送。

## 手动导览改为稳定图面与颜色高亮（2026-12-15）

用户要求下一步时突出当前节点和路径，而非只放大。确认原 deployment-choreography.json 每步 focus 触发 Archify 镜头缩放，本轮移除该编排中的镜头 focus；讲解 JSON 保留各步节点选择，增强脚本按 view 和 node id 实现强调。默认暂停，手动下一步/上一步/阶段跳转/直接选段即时更新绿色节点、橙色路径与箭头、其他节点淡化；同阶段保持完整图面，跨阶段切换局部图。开场/结束清除节点强调，保留全貌。

播放功能保持，颜色提示跟随步序。暂停时固定当前视图、不依赖刚 seek 到的淡入帧；原生视频导出锁定期间清除阅读高亮并恢复原箭头，避免改变导出帧，结束后恢复阅读状态。高亮表示讲解位置，不代表健康状态或实际执行某条分支；教程已注明。

验证：原多阶段 DOM smoke 通过；新增 DOM 检查覆盖 16 段正向/反向高亮、边箭头引用、镜头配置不变、开场结束复位与直接选段，脚本错误为 0。抽取静态 SVG 并应用对应颜色语义后栅格化实际查看，确认绿色节点、相关路径与淡化层次；不将静态预览称为真实浏览器截图。脚本语法、Story schema/节点引用与 git diff --check 通过。此前真实浏览器启动限制仍适用，未验证真实浏览器 CSS 动画和视频导出。

本轮只修改增强脚本、Story 编排/生成 HTML、教程与验证记录；无服务器操作、运行配置变更、commit 或 push。

## MySQL 只读 MCP 开发环境部署验收（2026-12-17）

用户授权在 P0-3 新增 `mysql-mcp/`（DBHub 2.2.0 HTTP MCP），部署到开发环境 `/home/data/mcp-hub/mysql-mcp`（`/home/data/mcp-hub` 作为 MCP 部署根，后续 redis、mq 等模块同级独立）。本轮只新增本模块容器和专用只读 MySQL 账号，未修改或重启 MySQL、业务服务与已有观测容器；实际主机、连接、路径与凭据只保存在本地/目标环境，以下为脱敏结论。

| 验证项 | 实际结果 |
| --- | --- |
| 静态校验 | `npm test` 14 项通过（新增 5 项 `mysql-mcp` 校验）；`git diff --check` 通过 |
| 镜像 | 目标网络直拉 Docker Hub/镜像站超时；改由本机代理下载 amd64 manifest `sha256:5efe6c2b...` 全部 layer，逐层校验 config `rootfs.diff_ids` 与 config digest，构建 docker-archive 后导入；image ID `sha256:49c1af2b...`、`linux/amd64`（离线导入无 RepoDigests） |
| 文件一致性 | 本地与远端 `compose.yaml`、`config/dbhub.toml`、README、DEPLOYMENT、docs/mcp 的 SHA256 一致；服务器 `.env` 权限 0600；`compose config --quiet` 通过 |
| 启动与端口 | `mysql-mcp-dbhub-1` running/healthy、重启次数 0；仅发布 `127.0.0.1:18084 -> 8080`（原默认 18083 被现有 EMQX 占用，改用 18084 并同步模板/测试/文档）；空载内存约 65.7 MiB |
| 隔离 | 部署前后 MySQL、7 个业务服务、3 个观测容器 ID/StartedAt 基线 diff 为空；MySQL 端口、配置、数据未变 |
| 只读账号 | 新建 `mcp_ro@172.12.5.%`；`SHOW GRANTS` 仅 7 个业务库 `SELECT, SHOW VIEW`，无全局/`FILE`/`PROCESS`/`SUPER`；直接 `CREATE/INSERT` 被 MySQL 拒绝（1142），无探针表产生；系统库不作 source |
| 鉴权与协议 | `/healthz` 无令牌 200；匿名/错误令牌 `POST /mcp` 为 401；正确令牌 `initialize` 200（协议 2025-03-26，DBHub MCP Server 2.2.0），`tools/list` 返回 14 个工具（7 对 `execute_sql_<id>`/`search_objects_<id>`） |
| 查询与护栏 | `search_objects_b_inspection_platform` 成功（limit=3 截断）；`SELECT 1` 成功；经 `execute_sql` 提交 INSERT 返回 `READONLY_VIOLATION`；1000 行构造结果被 `max_rows=500` 截断（`truncated=true`）；`SELECT SLEEP(32)` 约 30.08 秒返回 `SLEEP=1`（query_timeout/max_execution_time 生效）；`NOW()` 按 `+08:00` 解释为正确 UTC 瞬间 |
| 本机接入 | Windows 经 SSH 隧道访问本地 `/healthz` 200、匿名/错误令牌 401、正确令牌 `initialize`/`tools/list` 200 且返回 14 个工具；令牌只保存在服务器 `.env` 与本机受限文件，未输出到会话；未修改全局 Codex 配置 |
| 文档与边界 | 模块文档与本地仓库一致；目标机 `/home/data/mcp-hub/README.md` 留有本地 MCP Hub 清单；未提交或推送。未验证真实 Codex 客户端连接、HTTPS/内网直连、持续负载与重连恢复；只读不等于字段脱敏，7 个业务库（含 `nacos`）按用户要求开放，`mysql` 等系统库未开放 |

## MCP Hub 重构本地验证（2026-12-17）

按用户要求把 P0-3 的 MCP 部署从单服务 `mysql-mcp/` 改为统一 `mcp-hub/` 模块：一份 `compose.yaml`（Compose project `mcp-hub`，服务 `mysql`）、一份按服务前缀命名并逐项注释的 `.env.example`，仅需挂载配置的服务保留子目录（`mysql/config/dbhub.toml`）；文档整理为部署（`docs/deployment.md`）、接入（`docs/access.md` + `docs/access/codex.md`、`docs/access/magpie.md`）、总览与维护清单（`README.md`）三类。同步更新根 `AGENTS.md`、`README.md`、`package.json` 与 `scripts/mcp-hub.test.mjs`，删除旧 `mysql-mcp/` 与 `scripts/mysql-mcp.test.mjs`；上方 MySQL 只读 MCP 部署验收记录保留为改造前证据。

| 验证项 | 实际结果与边界 |
| --- | --- |
| 静态校验 | passed：`npm test` 15 项通过；新增 `mcp-hub` 校验 6 项，覆盖统一 project 与单服务 loopback 发布、变量前缀与逐项注释、缺必填变量拒绝渲染、绑定地址/端口/内存覆盖、TOML 7 库×2 只读工具、子目录收敛及 README 登记表与文档入口 |
| 文档链接 | passed：根 `README.md`/`AGENTS.md` 与本模块 5 个 Markdown 共检查 31 处相对链接，目标文件均存在；未做浏览器渲染验证 |
| 文档与配置一致性 | passed：`.env.example` 全部变量均在部署手册逐项说明（测试断言）；部署手册另有 compose 与 dbhub.toml 逐项说明表 |
| Magpie 接入事实 | 部分：本机实测 `magpie 0.1.6497` 的 `magpie library mcp --help` 含 `add/set/show/off/on/rm`、`router on|off`、`--local`、`header=K=V`、`timeout`、`call-timeout` 参数；`${MYSQL_MCP_TOKEN}` 变量展开位置、Library 同步行为与 Magpie 在 Docker 容器内访问宿主隧道的场景未实测，文档已标注为接入时确认 |
| 空白与差异检查 | passed：`git diff --check` 与新增文件 no-index 空白检查通过 |

未执行：未连接目标机、未停止旧 `mysql-mcp` project、未部署或重建容器、未迁移目标机 `/home/data/mcp-hub/` 与 `.env`（这些属于需另行批准的部署动作，迁移步骤见 `mcp-hub/docs/deployment.md` 第 5.6 节）；旧容器 `mysql-mcp-dbhub-1` 与旧目录属改造前部署状态，迁移完成后才会变为 `mcp-hub-mysql-1`。未提交或推送。

结论：本地编排、文档与静态校验完成；目标机迁移与运行态验收尚未执行，不能表述为已迁移或已上线。

## MCP Hub 开发环境迁移验收（2026-12-17）

用户授权把开发环境 MCP 部署从旧独立模块 `mysql-mcp` 迁移到统一 `mcp-hub`。实际主机、路径与凭据只保存在本地/目标环境，以下为脱敏结论。迁移前将旧 `/home/data/mcp-hub/mysql-mcp/`（含旧 `.env`）与旧部署根 `README.md` 备份到 `/home/data/mcp-hub-backups/mysql-mcp-20261217-1155`（目录 0700、旧 `.env` 0600）；未改 MySQL 账号/配置/数据，未改业务与观测容器。

| 验证项 | 实际结果与边界 |
| --- | --- |
| 迁移前基线 | 旧目录 `/home/data/mcp-hub/mysql-mcp`、旧 project `mysql-mcp`、容器 `mysql-mcp-dbhub-1`（healthy，仅 `127.0.0.1:18084`），已记录全容器列表与 18084 监听；旧目录 `docker compose down` 后旧容器已移除、18084 释放 |
| 文件同步与一致性 | 本地与远端 `compose.yaml`、`.env.example`、`README.md`、`mysql/config/dbhub.toml`、`docs/deployment.md`、`docs/access.md`、`docs/access/codex.md`、`docs/access/magpie.md` SHA256 全部一致；远端 `.env` 0600 且 10 个键均非空；`/home/data/mcp-hub/README.local.md` 记录本机部署与备份（644，不含凭据） |
| 环境变量迁移 | 旧变量按部署手册映射改名到 `MYSQL_MCP_*`，`COMPOSE_PROJECT_NAME` 改为 `mcp-hub`；仅输出布尔校验：`MYSQL_MCP_AUTH_TOKEN` 与旧 `DBHUB_AUTH_TOKEN` 同值、`MYSQL_MCP_DB_PASSWORD` 与旧 `MCP_DB_PASSWORD` 同值，未输出任何值 |
| 配置与启动 | `docker compose config --quiet` 通过；`up -d --no-deps --pull never --wait --wait-timeout 90 mysql` 后 `mcp-hub-mysql-1` running/healthy、重启次数 0；image ID `sha256:49c1af2b...` 与迁移前一致；标签 project=`mcp-hub`、service=`mysql`；只发布 `127.0.0.1:18084->8080`；只接入 `inspection-platform-product_star-network`（172.12.5.22） |
| 隔离/基线 | 旧容器 `mysql-mcp-dbhub-1` 已不存在；除 `mcp-hub-mysql-1` 外全部容器 StartedAt 早于迁移开始时间（11:55），ID 与迁移前全容器列表一致；MySQL 容器 `mysql`、业务容器与观测容器均未重建/未重启；未创建或删除 MySQL 账号与数据 |
| 鉴权与协议 | `/healthz` 无令牌 200；匿名/错误令牌 `POST /mcp` 为 401；正确令牌 `initialize` 200（协议 2025-03-26，DBHub MCP Server 2.2.0）；`tools/list` 返回 14 个工具（7 对 `execute_sql_<id>`/`search_objects_<id>`） |
| 查询与只读 | `execute_sql_b_inspection_platform` 执行 `SELECT 1 AS ok` 返回 success、1 行；提交 `INSERT` 返回 `READONLY_VIOLATION`（Read-only mode is enabled），未产生表或数据变更 |
| 未执行/边界 | 未修改本机 Codex/Magpie 客户端配置与隧道（URL 与令牌沿用原值，客户端零改动；本次未做客户端会话验证）；未测试 HTTPS 或内网直连；未提交或推送 |

结论：开发环境已完成从 `mysql-mcp` 到 `mcp-hub` 的迁移，`mcp-hub-mysql-1` running/healthy，鉴权、工具数量与只读边界复验通过，其它容器未重启。旧备份 `/home/data/mcp-hub-backups/mysql-mcp-20261217-1155` 保留待确认后清理。

## MCP Hub 部署目录收敛（2026-12-17）

用户明确目标机部署目录只保留运行所需文件、不放文档：删除 `/home/data/mcp-hub/` 下的 `README.local.md` 与 `docs/`（`README.md` 此前已不在部署目录）。远端现存文件仅 `compose.yaml`、`.env`（0600）、`.env.example`、`mysql/config/dbhub.toml`；`mcp-hub-mysql-1` 仍为 running/healthy，未受删除影响。

同步更新 `mcp-hub/README.md` 与 `mcp-hub/docs/deployment.md`（§2 文件对照、首次部署/迁移同步范围、日常更新一致性、验收清单）：目标机只同步 `compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`，README、README.local.md、`docs/` 与仓库根 `scripts/` 均不部署，文档只在仓库维护。验证：`npm test` 15 项通过；本地文档相对链接检查 31 处目标存在；`git diff --check` 通过（本轮只删远端文档与改本地文档，未重启容器、未提交或推送）。

## MCP Hub 多节点改造与 123 接入验收（2026-12-17）

按用户确认的多节点方案（每个节点一个独立 DBHub 服务、统一 mcp-hub project、命名 `<middleware>-<node>`）完成 P0-3 仓库改造、150 部署迁移与 123 接入。未改动 150/123 的 MySQL 配置、端口、数据或其它容器；实际主机路径与凭据只保存在本地/目标环境，以下为脱敏结论。

仓库改造（P0-3）：`mcp-hub/compose.yaml` 改为 `mysql-150`（150 MySQL，外部网络 `mysql-150-db`，127.0.0.1:18084，配置 `mysql-150/config/dbhub.toml`）与 `mysql-123`（123 MySQL，compose 默认 bridge 出网，127.0.0.1:18085，配置 `mysql-123/config/dbhub.toml`，不设外部网络）；`.env.example` 改为 `MYSQL_150_MCP_*` 与 `MYSQL_123_MCP_*` 两个前缀块并逐项注释；`mysql-150/config/dbhub.toml` 保留 150 的 7 库（`b_algorithm_gateway`、`b_inspection_platform`、`c_iot`、`c_system`、`c_tag`、`nacos`、`wvp`），新增 `mysql-123/config/dbhub.toml` 为 123 的 7 库（`b_detect`、`c_iot`、`c_system`、`c_tag`、`f_uav_data_dispatch`、`nacos`、`wvp`），均为只读 `execute_sql`（`readonly=true`、`max_rows=500`）+ `search_objects`；同步更新 `README.md`、`docs/deployment.md`（新增 123 专属节 §6、迁移 §7.1、新增节点清单 §7.3）、`docs/access.md`、`docs/access/codex.md`、`docs/access/magpie.md`、`AGENTS.md`、根 `README.md`、`scripts/mcp-hub.test.mjs`、`package.json`。

| 验证项 | 实际结果与边界 |
| --- | --- |
| 本地静态校验（部署前） | passed：`npm test` 15 项通过（双服务渲染与端口/网络隔离、双前缀变量与逐项注释、缺任一必填变量拒绝渲染、双服务端口/绑定/内存覆盖、两节点各自 7 库 TOML 只读断言、子目录收敛及 README/部署/接入文档覆盖双节点）；相对链接 32 处目标存在；`git diff --check` 与新增文件空白检查通过 |
| 150 迁移备份 | passed：部署目录运行文件与 `.env` 备份到 `/home/data/mcp-hub-backups/pre-node-20261217-135252`（目录 0700，旧 `.env` 0600，旧 `mysql/` 配置 `diff -r` 一致）；备份后移除旧 `mysql/` 目录，按第 2 节只同步 `compose.yaml`、`.env.example`、`mysql-150/config/dbhub.toml`、`mysql-123/config/dbhub.toml`，部署目录无 README 与 `docs/` |
| 150 `.env` 迁移 | passed：`.env` 权限 0600、18 个键均非空；旧 `MYSQL_MCP_*` 9 个键改名到 `MYSQL_150_MCP_*` 且 `MYSQL_150_MCP_AUTH_TOKEN` / `MYSQL_150_MCP_DB_PASSWORD` 与迁移前同值（仅布尔校验）；新增 `MYSQL_123_MCP_*` 8 个键，123 口令与令牌各自新生成且与 150 不同（未输出值） |
| 123 只读账号 | passed：`CREATE USER 'mcp_ro'@'192.168.1.150'`（口令随机生成，经 stdin 写入，后重置为最终口令）；`SHOW GRANTS` 仅 `USAGE ON *.*` 与 7 个业务库（`b_detect`、`c_iot`、`c_system`、`c_tag`、`f_uav_data_dispatch`、`nacos`、`wvp`）的 `SELECT, SHOW VIEW`，无 `FILE/PROCESS/SUPER/ALL PRIVILEGES`；123 MySQL 容器 `6091ea96e9a9` StartedAt 2026-12-10 未变、healthy，其它 123 容器未变 |
| 150 启动与容器 | passed：先移除旧容器 `mcp-hub-mysql-1`（18084 释放、18085 空闲），`docker compose config --quiet` 通过，仅新建 `mcp-hub-mysql-150-1`（172.12.5.22，`inspection-platform-product_star-network`，标签 project=`mcp-hub` service=`mysql-150`，`127.0.0.1:18084->8080`）与 `mcp-hub-mysql-123-1`（`mcp-hub_default`，标签 service=`mysql-123`，`127.0.0.1:18085->8080`）；两者 running/healthy、重启 0，镜像 ID `sha256:49c1af2b...` 与迁移前一致；本次新建 `mcp-hub_default` 网络；宿主机监听仅这两个 loopback 端口 |
| 文件一致性 | passed：本地与远端 `compose.yaml`、`.env.example`、`mysql-150/config/dbhub.toml`、`mysql-123/config/dbhub.toml` SHA256 全部一致（`5871e81e…`、`fbc73a4e…`、`5d8ff079…`、`8a58d4ff…`）；目标机无 README/docs 文档 |
| 鉴权与跨节点隔离 | passed：18084 与 18085 各自 `/healthz` 无令牌 200、匿名/错误令牌 `POST /mcp` 401；150 令牌请求 18085 与 123 令牌请求 18084 均 401；各自正确令牌 `initialize` 200（协议 2025-03-26，`DBHub MCP Server` 2.2.0）与 `tools/list` 200 |
| 工具与只读（逐服务） | passed：18084 返回 14 个工具（含 `b_algorithm_gateway`、`b_inspection_platform` 等 150 的 7 库 id，不含 123 专有库）；18085 返回 14 个工具（含 `b_detect`、`f_uav_data_dispatch` 等 123 的 7 库 id，不含 150 专有库）；`execute_sql_b_inspection_platform`（150）与 `execute_sql_b_detect`（123）执行 `SELECT 1` 均 `success: true`；`INSERT` 均返回 `READONLY_VIOLATION`，未产生表或数据 |
| 隔离/基线 | 部分：除移除旧 `mcp-hub-mysql-1`、新增两个 mcp-hub 容器外，全容器 ID/StartedAt 仅 `emqx` 与 `inspection-platform-product-emqx-init-1` 变化（13:54–13:55 窗口内出现 die/start 与 destroy/rename/start 事件、emqx RestartCount 曾为 7 后归 0，属既有 `inspection-platform-product` 工程被外部并发重建，不是本模块命令；其余 34 个非 mcp-hub 容器（不含 emqx 相关）ID/StartedAt 不变）；150 MySQL 容器 `51c182633f3b` StartedAt 2026-11-03 未变；123 MySQL 未变；未创建/删除 150 账号，未改任何 MySQL 配置或数据 |
| 未执行/边界 | 未修改本机 Codex/Magpie 客户端配置与令牌文件（客户端接入步骤已写入 `docs/access.md`、`access/codex.md`、`access/magpie.md`：单条 SSH 隧道同时 `-L 18084` 与 `-L 18085`，令牌变量 `MYSQL_150_MCP_TOKEN`/`MYSQL_123_MCP_TOKEN`，服务名 `mysql-150`/`mysql-123`）；未做真实 Codex/Magpie 会话调用、HTTPS 或内网直连验证；未提交或推送 |

结论：多节点 mcp-hub 改造与 123 接入完成，`mcp-hub-mysql-150-1`（18084）与 `mcp-hub-mysql-123-1`（18085）均健康且鉴权、工具清单、只读边界复验通过，150/123 MySQL 本身未被改动；外部并发重建 emqx 的事件只记录，不归因或处理。旧备份 `/home/data/mcp-hub-backups/pre-node-20261217-135252` 与 `/home/data/mcp-hub-backups/mysql-mcp-20261217-1155` 保留待确认后清理。

## MCP Hub 单 DBHub 双节点收敛验收（2026-12-17）

用户指出双服务形态与预期不符：要求 150 上“一个 DBHub 容器承载两个 MySQL 节点的 MCP”。已按此收敛：当前为单个 `mysql` 服务（单容器 `mcp-hub-mysql-1`、单端口 `127.0.0.1:18084`、单 Bearer 令牌、单文件 `mysql/config/dbhub.toml`），两个节点的 14 个库作为同一 DBHub 的 14 个 source（id 加 `_150` / `_123` 后缀），暴露 28 个工具；客户端只需连接一个端点 `http://127.0.0.1:18084/mcp`，按工具名后缀区分节点。上方“多节点改造与 123 接入验收”为中间形态历史，当前以本节为准。

仓库改造（P0-3）：`mcp-hub/compose.yaml` 恢复为单服务 `mysql`（`networks: [mysql-db]` 仅接入 150 MySQL 外部网络，经其出网 NAT 访问 123）；`.env.example` 为 `MYSQL_MCP_*` 公共项 + `MYSQL_MCP_DB_150_*` / `MYSQL_MCP_DB_123_*` 节点凭据（13 个键，逐项注释）；删除 `mysql-150/`、`mysql-123/` 目录，合并为 `mcp-hub/mysql/config/dbhub.toml`（150 的 7 库 `_150`、123 的 7 库 `_123`，各 source 两条只读工具）；同步更新 `README.md`、`docs/deployment.md`（新增 §7.1 双服务→单服务迁移、§7.3 新增库/节点/中间件改动清单）、`docs/access.md`（单端点 28 工具与节点后缀）、`docs/access/codex.md`（单 `[mcp_servers.mysql]`、`MYSQL_MCP_TOKEN`）、`docs/access/magpie.md`（单 `mysql` Library 条目）、`AGENTS.md`、根 `README.md`、`scripts/mcp-hub.test.mjs`。

| 验证项 | 实际结果与边界 |
| --- | --- |
| 本地静态校验（部署前） | passed：`npm test` 15 项通过（单 DBHub 服务/端口/网络/映射断言、环境模板前缀与逐项注释、9 个必填变量缺一拒绝渲染、端口/绑定/内存覆盖、14 source/28 工具/只读/双节点凭据插值断言、目录收敛与文档覆盖）；相对链接 30 处目标存在；`git diff --check` 通过 |
| 150 迁移备份与文件 | passed：备份到 `/home/data/mcp-hub-backups/pre-single-dbhub-20261217-140946`（目录 0700、旧 `.env` 0600、旧 `mysql-150/` 与 `mysql-123/` `diff -r` 一致）；同步 `compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`，移除旧 `mysql-150/`、`mysql-123/` 目录与未用的 `mcp-hub_default` 网络；部署目录仅 4 个运行文件，无 README/docs；本地与远端三文件 SHA256 一致（`fd0737b0…`、`675b9cde…`、`eaab4ecf…`） |
| 150 `.env` 迁移 | passed：13 个键全部非空、权限 0600；`MYSQL_MCP_AUTH_TOKEN` 沿用旧 150 令牌，`MYSQL_MCP_DB_150_PASSWORD` / `MYSQL_MCP_DB_123_PASSWORD` 分别沿用 150/123 既有口令（仅布尔校验，未输出值）；旧 `MYSQL_150_MCP_*`/`MYSQL_123_MCP_*` 键与 123 的独立令牌已移除，两节点数据库口令保持互不相同 |
| 容器与端口 | passed：移除旧 `mcp-hub-mysql-150-1`、`mcp-hub-mysql-123-1`（及 18085 监听），仅新建 `mcp-hub-mysql-1` running/healthy、重启 0；镜像 ID `sha256:49c1af2b...` 未变；`127.0.0.1:18084->8080`；仅接 `inspection-platform-product_star-network`（172.12.5.22）；标签 project=`mcp-hub` service=`mysql`；18085 不再监听 |
| 鉴权与协议 | passed：`/healthz` 无令牌 200；匿名/错误令牌 `POST /mcp` 401；正确令牌 `initialize` 200（协议 2025-03-26，`DBHub MCP Server` 2.2.0）；`tools/list` 返回 28 个工具 |
| 双节点 source 与只读 | passed：14 个 source id 为 150 的 7 库 `_150` + 123 的 7 库 `_123`，每 id 均有 `execute_sql_` 与 `search_objects_` 两个工具；`execute_sql_b_inspection_platform_150`、`execute_sql_b_detect_123`、`execute_sql_c_iot_150`、`execute_sql_c_iot_123` 执行 `SELECT 1` 均 `success: true`（同一容器同时连通两节点；同名库分别命中两节点）；`execute_sql_b_inspection_platform_150` 与 `execute_sql_b_detect_123` 提交 `INSERT` 均返回 `READONLY_VIOLATION`，未产生表或数据 |
| 隔离/基线 | passed：全容器列表相对迁移前仅移除两个旧 mcp-hub 容器（`mcp-hub-mysql-150-1`、`mcp-hub-mysql-123-1`）、新增 `mcp-hub-mysql-1`；150 MySQL、123 MySQL 及全部其它容器 ID/StartedAt 未变；本步未建/改任何 MySQL 账号、配置或数据 |
| 未执行/边界 | 未修改本机 Codex/Magpie 配置与令牌文件（接入步骤见 `docs/access.md`：单隧道 `-L 127.0.0.1:18084:127.0.0.1:18084`、单令牌变量 `MYSQL_MCP_TOKEN`、单服务名 `mysql`）；未做真实 Codex/Magpie 会话调用、HTTPS 或内网直连验证；未提交或推送 |

结论：150 上已是单 DBHub 容器同时服务 150 与 123 两个 MySQL 节点，端口 18084、单令牌、28 个工具（`_150`/`_123` 后缀区分），两节点查询与只读拒绝均验收通过；目标 MySQL 未被改动。备份 `/home/data/mcp-hub-backups/pre-single-dbhub-20261217-140946`、`/home/data/mcp-hub-backups/pre-node-20261217-135252`、`/home/data/mcp-hub-backups/mysql-mcp-20261217-1155` 保留待确认后清理。

## Redis MCP（stdio）接入与 150/123 部署验收（2026-12-17）

按用户决策改用上游现成镜像 `mcp/redis` 的 stdio 形态（开发环境先跑通流程；不采用 main 分支自建 HTTP+白名单镜像）。现成镜像 `192.168.1.156:54083/mcp/redis:latest` 拉取后按 digest 固定为 `sha256:e886a7e9990a084a20d46adcea8e7c89d539271f1b453ffabdce4c3f96f27fa0`（image ID `sha256:cbd8b86e...`，amd64，默认 CMD `uv run python src/main.py`），实测 serverInfo `Redis MCP Server 1.26.0`、`tools/list` 53 个工具（含 `set`/`del`/`expire` 等写工具，无工具白名单）。仓库新增 `mcp-hub/redis/redis-mcp.sh`（经 SSH 按 150/123 以 `docker run --rm -i --env-file` 拉起，连接参数来自目标机 0600 的 `redis-mcp-{150,123}.env`）；`compose.yaml` 仍只定义 `mysql`，`redis` 不常驻、无宿主机端口。实际主机路径与凭据只保存在本地/目标环境，以下为脱敏结论。

| 验证项 | 实际结果与边界 |
| --- | --- |
| 本地静态校验 | passed：`npm test` 15 项通过（新增 redis 断言：`mcp-hub/redis/` 仅含 `redis-mcp.sh`、脚本含固定 digest / 150 网络 / 两个 env 文件路径 / `docker run --rm -i`，无 HTTP 令牌字样；README/部署/接入/Codex 文档覆盖 redis-150、redis-123、`tools/list` 53 个工具）；`git diff --check` 通过 |
| 目标机备份与恢复 | passed：变更前把 `compose.yaml`、`.env.example`、`.env` 备份到 `/home/data/mcp-hub-backups/pre-redis-20261217-153508`（目录 0700、旧 `.env` 0600）；此前试行的 HTTP 方案改动（含 `.env` 里 18 个 `REDIS_*` 键与构建目录 `/home/data/mcp-hub-build/`）已回滚移除，`.env` 恢复为 13 个 MySQL 键、0600 且全部非空 |
| 文件同步与权限 | passed：本地与远端 `redis/redis-mcp.sh` SHA256 一致（`42cc53c7…`）、`compose.yaml` 一致（`6eb632c4…`）；脚本 755、LF 换行（无 CR）；`redis/redis-mcp-150.env` 与 `redis-mcp-123.env` 均 0600、各仅 `REDIS_HOST/REDIS_PORT/REDIS_DB/REDIS_PWD` 4 个键；目标机无 README/docs |
| 镜像 | passed：`192.168.1.156:54083/mcp/redis@sha256:e886a7e9…` 本地可用；Docker Hub 直拉 `mcp/redis:latest` 与 `python:3.14.11-slim` 在 150 上超时未完成（未继续等待，改用内网镜像站） |
| stdio 协议（本地经 SSH） | passed：`ssh -T company-test-01 /home/data/mcp-hub/redis/redis-mcp.sh 150` 与 `... 123` 均返回 `Redis MCP Server 1.26.0`、`tools/list` 53 个工具（含写工具）、`tools/call dbsize` 返回 150 db0 与 123 db0 键数（实测 100 与 308，键数随 TTL 变化）；调用前后未修改 Redis 配置或数据 |
| 隔离/基线 | 部分：`compose.yaml` `config --quiet` 通过；`mcp-hub-mysql-1` 仍 running/healthy、仅 `127.0.0.1:18084`；无新增宿主机监听（18082/18085 未监听）、无常驻 redis 容器；全容器 ID/StartedAt 对比仅 `local-rocketmq-console` 在 16:05 变化（ID 相同、属外部并发重启，非本模块动作），150 Redis、MySQL、业务与观测容器未变 |
| 未执行/边界 | 未修改本机 Codex/Magpie 配置（接入步骤见 `mcp-hub/docs/access.md` 与 `access/codex.md`：`[mcp_servers.redis-150]` / `redis-123` 用 `command = "ssh"` + `redis-mcp.sh`；Magpie stdio 语法未实测）；未做真实 Codex 会话调用；未提交或推送；只读不保证——现成镜像暴露 53 个工具含写工具，为开发环境接受的边界 |

结论：Redis MCP 以现成镜像 stdio 形态接入完成，150 与 123 的 db0 均可经 SSH stdio 启动并查询；无常驻容器、无新端口、未改 Redis 与 `mysql` 服务。回滚为删除 `/home/data/mcp-hub/redis/` 并撤销仓库改动。

## Redis MCP 本地客户端接入（Magpie/Codex，2026-12-17）

按用户授权在本机 Magpie（`magpie 0.1.6497`）Library 添加 stdio 命令服务器 `redis-150`（`agents=codex`、`--local`，命令为 `C:/Windows/System32/OpenSSH/ssh.exe -T ... company-test-01 /home/data/mcp-hub/redis/redis-mcp.sh 150`），`magpie library mcp show redis-150` 显示 `transport: stdio` 与完整 command/args。实测问题与处理：首次用占位符 `agents=<agent1,agent2>` 报 `unknown agent`，改为 `codex` 后成功；Magpie 切到 router 后 Codex 配置只剩 `[mcp_servers.magpie] url=http://127.0.0.1:3425/mcp/magpie/hub/codex`，重启 Magpie 并重开 Codex 会话后 `/mcp` 正常显示 `redis-150: connected (53 tools)`（用户交互会话确认工具可用）。网关层独立验证：`POST http://127.0.0.1:3425/mcp/magpie/hub/codex` 完成 `initialize`、`tools/list`（含 `redis-150__dbsize` 等 53 个前缀工具）与 `tools/call redis-150__dbsize` 返回 `107`。`codex exec --json` 复现的 `MCP tool call requires approval, but approval policy is never` 属非交互默认审批策略，不是服务故障；同次 exec 中 `mysql` 初始化失败因临时 shell 未注入 `MYSQL_MCP_TOKEN`。`redis-123` 尚未加入 Magpie（`no server called redis-123`）；文档已补 Magpie stdio 命令、`--` 分隔、重启与 router 切换注意项及 Codex 直连备选写法。
