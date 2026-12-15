import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import { parseDocument, stringify } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const moduleDir = join(root, 'skywalking');
const template = join(moduleDir, '.env.example');
const composeFile = join(moduleDir, 'compose.yaml');
const fixtureDir = mkdtempSync(join(tmpdir(), 'tu-observability-test-'));
const defaults = parseEnv(readFileSync(template, 'utf8'));
// 人工构造的非认证测试字符串，不是账号、密码或可用登录哈希。
const testHash = '$argon2id$static-validation-only';

after(() => {
  assert.ok(resolve(fixtureDir).startsWith(resolve(tmpdir()) + sep));
  rmSync(fixtureDir, { recursive: true, force: true });
});

/** 仅运行 Compose config，永远不访问 Docker daemon 或创建容器。 */
function config(files = [composeFile], overrides = {}, envFile = template, format = 'json') {
  const env = { ...process.env, ...defaults, HORIZON_ADMIN_HASH: testHash, ...overrides };
  const result = spawnSync('docker', [
    'compose', '--env-file', envFile,
    ...files.flatMap(file => ['-f', file]), 'config',
    ...(format === 'environment' ? ['--environment'] : ['--format', 'json']),
  ], { cwd: moduleDir, env, encoding: 'utf8', timeout: 30_000, windowsHide: true });
  if (result.error) throw result.error;
  return result;
}

