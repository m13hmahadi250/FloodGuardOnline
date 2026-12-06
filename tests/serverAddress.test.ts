import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeServerAddress, resolveServerAddress, buildInvitationUrl } from '../src/network/serverAddress';
import { validateDeploymentEnvironment } from '../scripts/check-deployment.mjs';

test('local development addresses support LAN and IPv6 without guessing a server on public static hosts', () => {
  for (const hostname of ['localhost', '192.168.1.20', '10.0.0.2', '172.16.0.5', 'host.local']) {
    assert.equal(resolveServerAddress(undefined, { protocol: 'http:', hostname, host: `${hostname}:3000` }), `ws://${hostname}:2567`);
  }
  assert.equal(resolveServerAddress('', { protocol: 'http:', hostname: '[::1]', host: '[::1]:3000' }), 'ws://[::1]:2567');
  assert.equal(resolveServerAddress('', { protocol: 'https:', hostname: 'floodguardbd.vercel.app', host: 'floodguardbd.vercel.app' }), '');
  assert.equal(resolveServerAddress(' wss://crew.onrender.com ', { protocol: 'https:', hostname: 'floodguardbd.vercel.app', host: 'floodguardbd.vercel.app' }), 'wss://crew.onrender.com');
});

test('secure pages reject mixed content and credentials while normalizing equivalent reconnect endpoints', () => {
  assert.equal(normalizeServerAddress(' https://crew.onrender.com/ ', 'https:'), 'wss://crew.onrender.com');
  assert.equal(normalizeServerAddress('http://localhost:2567/', 'http:'), 'ws://localhost:2567');
  for (const address of ['', 'invalid', 'ws://crew.example', 'http://crew.example', 'wss://name:secret@crew.example', 'wss://crew.example?token=secret', 'wss://crew.example#room', 'file:///tmp/server']) {
    assert.throws(() => normalizeServerAddress(address, 'https:'));
  }
});

test('Vercel builds without a backend; supplied production endpoints must still be secure and public', () => {
  validateDeploymentEnvironment({});
  for (const env of [
    { VERCEL: '1' },
    { VERCEL: '1', VITE_MULTIPLAYER_URL: '' },
    { VERCEL: '1', VITE_MULTIPLAYER_URL: '  ', VITE_MULTIPLAYER_SERVERS: '  ' },
    { VERCEL: '1', VITE_PUBLIC_APP_URL: 'https://floodguardbd.vercel.app' },
  ]) assert.doesNotThrow(() => validateDeploymentEnvironment(env));
  assert.throws(() => validateDeploymentEnvironment({ VERCEL: '1', VITE_PUBLIC_APP_URL: 'http://game.example.com' }));
  validateDeploymentEnvironment({ VERCEL: '1', VITE_MULTIPLAYER_URL: 'wss://crew.onrender.com' });
  validateDeploymentEnvironment({ VERCEL: '1', VITE_MULTIPLAYER_URL: 'https://crew.onrender.com' });
  for (const address of ['not-a-url', 'ws://crew.onrender.com', 'wss://localhost:2567', 'wss://10.0.0.2', 'wss://example.invalid', 'wss://user:password@crew.onrender.com', 'wss://crew.onrender.com?token=secret']) {
    assert.throws(() => validateDeploymentEnvironment({ VERCEL: '1', VITE_MULTIPLAYER_URL: address }));
  }
  assert.throws(() => validateDeploymentEnvironment({ VERCEL: '1', VITE_MULTIPLAYER_URL: 'wss://game.example.com', VITE_PUBLIC_APP_URL: 'https://game.example.com' }));
});

test('invitations follow domain changes and preserve only room and configured region', () => {
  assert.equal(buildInvitationUrl('https://floodguardbd.vercel.app/?stale=1#relief', undefined, 'FLOOD-ABC123', 'asia'), 'https://floodguardbd.vercel.app/?room=FLOOD-ABC123&region=asia#multiplayer');
  assert.equal(buildInvitationUrl('https://floodguardonline.vercel.app/?stale=1#relief', undefined, 'FLOOD-ABC123'), 'https://floodguardonline.vercel.app/?room=FLOOD-ABC123#multiplayer');
  assert.equal(buildInvitationUrl('https://preview.example.com/', 'https://game.example.com/play/', 'FLOOD-ABC123', 'europe'), 'https://game.example.com/play/?room=FLOOD-ABC123&region=europe#multiplayer');
  assert.throws(() => buildInvitationUrl('https://game.example.com/', 'http://game.example.com/', 'FLOOD-ABC123'));
  assert.throws(() => buildInvitationUrl('https://game.example.com/', 'https://user:secret@game.example.com/', 'FLOOD-ABC123'));
});

test('Vercel accepts configurable regions and a migrated frontend without source hostnames', () => {
  const servers = [{ id: 'asia', name: 'Asia', url: 'wss://asia.example.com' }, { id: 'europe', name: 'Europe', url: 'https://eu.example.com' }];
  for (const frontend of ['https://floodguardbd.vercel.app', 'https://floodguardonline.vercel.app', 'https://rescue.example.org']) {
    validateDeploymentEnvironment({ VERCEL: '1', VITE_MULTIPLAYER_SERVERS: JSON.stringify(servers), VITE_PUBLIC_APP_URL: frontend });
  }
  for (const regions of ['bad json', '[]', '{}', JSON.stringify([servers[0], servers[0]]), JSON.stringify([{ ...servers[0], url: 'ws://asia.example.com' }])]) {
    assert.throws(() => validateDeploymentEnvironment({ VERCEL: '1', VITE_MULTIPLAYER_SERVERS: regions }));
  }
});
