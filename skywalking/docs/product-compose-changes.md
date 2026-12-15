# 业务 Compose 接入改动清单与新增服务指南

本页回答两个问题：本次 SkyWalking 接入实际改了业务部署目录中的哪些文件，以及下一次增加 Docker Java 服务时应调整哪里。依据为 2026-12-15 当前会话的执行输出、备份记录、完整 Compose 解析差异及容器验收，不是对服务器文件系统的持续审计。后续实施先核实实时状态；本次编写没有再次连接服务器。

## 本次新增、修改与删除

业务部署目录为 /home/data/product-compose。持久配置变化如下：

| 类型 | 文件 | 实际改动 | 作用 |
| --- | --- | --- | --- |
| 修改 | /home/data/product-compose/docker-compose.yaml | 在 b-inspection-platform、c-iot、c-iot-gateway 的 environment 中追加 Agent 环境项，各追加两个 volumes 挂载 | Java 启动时加载 Agent，向 OAP 上报 trace，独立输出 Agent 自身日志 |
| 新增 | /home/data/product-compose/.env | 原目录没有独立 .env；本次新增 SKW_ROOT=/home/data/skw，权限 0600 | 为业务 Compose 新增挂载提供路径变量；没有从观测栈 .env 复制账号或其他参数 |
| 删除 | 无 | 没有删除原有业务配置、应用 JAR、数据或日志文件 | 保留原部署和数据 |

业务 Compose 权限为 0600。本次没有在业务目录新增独立的服务 YAML 或要求额外传入 override 文件，继续使用原 docker-compose.yaml 作为启动入口。配置准备时的候选文件通过原子替换成为正式文件，不构成新增部署入口。正常业务运行产生的日志、缓存等不计为本次配置文件修改。

以下文件与设置保持原状：业务镜像、挂载的 external/app.jar、原 JAVA_OPTS、原网络、端口、数据库与中间件参数、原有 volumes、启动入口和健康检查。完整 Compose 解析对比确认目标服务仅增加 environment/volumes；非目标服务定义不变。未修改三个业务源码仓库的 Dockerfile 或 compose.yml。

## docker-compose.yaml 具体增加了什么

### 每个目标服务追加的环境项

本次三个服务都没有现成 JAVA_TOOL_OPTIONS 或 javaagent，按服务追加以下 10 项；后续已有同名设置时必须合并核对。

| 环境项 | 本次值/规则 | 用途 |
| --- | --- | --- |
| JAVA_TOOL_OPTIONS | -javaagent:/opt/skywalking-agent/skywalking-agent.jar | JVM 直接读取，加载 Agent；保留原 JAVA_OPTS |
| SW_AGENT_NAME | 与逻辑服务名一致，见下表 | UI 中识别服务；不是容器的随机 ID |
| SW_AGENT_COLLECTOR_BACKEND_SERVICES | skw-oap:11800 | 业务网络上的 OAP gRPC 入口，不是 UI 地址 |
| SW_LOGGING_DIR | /var/log/skywalking-agent | Agent 自身日志的容器路径 |
| SW_LOGGING_MAX_FILE_SIZE | 20971520 | 单个 Agent 日志文件约 20 MiB |
| SW_LOGGING_MAX_HISTORY_FILES | 3 | 限制 Agent 历史日志文件数量 |
| SW_JDBC_TRACE_SQL_PARAMETERS | false | 不采集 JDBC 绑定参数 |
| SW_PLUGIN_TOMCAT_COLLECT_HTTP_PARAMS | false | 不采集 Tomcat 请求参数 |
| SW_PLUGIN_SPRINGMVC_COLLECT_HTTP_PARAMS | false | 不采集 SpringMVC 请求参数 |
| SW_PLUGIN_HTTPCLIENT_COLLECT_HTTP_PARAMS | false | 不采集 HTTP 客户端请求参数 |

日志配置只控制 Agent 自身文件输出，不是业务日志集中采集；本次没有接入 EFK 或其他日志采集器。关闭参数采集也不保证所有 span 均不含敏感内容，SQL 文本、URL 和异常仍应按安全样例核验。

### 每个服务追加两个挂载

1. 共享同版 Agent：宿主机 ${SKW_ROOT}/agent/skywalking-agent-9.8.0 → 容器 /opt/skywalking-agent，read_only: true。
2. 服务自己的 Agent 日志：宿主机日志目录 → 容器 /var/log/skywalking-agent，可写。

两个挂载均使用 bind.create_host_path: false，先明确创建并设置目录权限；路径错误时失败，不隐式创建目录。

