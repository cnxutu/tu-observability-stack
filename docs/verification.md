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
