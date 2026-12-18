import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const moduleDir = join(root, 'mcp-hub');
const template = join(moduleDir, '.env.example');
const composeFile = join(moduleDir, 'compose.yaml');
const configFile = join(moduleDir, 'mysql/config/dbhub.toml');
const defaults = parseEnv(readFileSync(template, 'utf8'));
const testEnv = {
  MYSQL_MCP_AUTH_TOKEN: 'static-validation-token',
  MYSQL_MCP_DB_150_PASSWORD: 'static-validation-password-150',
  MYSQL_MCP_DB_123_PASSWORD: 'static-validation-password-123',
};
const expected150 = ['b_algorithm_gateway', 'b_inspection_platform', 'c_iot', 'c_system', 'c_tag', 'nacos', 'wvp'];
const expected123 = ['b_detect', 'c_iot', 'c_system', 'c_tag', 'f_uav_data_dispatch', 'nacos', 'wvp'];
const expectedIds = [...expected150.map(db => db + '_150'), ...expected123.map(db => db + '_123')];

/** 仅运行 Compose config，不访问 Docker daemon 或创建容器。 */
function config(overrides = {}) {
  const result = spawnSync('docker', [
    'compose', '--env-file', template, '-f', composeFile, 'config', '--format', 'json',
  ], {
    cwd: moduleDir,
    env: { ...process.env, ...defaults, ...testEnv, ...overrides },
    encoding: 'utf8', timeout: 30_000, windowsHide: true,
  });
  if (result.error) throw result.error;
  return result;
}

function rendered(overrides = {}) {
  const result = config(overrides);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('单 DBHub 服务 mysql 承载两个节点：仅 loopback 18084、外部网络与容器内变量映射', () => {
  const model = rendered();
  assert.equal(model.name, 'mcp-hub');
  assert.deepEqual(Object.keys(model.services), ['mysql']);
  const service = model.services.mysql;
  assert.equal(service.image, 'bytebase/dbhub:2.2.0');
  assert.equal(service.init, true);
  assert.equal(service.restart, 'unless-stopped');
  assert.ok(service.mem_limit > 0);
  assert.ok(Number(service.cpus) > 0);
  assert.equal(service.logging.options['max-file'], '3');
  assert.ok(service.healthcheck.test.join(' ').includes('/healthz'));
  assert.equal(service.ports.length, 1);
  assert.equal(service.ports[0].host_ip, '127.0.0.1');
  assert.equal(service.ports[0].published, '18084');
  assert.equal(service.ports[0].target, 8080);
  const mount = service.volumes.find(v => v.target === '/app/dbhub.toml');
  assert.equal(mount.type, 'bind');
  assert.equal(mount.read_only, true);
  assert.equal(mount.bind.create_host_path, false);
  assert.ok(mount.source.replaceAll('\\', '/').endsWith('/mcp-hub/mysql/config/dbhub.toml'));
  assert.deepEqual(Object.keys(service.networks), ['mysql-db']);
  assert.deepEqual(Object.keys(model.networks), ['mysql-db']);
  assert.equal(model.networks['mysql-db'].external, true);
  assert.equal(model.networks['mysql-db'].name, defaults.MYSQL_MCP_DB_NETWORK);
  assert.equal(service.environment.TRANSPORT, 'http');
  assert.equal(service.environment.PORT, '8080');
  assert.equal(service.environment.DBHUB_HOST, '0.0.0.0');
  assert.equal(service.environment.TZ, 'Asia/Shanghai');
  assert.equal(service.environment.DBHUB_AUTH_TOKEN, testEnv.MYSQL_MCP_AUTH_TOKEN);
  assert.equal(service.environment.DBHUB_ALLOWED_HOSTS, '');
  assert.equal(service.environment.MCP_DB_150_HOST, defaults.MYSQL_MCP_DB_150_HOST);
  assert.equal(service.environment.MCP_DB_150_USER, defaults.MYSQL_MCP_DB_150_USER);
  assert.equal(service.environment.MCP_DB_150_PASSWORD, testEnv.MYSQL_MCP_DB_150_PASSWORD);
  assert.equal(service.environment.MCP_DB_123_HOST, defaults.MYSQL_MCP_DB_123_HOST);
  assert.equal(service.environment.MCP_DB_123_HOST, '192.168.1.123');
  assert.equal(service.environment.MCP_DB_123_USER, defaults.MYSQL_MCP_DB_123_USER);
  assert.equal(service.environment.MCP_DB_123_PASSWORD, testEnv.MYSQL_MCP_DB_123_PASSWORD);
});

test('环境模板不含真实凭据、固定镜像版本，变量按 MYSQL_MCP_* 与节点凭据分块并逐项注释', () => {
  assert.equal(defaults.COMPOSE_PROJECT_NAME, 'mcp-hub');
  assert.equal(defaults.MYSQL_MCP_IMAGE, 'bytebase/dbhub:2.2.0');
  for (const key of ['MYSQL_MCP_AUTH_TOKEN', 'MYSQL_MCP_DB_150_PASSWORD', 'MYSQL_MCP_DB_123_PASSWORD']) {
    assert.equal(defaults[key], '', key);
  }
  assert.equal(defaults.MYSQL_MCP_BIND_IP, '127.0.0.1');
  assert.equal(defaults.MYSQL_MCP_ALLOWED_HOSTS, '');
  assert.equal(defaults.MYSQL_MCP_PORT, '18084');
  assert.equal(defaults.MYSQL_MCP_DB_150_HOST, 'mysql');
  assert.equal(defaults.MYSQL_MCP_DB_123_HOST, '192.168.1.123');
  assert.ok('MYSQL_MCP_DB_NETWORK' in defaults);
  assert.ok(!Object.keys(defaults).some(key => key.startsWith('MYSQL_150_') || key.startsWith('MYSQL_123_')));
  for (const key of Object.keys(defaults)) {
    assert.ok(key === 'COMPOSE_PROJECT_NAME' || key.startsWith('MYSQL_MCP_'), key);
  }
  const lines = readFileSync(template, 'utf8').split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^([A-Z0-9_]+)=/.exec(lines[index]);
    if (!match) continue;
    let previous = index - 1;
    while (previous >= 0 && lines[previous].trim() === '') previous -= 1;
    assert.ok(previous >= 0 && lines[previous].startsWith('#'), '缺少注释: ' + match[1]);
  }
});