| Compose 服务名 | 实际容器名 | SW_AGENT_NAME | 宿主机 Agent 日志目录 |
| --- | --- | --- | --- |
| b-inspection-platform | b-ins | b-inspection-platform | /home/data/skw/logs/agent |
| c-iot | c-iot | c-iot | /home/data/skw/logs/agent/c-iot |
| c-iot-gateway | c-iot-gateway | c-iot-gateway | /home/data/skw/logs/agent/c-iot-gateway |

巡检最先接入，沿用当时的日志根目录；后续服务按服务名增加日志子目录，避免多个 JVM 写同一文件。新服务统一使用子目录即可，无需为此移动已运行服务的日志。Agent 程序只读共享，日志单独可写。

对应可复用片段：[巡检服务](../examples/inspection-agent.patch.yaml)、[IoT 服务与网关](../examples/iot-agent.patch.yaml)。它们是合并说明，不能单独部署或整块替换原服务定义。

### 后续扩展到视频、统一网关、系统和标签服务

后续同一天新增的四服务接入仍只修改原 docker-compose.yaml：各追加同样 10 个环境项与两个挂载，不新增业务部署入口，也不删除业务文件。使用 [公共服务接入片段](../examples/shared-services-agent.patch.yaml)，独立日志目录按实际服务名设置。业务 .env 复用已有 SKW_ROOT，不再新建。

| Compose 服务名 / 容器名 / SW_AGENT_NAME | Agent 目录 | Agent 日志目录 |
| --- | --- | --- |
| c-video-center | /home/data/skw/agent/skywalking-agent-9.8.0-spring6 | /home/data/skw/logs/agent/c-video-center |
| c-system | /home/data/skw/agent/skywalking-agent-9.8.0 | /home/data/skw/logs/agent/c-system |
| c-tag | /home/data/skw/agent/skywalking-agent-9.8.0 | /home/data/skw/logs/agent/c-tag |
| c-gateway | /home/data/skw/agent/skywalking-agent-9.8.0-gateway | /home/data/skw/logs/agent/c-gateway |

统一网关运行版本为 Spring Cloud Gateway 3.1.9，需要 Gateway 3.x 可选插件，所以在部署目录外的 Agent 区新增完整副本，并只对该副本启用插件。基础 Agent 不变，不影响其他已接入服务。视频服务的实际 JVM 是 Java 21，其他三个为 Java 8；都先使用各自原镜像完成隔离 JVM 加载测试，不能从仓库旧资料推断运行 JDK。

视频服务进一步核实为 Spring Boot 3.4.4 / Spring MVC 6.2.5，基础 Agent 抽样只观察到定时任务；为适配 HTTP 新增 -spring6 副本，仅启用 MVC 6.x 插件，并只再次重建视频服务。该目录变化已同步到接入片段，不能将基础 Agent 的路径直接用于当前视频服务。

该批变更前备份为 /home/data/product-compose-backups/shared-services-skywalking-20261215T145340，包含接入前 Compose、.env、容器和镜像基线；其中已经有巡检、IoT 和设备网关的接入配置。回滚时保留先前已批准接入，不把整个旧阶段配置无差别覆盖回去。

## 为什么有些改动在业务目录外

| 位置 | 本次职责与变化 | 新增服务时是否通常要改 |
| --- | --- | --- |
| /home/data/skw/agent/skywalking-agent-9.8.0 | 新增并验证 SHA512/Apache 签名的 Agent 制品，供业务容器只读挂载 | 已有合适版本可复用，无需重复下载 |
| /home/data/skw/logs/agent | 新增 Agent 日志及服务子目录 | 为新服务增加独立目录，核实运行用户写权限 |
| /home/data/skw/compose.yaml | 部署 OAP、BanyanDB、UI；后续加入 UI 绑定参数和一天保留期 | 同一宿主机、同一业务网络一般不用改；新网络或容量变化需另行核实 |
| /home/data/skw/.env | 观测栈自身参数、账号哈希、UI 指定内网绑定和一天保留期 | 不为新增业务服务复制凭据；与业务目录 .env 分开维护 |
| /home/data/skw/config/horizon.yaml | UI 认证、查询地址和功能开关 | 新服务自动注册，通常不用在 UI 配置中添加服务 |
| /home/data/skw/downloads | 镜像归档、Agent 包/签名/校验资料及接入参考片段 | 制品准备时按需使用，不是业务启动入口 |

一天保留期与 UI 内网访问的修改都属于观测栈，不是 product-compose 的额外变更。业务服务只连 OAP，不直接访问 BanyanDB，也不需要给 BanyanDB 新建服务专属数据库。

## 备份与实际影响

