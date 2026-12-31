const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const { randomUUID } = require('crypto');
const { createExportHistory } = require('./exportHistory');

const alice = { user: { login: 'alice', amoid: 'local' } };
const bob = { user: { login: 'bob', amoid: 'local' } };
let root;
let history;
let now;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'dbgate-history-'));
  now = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  history = createExportHistory(root);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

async function create(req = alice, name = 'data.csv') {
  const runid = randomUUID();
  const output = await history.begin(runid, req);
  await fs.writeFile(path.join(output, name), '1234');
  return { runid, output };
}

test('restarts preserve finished outputs, including identically named files, for the owner only', async () => {
  const a = await create();
  await history.finish(a.runid, true);
  now++;
  const b = await create();
  await history.finish(b.runid, true);
  history = createExportHistory(root);
  await history.cleanup();
  const result = await history.list(alice);
  expect(result.files.map(file => file.runid)).toEqual([b.runid, a.runid]);
  expect(result.files[0].expiresAt).toBe(now + 86400000);
  expect((await history.list(bob)).files).toEqual([]);
  await expect(history.acquire(a.runid, 'data.csv', bob)).rejects.toThrow('unavailable');
  await expect(history.remove(a.runid, 'data.csv', bob)).rejects.toThrow('unavailable');
  await expect(history.remove(a.runid, '../record.json', alice)).rejects.toThrow('unavailable');
  await expect(history.acquire('../', 'data.csv', alice)).rejects.toThrow('Invalid');
  await history.remove(a.runid, 'data.csv', alice);
  expect((await history.list(alice)).files).toHaveLength(1);
});

test('expired downloads stay on disk until the last response closes', async () => {
  const { runid, output } = await create();
  await history.finish(runid, true);
  const a = await history.acquire(runid, 'data.csv', alice);
  const b = await history.acquire(runid, 'data.csv', alice);
  await expect(history.remove(runid, 'data.csv', alice)).rejects.toThrow('in progress');
  a.release();
  a.release();
  now += 86400001;
  await history.cleanup();
  expect(await fs.readFile(b.path, 'utf8')).toBe('1234');
  expect((await history.list(alice)).files).toHaveLength(0);
  b.release();
  await history.cleanup();
  await expect(fs.stat(output)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('enforces quota oldest first and protects active exports even when older than retention', async () => {
  history = createExportHistory(root, { limit: 6, retention: 100 });
  const active = await create();
  now += 101;
  const old = await create();
  await history.finish(old.runid, true);
  now++;
  const latest = await create();
  await history.finish(latest.runid, true);
  await expect(fs.stat(old.output)).rejects.toMatchObject({ code: 'ENOENT' });
  expect((await history.list(alice)).files.map(x => x.runid)).toEqual([latest.runid]);
  await fs.stat(active.output);
  await history.finish(active.runid, false);
  await expect(fs.stat(active.output)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('anonymous browser ownership and per-file deletion preserve sibling files', async () => {
  const browser = () => ({ user: { amoid: 'none' }, headers: { 'x-dbgate-export-id': randomUUID() } });
  const req = browser();
  const { runid, output } = await create(req);
  await fs.writeFile(path.join(output, 'second.csv'), 'other');
  await history.finish(runid, true);
  expect((await history.list(browser())).files).toEqual([]);
  await history.remove(runid, 'data.csv', req);
  expect((await history.list(req)).files.map(x => x.name)).toEqual(['second.csv']);
});

test('startup removes abandoned jobs but leaves unrelated directories untouched', async () => {
  const abandoned = await create();
  const other = path.join(root, randomUUID());
  await fs.mkdir(other);
  history = createExportHistory(root);
  await history.cleanup();
  await expect(fs.stat(abandoned.output)).rejects.toMatchObject({ code: 'ENOENT' });
  await fs.stat(other);
});

test('changing workspace settings updates existing expiry and survives restart', async () => {
  const { runid } = await create();
  await history.finish(runid, true);
  const updated = { hours: 2, minutes: 5, gib: 0.5 };
  await history.configure(updated);
  await expect(history.configure({ ...updated, minutes: 0 })).rejects.toThrow('Invalid');
  expect(history.settings()).toEqual(updated);
  history = createExportHistory(root);
  expect(history.settings()).toEqual(updated);
  expect((await history.list(alice)).files[0].expiresAt).toBe(now + 7200000);
});

test('serves SQLite and ZIP attachments from a hidden .dbgate workspace only to their owner', async () => {
  history = createExportHistory(path.join(root, '.dbgate', 'exports'));
  const browserId = randomUUID();
  const owner = { headers: { 'x-dbgate-export-id': browserId } };
  const { runid, output } = await create(owner, 'spm.sqlite');
  const zip = 'zip-archive-2026-12-31-17-17-14.zip';
  await fs.writeFile(path.join(output, zip), 'zip contents');
  await history.finish(runid, true);

  const app = require('express')();
  app.get('/runners/export-data/:runid/:name', history.download);
  const server = app.listen(0, '127.0.0.1');
  try {
    await require('events').once(server, 'listening');
    const get = (name, id = browserId) =>
      fetch(`http://127.0.0.1:${server.address().port}/runners/export-data/${runid}/${encodeURIComponent(name)}`, {
        headers: { 'x-dbgate-export-id': id },
      });
    for (const [name, contents] of [['spm.sqlite', '1234'], [zip, 'zip contents']]) {
      const response = await get(name);
      expect(response.status).toBe(200);
      expect([`attachment; filename=${name}`, `attachment; filename="${name}"`]).toContain(
        response.headers.get('content-disposition')
      );
      expect(await response.text()).toBe(contents);
    }
    expect((await get(zip, randomUUID())).status).toBe(404);
    expect((await get('../record.json')).status).toBe(404);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