test('缺少任一必填变量时拒绝渲染', () => {
  const required = [
    'MYSQL_MCP_IMAGE', 'MYSQL_MCP_AUTH_TOKEN', 'MYSQL_MCP_DB_NETWORK',
    'MYSQL_MCP_DB_150_HOST', 'MYSQL_MCP_DB_150_USER', 'MYSQL_MCP_DB_150_PASSWORD',
    'MYSQL_MCP_DB_123_HOST', 'MYSQL_MCP_DB_123_USER', 'MYSQL_MCP_DB_123_PASSWORD',
  ];
  for (const key of required) {
    const result = config({ [key]: '' });
    assert.notEqual(result.status, 0, key);
    assert.ok(result.stderr.includes(key), key);
  }
});

test('外部环境可覆盖单服务绑定地址、允许 Host、端口和内存上限', () => {
  const model = rendered({ MYSQL_MCP_BIND_IP: '192.0.2.10', MYSQL_MCP_ALLOWED_HOSTS: '192.0.2.10', MYSQL_MCP_PORT: '19084', MYSQL_MCP_MEMORY_LIMIT: '512m' });
  const [port] = model.services.mysql.ports;
  assert.equal(port.host_ip, '192.0.2.10');
  assert.equal(port.published, '19084');
  assert.equal(port.target, 8080);
  assert.equal(model.services.mysql.environment.DBHUB_ALLOWED_HOSTS, '192.0.2.10');
  assert.ok(model.services.mysql.mem_limit >= 512 * 1024 * 1024);
});

function assertReadonlyToml() {
  const toml = readFileSync(configFile, 'utf8');
  const ids = [...toml.matchAll(/^id = "([^"]+)"$/gm)].map(match => match[1]);
  assert.deepEqual(ids.slice().sort(), expectedIds.slice().sort());
  assert.equal((toml.match(/^\[\[sources\]\]$/gm) ?? []).length, 14);
  assert.equal((toml.match(/^\[\[tools\]\]$/gm) ?? []).length, 28);
  assert.equal((toml.match(/^readonly = true$/gm) ?? []).length, 14);
  assert.equal((toml.match(/^max_rows = 500$/gm) ?? []).length, 14);
  assert.equal((toml.match(/^name = "search_objects"$/gm) ?? []).length, 14);
  assert.equal((toml.match(/^timezone = "\+08:00"$/gm) ?? []).length, 14);
  const passwords = [...toml.matchAll(/^password = "(.*)"$/gm)].map(match => match[1]);
  assert.equal(passwords.length, 14);
  assert.equal((toml.match(/^password = "\$\{MCP_DB_150_PASSWORD\}"$/gm) ?? []).length, 7);
  assert.equal((toml.match(/^password = "\$\{MCP_DB_123_PASSWORD\}"$/gm) ?? []).length, 7);
  assert.equal((toml.match(/^user = "\$\{MCP_DB_150_USER\}"$/gm) ?? []).length, 7);
  assert.equal((toml.match(/^user = "\$\{MCP_DB_123_USER\}"$/gm) ?? []).length, 7);
  assert.equal((toml.match(/^host = "\$\{MCP_DB_150_HOST\}"$/gm) ?? []).length, 7);
  assert.equal((toml.match(/^host = "\$\{MCP_DB_123_HOST\}"$/gm) ?? []).length, 7);
  for (const id of expectedIds) {
    assert.equal((toml.match(new RegExp('^source = "' + id + '"$', 'gm')) ?? []).length, 2, id);
  }
  // 库名保持不带后缀，id 才带节点后缀
  for (const db of [...new Set([...expected150, ...expected123])]) {
    assert.ok(new RegExp('^database = "' + db + '"$', 'gm').test(toml), db);
  }
  for (const database of ['mysql', 'performance_schema', 'sys', 'information_schema']) {
    assert.ok(!ids.includes(database), database);
    assert.ok(!ids.some(id => id.startsWith(database + '_')), database);
  }
  const ids150 = ids.filter(id => id.endsWith('_150')).map(id => id.replace(/_150$/, '')).sort();
  const ids123 = ids.filter(id => id.endsWith('_123')).map(id => id.replace(/_123$/, '')).sort();
  assert.deepEqual(ids150, expected150.slice().sort());
  assert.deepEqual(ids123, expected123.slice().sort());
  for (const shared of ['c_iot', 'c_system', 'c_tag', 'nacos', 'wvp']) {
    assert.ok(ids.includes(shared + '_150') && ids.includes(shared + '_123'), shared);
  }
}

