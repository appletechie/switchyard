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
  service.customGitUrl = 'https://example.org/another-app.git';
  await assert.rejects(deploy(api, config), /Refusing/);
  assert.equal(calls.filter(c => c === 'compose.deploy').length, 2);
});
