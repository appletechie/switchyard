'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { parseEnv } = require('node:util');
const helpers = import('../scripts/deploy-dokploy.mjs');

function settings() {
  return {
    SWITCHYARD_BIND_IP: '100.100.1.2',
    SWITCHYARD_SITE: 'server.example:8787',
    SWITCHYARD_HASH_B64: Buffer.from('$2a$12$' + 'x'.repeat(53)).toString('base64'),
    SWITCHYARD_CONNECTOR_ENCRYPTION_KEY: randomBytes(32).toString('hex')
  };
}

test('Dokploy command confines the API credential and publishes only its private runtime settings', async () => {
  const { client, runtimeConfig } = await helpers;
  const input = { ...settings(), DOKPLOY_API_KEY: 'test-only', PATH: 'local' };
  assert.deepEqual(parseEnv(runtimeConfig(input)), Object.fromEntries(
    Object.entries(input).filter(([k]) => k.startsWith('SWITCHYARD_'))
  ));
  assert.throws(() => client('http://example.org', 'fake'), /HTTPS/);
  assert.throws(() => client('http://100.128.0.1', 'fake'), /HTTPS/);
  assert.throws(() => runtimeConfig({ ...input, SWITCHYARD_BIND_IP: '0.0.0.0' }), /address/);
  assert.throws(() => runtimeConfig({ ...input, SWITCHYARD_SITE: 'host:8787\nEXTRA=x' }), /hostname/);
  assert.throws(() => runtimeConfig({ ...input, SWITCHYARD_CONNECTOR_ENCRYPTION_KEY: '' }), /connector key/);
});

test('Dokploy provisioning confirms the Git source and stable encryption key before deploying', async () => {
  const { deploy } = await helpers;
  const config = settings();
  let project, service;
  const calls = [];
  const api = async (route, data, query) => {
    calls.push(route);
    switch (route) {
      case 'project.all': return project ? [project] : [];
      case 'project.create':
        project = { ...data, projectId: 'p' };
        return { project };
      case 'environment.byProjectId':
        assert.equal(query.projectId, 'p');
        return [{ name: 'production', environmentId: 'e' }];
      case 'environment.one':
        assert.equal(query.environmentId, 'e');
        return { compose: service ? [service] : [] };
      case 'compose.create':
        assert.equal(data.composeType, 'docker-compose');
        service = { ...data, composeId: 'c' };
        return service;
      case 'compose.one':
        assert.equal(query.composeId, 'c');
        return service;
      case 'compose.saveEnvironment':
      case 'compose.update':
        Object.assign(service, data);
        return service;
      case 'compose.deploy':
        assert.equal(data.composeId, 'c');
        assert.equal(service.createEnvFile, true);
        assert.equal(service.autoDeploy, false);
        assert.equal(service.composePath, './compose.yaml');
        assert.deepEqual(parseEnv(service.env), config);
        return true;
      default: throw Error(route);
    }
  };
  await deploy(api, config);
  await deploy(api, config);
  assert.equal(calls.filter(c => c === 'compose.create').length, 1);
  assert.equal(calls.filter(c => c === 'project.create').length, 1);
  await assert.rejects(deploy(api, settings()), /different encryption key/);
  const env = service.env;
  service.env += '\nSWITCHYARD_WORKER_MODE=only\nSWITCHYARD_RUNTIME_MODE=external-only';
  await assert.rejects(deploy(api, config), /other settings/);
  assert.equal(calls.filter(c => c === 'compose.saveEnvironment').length, 2);
  assert.match(service.env, /external-only/);
  service.env = env;
  service.customGitUrl = 'https://example.org/another-app.git';
  await assert.rejects(deploy(api, config), /Refusing/);
  assert.equal(calls.filter(c => c === 'compose.deploy').length, 2);
});