function rendered(files, overrides, envFile) {
  const result = config(files, overrides, envFile);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('所有工程 YAML 可解析，重复键视为错误', () => {
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (['.git', 'node_modules'].includes(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (/\.ya?ml$/.test(entry.name)) {
        const doc = parseDocument(readFileSync(path, 'utf8'), { uniqueKeys: true });
        assert.deepEqual(doc.errors, [], path);
      }
    }
  }
  visit(root);
});

test('完整部署模型只发布 UI loopback 端口，存储不接业务网络', () => {
  const model = rendered();
  assert.deepEqual(Object.keys(model.services).sort(), ['banyandb', 'oap', 'ui']);
  assert.equal(model.services.banyandb.ports, undefined);
  assert.equal(model.services.oap.ports, undefined);
  const [port] = model.services.ui.ports;
  assert.equal(model.services.ui.ports.length, 1);
  assert.equal(port.host_ip, '127.0.0.1');
  assert.equal(port.published, '18081');
  assert.equal(port.target, 8081);
  assert.deepEqual(Object.keys(model.services.banyandb.networks), ['storage']);
  assert.deepEqual(Object.keys(model.services.ui.networks), ['storage']);
  assert.ok(model.services.oap.networks.business.aliases.includes('skw-oap'));
  assert.equal(model.networks.business.external, true);
  assert.equal(model.networks.business.name, defaults.BUSINESS_NETWORK);
});

test('持久化覆盖四类 BanyanDB 数据，绑定路径缺失时不自动创建目录', () => {
  const { services } = rendered();
  for (const kind of ['stream', 'measure', 'trace', 'property']) {
    assert.ok(services.banyandb.command.includes('--' + kind + '-root-path=/data'));
  }
  const mount = services.banyandb.volumes.find(v => v.target === '/data');
  assert.equal(mount.type, 'bind');
  assert.ok(mount.source.replaceAll('\\', '/').endsWith('/data/banyandb'));
  for (const service of Object.values(services)) {
    assert.ok(service.mem_limit > 0);
    assert.ok(Number(service.cpus) > 0);
    assert.equal(service.logging.options['max-file'], '3');
    for (const volume of service.volumes ?? []) assert.equal(volume.bind.create_host_path, false);
  }
  assert.equal(services.oap.depends_on.banyandb.condition, 'service_healthy');
  assert.equal(services.ui.depends_on.oap.condition, 'service_healthy');
});

test('缺少账号哈希或业务网络时拒绝渲染', () => {
  for (const key of ['HORIZON_ADMIN_HASH', 'BUSINESS_NETWORK', 'SKW_ROOT', 'OAP_IMAGE']) {
    const result = config([composeFile], { [key]: '' });
    assert.notEqual(result.status, 0, key);
    assert.ok(result.stderr.includes(key), key);
  }
});

test('外部环境可指定 UI 内网绑定地址；省略地址时保持 loopback，哈希美元符号保留', () => {
  const envFile = join(fixtureDir, 'quoted.env');
  writeFileSync(envFile, "HORIZON_ADMIN_HASH='" + testHash + "'\n");
  // 去掉进程变量，让 Compose 实际从文件读取哈希。
  const model = rendered([composeFile], {
    HORIZON_ADMIN_HASH: undefined, BUSINESS_NETWORK: 'review-network', UI_PORT: '19081',
    UI_BIND_IP: '192.0.2.10',
    SKW_ROOT: '/srv/review-observability',
  }, envFile);
  // Compose canonical 输出会将美元符号转义；插值输入另用 --environment 精确校验。
  assert.equal(model.services.ui.environment.HORIZON_ADMIN_HASH.replaceAll('$$', '$'), testHash);
  const input = config([composeFile], { HORIZON_ADMIN_HASH: undefined }, envFile, 'environment');
  assert.equal(input.status, 0, input.stderr);
  assert.ok(input.stdout.split(/\r?\n/).includes('HORIZON_ADMIN_HASH=' + testHash));
  assert.equal(model.networks.business.name, 'review-network');
  assert.equal(model.services.ui.ports[0].host_ip, '192.0.2.10');
  assert.equal(model.services.ui.ports[0].published, '19081');
  assert.ok(model.services.banyandb.volumes[0].source.replaceAll('\\', '/').endsWith('/srv/review-observability/data/banyandb'));
  const fallback = rendered([composeFile], { UI_BIND_IP: undefined }, envFile);
  assert.equal(fallback.services.ui.ports[0].host_ip, '127.0.0.1');
});

test('UI 使用外部哈希和本地模板，关闭首期未使用的附加能力', () => {
  const ui = parseDocument(readFileSync(join(moduleDir, 'config/horizon.yaml'), 'utf8')).toJS();
  assert.equal(ui.auth.local.users[0].passwordHash, '${HORIZON_ADMIN_HASH}');
  assert.equal(ui.auth.backend, 'local');
  assert.equal(ui.rbac.enabled, true);
  assert.equal(ui.templates.mode, 'readonly');
  for (const name of ['ai', 'mcp', 'debugLog', 'sourceMaps']) assert.equal(ui[name].enabled, false);
});

test('接入片段合并后保留业务镜像、JVM 参数、端口、网络和原有挂载', () => {
  const baseline = {
    services: { 'b-inspection-platform': {
      image: 'example.invalid/inspection:review',
      environment: { JAVA_OPTS: '-Xms1g -Xmx3g', EXISTING_SETTING: 'preserved' },
      ports: ['127.0.0.1:49080:8080'],
      volumes: [{ type: 'bind', source: '/srv/business/logs', target: '/app/logs' }],
      networks: ['business'],
    } },
    networks: { business: { external: true, name: defaults.BUSINESS_NETWORK } },
  };
  const baselineFile = join(fixtureDir, 'business.yaml');
  writeFileSync(baselineFile, stringify(baseline));
  const merged = rendered([baselineFile, join(moduleDir, 'examples/inspection-agent.patch.yaml')]);
  const service = merged.services['b-inspection-platform'];
  assert.equal(service.image, baseline.services['b-inspection-platform'].image);
  assert.equal(service.environment.JAVA_OPTS, '-Xms1g -Xmx3g');
  assert.equal(service.environment.EXISTING_SETTING, 'preserved');
  assert.equal(service.ports[0].published, '49080');
  assert.deepEqual(Object.keys(service.networks), ['business']);
  assert.ok(service.volumes.some(v => v.target === '/app/logs'));
  const agent = service.volumes.find(v => v.target === '/opt/skywalking-agent');
  assert.equal(agent.read_only, true);
  assert.equal(agent.bind.create_host_path, false);
  assert.equal(service.environment.SW_AGENT_COLLECTOR_BACKEND_SERVICES, 'skw-oap:11800');
  assert.ok(service.environment.JAVA_TOOL_OPTIONS.includes('-javaagent:' + agent.target + '/skywalking-agent.jar'));
  assert.equal(service.environment.SW_LOGGING_DIR, '/var/log/skywalking-agent');
  assert.ok(service.volumes.some(v => v.target === service.environment.SW_LOGGING_DIR));
});