| 阶段 | 目标机备份目录 | 包含内容与边界 |
| --- | --- | --- |
| 巡检服务首次接入前 | /home/data/product-compose-backups/skywalking-agent-20261215T135819 | 原 docker-compose.yaml、配置摘要、容器/HTTP/外置 JAR 基线；记录了原先没有 .env 的事实 |
| IoT 服务和网关接入前 | /home/data/product-compose-backups/iot-skywalking-20261215T141207 | 当时的 docker-compose.yaml 和已新增的 .env、业务容器与目标制品基线；此时已包含巡检 Agent |

备份在业务目录外，可能包含敏感配置，只在目标机受限权限下保管，不复制到工程。两份备份对应不同阶段，不能不分目的地整体覆盖：恢复第一份会同时撤销后续 IoT 接入；恢复第二份会保留巡检接入。回滚优先逆向移除本次目标服务的新增参数与挂载，并核实其他变更是否仍需保留；原本无 .env 时也只撤销本次 SKW_ROOT，不删除别人后来新增的设置。

本次按 b-inspection-platform → c-iot → c-iot-gateway 顺序逐个重建。巡检接入时只有 b-ins 改变；扩展接入时 20 个业务容器中只有 c-iot 与 c-iot-gateway 改变。原业务镜像和外置 JAR 未变化。UI 入口切换只重建 UI，一天保留期调整只重建 OAP，均没有再次重建业务服务。结果及已知问题见 [验证记录](../../docs/verification.md)。

## 后续新增一个 Docker 服务，需要改哪里

以下流程适用于与 OAP 在同一 Docker daemon 的 Java 服务。非 Java 服务使用其语言 Agent/SDK；不同宿主机需要先设计网络入口，不直接套用 Java 参数或 bridge 网络名。

| 场景 | 最小变更集合 |
| --- | --- |
| 已有容器服务，首次接入 trace | 在该服务原部署 Compose 中追加 Agent 环境项及两个挂载；增加独立日志目录；业务 .env 缺少 SKW_ROOT 时新增该键 |
| 新增一个业务容器并接入 trace | 先按业务工程要求添加完整服务定义/部署参数，再增加上述 Agent 配置；本工程不替代业务镜像、依赖、协议端口等部署设计 |
| 同宿主机、不同 Docker 网络 | 核实业务网络与 OAP 的可达路径；需要时调整 OAP 的网络连接并验证，UI/BanyanDB 通常不变 |
| 已有同版 Agent、OAP 网络可达 | 复用只读 Agent，不重复部署观测栈、不重建其他服务 |

按以下顺序实施，完成条件不满足就停在该阶段：

1. **预检与备份**：核实服务名、容器名、Java 版本、运行用户、已有 javaagent/JAVA_TOOL_OPTIONS、原镜像 ID、外置 JAR、Compose 与运行配置差异、健康与安全接口基线。备份服务配置和实际环境文件；已有业务漂移先解决边界。
2. **准备目录与配置**：复用校验过的 Agent，为新服务建立 ${SKW_ROOT}/logs/agent/<实际服务名>。设置权限后，从现有片段复制 Agent 环境项和挂载，修改 SW_AGENT_NAME 与日志源目录。相同逻辑服务的多实例共用服务名，由 Agent 区分实例；不同逻辑服务不用同一个名字。
3. **确认网络与静态差异**：容器必须能解析并连接 skw-oap:11800。业务 .env 不会继承观测栈 .env。解析 Compose 只输出脱敏差异，确认旧参数和非目标服务不变，实际 image ID 与制品不漂移；不要用完整 config 输出传播凭据。
4. **仅重建目标服务**：取得该次短暂中断批准后，用原有 Compose 文件执行下方命令；服务名用实际值，不把容器名误当服务名。应用 environment/volumes 变更必须重建，restart 不会应用配置。
5. **分层验收**：先确认 JVM 加载 Agent、应用启动和健康接口，再确认 OAP 服务注册，最后用安全请求核对真实 trace 和调用关联。服务列表出现不等于全链路贯通；网关需检查设备连接恢复。记录基线差异、资源和 Agent 错误，失败按本次差异回退。

~~~bash
# 在该服务所属的部署目录执行；替换为已确认的 Compose 服务名。
skw_target_service=实际服务名
docker compose -f docker-compose.yaml config --quiet
docker compose -f docker-compose.yaml up -d --no-deps --pull never "$skw_target_service"
~~~

每次只对获准的服务应用变更，保留原镜像和数据；目标网络、Agent 插件或容量要求不同则重新收敛配置。新增服务时通常只改业务 Compose 与本地路径参数，不需要在 Horizon UI 里手工登记，也不需要为它重建 BanyanDB。完整新机器流程见 [部署手册](../DEPLOYMENT.md)。