test('rendered Compose keeps the gateway private, caps the app and preserves home', t => {
  const { spawnSync } = require('node:child_process');
  const cwd = require('node:path').resolve(__dirname, '..');
  // The rehearsal branch carries the rollback file and must bind a different
  // private port. Assert an exact port for each checkout, never accept either.
  const rehearsal = require('node:fs').existsSync(require('node:path').join(cwd,'compose.baseline.yaml'));
  const port = rehearsal ? 18787 : 8787;
  const run = args => spawnSync(args[0], args.slice(1), { cwd, encoding: 'utf8', env: { ...process.env, ...settings(),
    SWITCHYARD_SITE:'server.example:'+port,
    SWITCHYARD_RUNTIME_MODE:'', SWITCHYARD_WORKER_MODE:'', SWITCHYARD_WORKER_POLICY:'',
    SWITCHYARD_WORKER_OPENAI_KEY:'', SWITCHYARD_WORKER_ANTHROPIC_KEY:'' } });
  const cli = [['docker', 'compose'], ['docker-compose']].find(args => run([...args, 'version']).status === 0);
  if (!cli) return t.skip('Docker Compose is unavailable');
  const result = run([...cli, '-f', 'compose.yaml', 'config', '--format', 'json']);
  assert.equal(result.status, 0, result.stderr);
  const { services: { switchyard: app, gateway, 'runtime-worker': worker } } = JSON.parse(result.stdout);
  for (const service of [app, gateway, worker]) {
    assert.equal(service.read_only, true);
    assert.deepEqual(service.cap_drop, ['ALL']);
    assert.ok(service.security_opt.includes('no-new-privileges:true'));
    assert.equal(service.labels['traefik.enable'], 'false');
    assert.ok(!service.privileged);
  }
  assert.equal(Number(app.cpus), 2);
  assert.equal(Number(app.mem_limit), 2 * 1024 ** 3);
  assert.equal(Number(app.pids_limit), 256);
  assert.deepEqual(app.tmpfs, ['/tmp:size=256m,mode=1777,nosuid,nodev']);
  assert.deepEqual(app.volumes.map(v => [v.type, v.source, v.target, !!v.read_only]),
    [['volume', 'home', '/home/node', false], ['volume', 'runtime-ipc', '/run/switchyard-runtime', true]]);
  assert.equal(app.environment.SWITCHYARD_RUNTIME_MODE, 'mixed');
  assert.equal(app.environment.SWITCHYARD_WORKER_MODE, 'off');
  assert.equal(app.environment.SWITCHYARD_WORKER_POLICY, '[]');
  assert.equal(app.environment.SWITCHYARD_WORKER_OPENAI_KEY, '');
  assert.equal(app.environment.SWITCHYARD_WORKER_ANTHROPIC_KEY, '');
  assert.ok(!app.depends_on?.['runtime-worker']);
  assert.equal(worker.network_mode, 'none');
  assert.equal(worker.user, '1000:1000');
  assert.equal(worker.ports?.length || 0, 0);
  assert.deepEqual(worker.environment || {}, {});
  assert.deepEqual(worker.volumes.map(v => [v.type, v.source, v.target]),
    [['volume','runtime-ipc','/run/switchyard-runtime']]);
  assert.equal(Number(worker.cpus), 1);
  assert.equal(Number(worker.mem_limit), 768 * 1024 ** 2);
  assert.equal(Number(worker.pids_limit), 80);
  assert.deepEqual(app.ports.map(p => [p.host_ip, Number(p.published), p.target]),
    [['100.100.1.2', port, 8080]]);
  assert.equal(gateway.environment.SWITCHYARD_SITE,'server.example:'+port);
  assert.equal(gateway.network_mode, 'service:switchyard');
  assert.equal(gateway.ports?.length || 0, 0);
  assert.equal(gateway.depends_on.switchyard.condition, 'service_healthy');
  assert.equal(gateway.volumes.length, 1);
  assert.ok(gateway.volumes[0].read_only);
  assert.ok(!('SWITCHYARD_CONNECTOR_ENCRYPTION_KEY' in gateway.environment));
  assert.ok(!('SWITCHYARD_HASH_B64' in app.environment));
});
