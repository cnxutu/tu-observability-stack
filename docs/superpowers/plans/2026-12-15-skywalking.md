# SkyWalking Local Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking. 本轮按用户授权在空仓库本地实施，不提交、推送或部署。

**Goal:** 完成可审核、可静态验证的独立 SkyWalking 部署模块。

**Architecture:** BanyanDB、OAP、Horizon UI 独立 Compose；OAP 连接已有业务网络接收 Agent。业务工程保留自身 Compose 的所有权。

**Tech Stack:** OAP 11.1.0、BanyanDB 0.11.0、Agent 9.8.0、Horizon UI 1.1.0；Docker Compose；Node.js 静态校验。

**Spec:** 当前会话已确认的模块和目录职责；详细部署约束见 [模块说明](../../../skywalking/README.md)。

## Global Constraints

- 仅编辑 tu-observability-stack；不修改业务源码、业务 Compose 或 Workbench registry。
- 不连接服务器，不启动 Docker 引擎或容器，不提交凭据或制品。
- 固定版本、持久化四类 BanyanDB 数据、仅 UI 发布 loopback 端口。

## Task 1: 部署定义

Files: skywalking/compose.yaml、skywalking/.env.example、skywalking/config/horizon.yaml。

- [x] 创建三组件配置、资源与日志边界、外部网络引用和账号输入。
- [x] 校验：npm test 中的 Compose 模型、输入失败路径、UI YAML 用例。

## Task 2: 业务接入与维护说明

Files: skywalking/examples/inspection-agent.patch.yaml、skywalking/README.md、README.md、AGENTS.md。

- [x] 提供追加式接入示例，保留业务镜像、JAVA_OPTS、端口、网络和已有挂载。
- [x] 说明制品校验、目录权限、部署、验收、回滚和升级约束。
- [x] 校验：npm test 的业务合并用例，人工核对说明与 Compose。

## Task 3: 校验与交接

Files: scripts/validate.test.mjs、package.json、package-lock.json、.github/workflows/validate.yaml、docs/verification.md。

- [x] 执行 npm ci --ignore-scripts、npm test、git diff --check。
- [x] 复查完整新增文件及忽略规则，将实际结果写入验证记录。
- [x] 明确运行验证缺口，交用户审核后再部署。
