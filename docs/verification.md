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