test('TOML 单文件含两节点 14 个只读 source（_150/_123 后缀）与 28 个工具，且不含明文口令', () => {
  assertReadonlyToml();
});

test('服务子目录按服务收敛，不预建占位服务；README/部署与接入文档覆盖单端点多节点', () => {
  const dirs = readdirSync(moduleDir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.deepEqual(dirs.sort(), ['docs', 'mysql', 'redis']);
  const model = rendered();
  assert.deepEqual(Object.keys(model.services), ['mysql']);
  assert.ok(existsSync(join(moduleDir, 'mysql', 'config', 'dbhub.toml')));
  const redisDir = readdirSync(join(moduleDir, 'redis')).sort();
  assert.deepEqual(redisDir, ['redis-mcp.sh']);
  const script = readFileSync(join(moduleDir, 'redis', 'redis-mcp.sh'), 'utf8');
  for (const needle of [
    '192.168.1.156:54083/mcp/redis@sha256:e886a7e9990a084a20d46adcea8e7c89d539271f1b453ffabdce4c3f96f27fa0',
    'inspection-platform-product_star-network',
    'redis-mcp-150.env', 'redis-mcp-123.env',
    'docker run --rm -i', '--env-file',
  ]) {
    assert.ok(script.includes(needle), needle);
  }
  assert.ok(!/AUTH_TOKEN|MCP_HTTP|streamable-http/.test(script), 'stdio 启动器不应包含 HTTP/令牌');
  const readme = readFileSync(join(moduleDir, 'README.md'), 'utf8');
  assert.ok(/^\|\s*`mysql`\s*\|/m.test(readme));
  assert.ok(readme.includes('redis-150') && readme.includes('redis-123'));
  for (const link of ['docs/deployment.md', 'docs/access.md', 'docs/access/codex.md', 'docs/access/magpie.md', '../skywalking/docs/mcp.md']) {
    assert.ok(readme.includes('(' + link + ')'), link);
    assert.ok(existsSync(join(moduleDir, link)), link);
  }
  const deployment = readFileSync(join(moduleDir, 'docs/deployment.md'), 'utf8');
  for (const key of Object.keys(defaults)) assert.ok(deployment.includes('`' + key + '`'), key);
  for (const needle of ['6.5 Redis stdio MCP', 'redis-mcp.sh', 'redis-mcp-150.env', 'redis-mcp-123.env', '53 个工具']) {
    assert.ok(deployment.includes(needle), needle);
  }
  const access = readFileSync(join(moduleDir, 'docs/access.md'), 'utf8');
  for (const needle of ['http://192.168.1.150:18084/mcp', 'http://127.0.0.1:18084/mcp', 'MYSQL_MCP_TOKEN', 'execute_sql_b_inspection_platform_150', 'execute_sql_b_detect_123', '28 个工具',
    'redis-mcp.sh', 'redis-150', 'redis-123', '53 个工具']) {
    assert.ok(access.includes(needle), needle);
  }
  for (const file of ['docs/access/codex.md', 'docs/access/magpie.md']) {
    const text = readFileSync(join(moduleDir, file), 'utf8');
    for (const key of ['mysql', 'MYSQL_MCP_TOKEN', '_150', '_123']) {
      assert.ok(text.includes(key), file + ':' + key);
    }
  }
  const codex = readFileSync(join(moduleDir, 'docs/access/codex.md'), 'utf8');
  for (const needle of ['redis-150', 'redis-123', 'redis-mcp.sh', 'C:/Windows/System32/OpenSSH/ssh.exe', 'mcp/magpie/hub/codex']) {
    assert.ok(codex.includes(needle), 'codex:' + needle);
  }
  const magpie = readFileSync(join(moduleDir, 'docs/access/magpie.md'), 'utf8');
  for (const needle of ['magpie library mcp add redis-150', 'magpie library mcp add redis-123', '--local --', 'transport: stdio', 'magpie gives Codex no server called redis-150']) {
    assert.ok(magpie.includes(needle), 'magpie:' + needle);
  }
});
