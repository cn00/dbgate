const fs = require('fs/promises');
const path = require('path');
const AsyncLock = require('async-lock');
const { getLogger, extractErrorLogData } = require('dbgate-tools');
const { datadir } = require('./directories');
const { isValidRunId } = require('./security');

const logger = getLogger('exportHistory');
const report = (error, runid) =>
  logger.error(extractErrorLogData(error, { runid }), 'DBGM-00000 Export file maintenance failed');

function ownerOf(req) {
  if (!req) return 'desktop';
  const user = req.user;
  const id = user?.rbacUserId ?? user?.login ?? req.auth?.user;
  if (id) return JSON.stringify([user?.amoid, id]);
  const browser = req.headers?.['x-dbgate-export-id'];
  if (!isValidRunId(browser)) throw new Error('DBGM-00000 Missing export owner');
  return require('crypto').createHash('sha256').update(browser).digest('hex');
}

function setting(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function createExportHistory(root, {
  retention = setting('EXPORT_RETENTION_HOURS', 24) * 3600000,
  interval = setting('EXPORT_CLEANUP_MINUTES', 30) * 60000,
  limit = setting('EXPORT_MAX_GB', 10) * 1024 ** 3,
} = {}) {
  const lock = new AsyncLock();
  const exclusive = fn => lock.acquire('exports', fn);
  const downloads = new Map();
  const active = new Set();
  let timer;
  const settingsPath = path.join(root, 'settings.json');
  function settings() {
    return { hours: retention / 3600000, minutes: interval / 60000, gib: limit / 1024 ** 3 };
  }

  function validate({ hours, minutes, gib }) {
    if (![hours, minutes, gib].every(n => Number.isFinite(n) && n > 0) ||
        minutes * 60000 < 1000 || minutes * 60000 > 2147483647 ||
        hours * 3600000 > 8e15 || gib * 1024 ** 3 > Number.MAX_SAFE_INTEGER) {
      throw new Error('DBGM-00000 Invalid export retention, cleanup interval or capacity');
    }
    return { hours, minutes, gib };
  }

  function apply({ hours, minutes, gib }) {
    retention = hours * 3600000;
    interval = minutes * 60000;
    limit = gib * 1024 ** 3;
  }

  try {
    apply(validate(JSON.parse(require('fs').readFileSync(settingsPath, 'utf8'))));
  } catch (error) {
    if (error.code !== 'ENOENT') report(error);
  }

  function configure(values) {
    return exclusive(async () => {
      const updated = validate(values);
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      await fs.writeFile(settingsPath + '.tmp', JSON.stringify(updated), { mode: 0o600 });
      await fs.rename(settingsPath + '.tmp', settingsPath);
      apply(updated);
      if (timer) {
        clearInterval(timer);
        timer = null;
        start();
      }
      return settings();
    });
  }

  function directory(runid) {
    if (!isValidRunId(runid)) throw new Error('DBGM-00000 Invalid export ID');
    return path.join(root, runid);
  }

  async function writeRecord(dir, record) {
    const tmp = path.join(dir, 'record.tmp');
    await fs.writeFile(tmp, JSON.stringify(record), { mode: 0o600 });
    await fs.rename(tmp, path.join(dir, 'record.json'));
  }

  async function readRecord(runid) {
    const dir = directory(runid);
    try {
      if (!(await fs.lstat(dir)).isDirectory()) return null;
      const record = JSON.parse(await fs.readFile(path.join(dir, 'record.json'), 'utf8'));
      return { ...record, runid };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function files(record) {
    const folder = path.join(directory(record.runid), 'output');
    if (!(await fs.lstat(folder)).isDirectory()) return [];
    const result = [];
    for (const name of await fs.readdir(folder)) {
      if (name.startsWith('.') || name.includes('\\')) continue;
      const file = path.join(folder, name);
      const stat = await fs.lstat(file);
      if (stat.isFile()) result.push({
        runid: record.runid, name, size: stat.size, path: file, managed: true,
        completedAt: record.completedAt, expiresAt: record.completedAt + retention,
      });
    }
    return result;
  }

  const purge = runid => fs.rm(directory(runid), { recursive: true, force: true });
  const expired = record => record.completedAt + retention <= Date.now();

  // Serialize deletion with download acquisition. Active streams hold a lease
  // on the whole run until the response closes (including aborted downloads).
  async function sweep() {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const completed = [];
    let total = 0;
    for (const runid of await fs.readdir(root)) {
      if (!isValidRunId(runid) || active.has(runid)) continue;
      try {
        const record = await readRecord(runid);
        if (!record) continue;
        if (!record.completedAt || expired(record)) {
          if (!downloads.has(runid)) await purge(runid);
          continue;
        }
        const entries = await files(record);
        if (!entries.length) {
          if (!downloads.has(runid)) await purge(runid);
          continue;
        }
        const size = entries.reduce((sum, item) => sum + item.size, 0);
        total += size;
        completed.push({ ...record, size });
      } catch (error) {
        report(error, runid);
      }
    }
    for (const record of completed.sort((a, b) => a.completedAt - b.completedAt)) {
      if (total <= limit) break;
      if (downloads.has(record.runid)) continue;
      await purge(record.runid);
      total -= record.size;
    }
  }

  const cleanup = () => exclusive(sweep);
  function start() {
    if (timer) return;
    const run = () => cleanup().catch(error => report(error));
    run();
    timer = setInterval(run, Math.min(interval, 2147483647));
    timer.unref();
  }

  function begin(runid, req) {
    return exclusive(async () => {
      const owner = ownerOf(req);
      const dir = directory(runid);
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      await fs.mkdir(dir, { mode: 0o700 });
      try {
        await writeRecord(dir, { owner });
        const output = path.join(dir, 'output');
        await fs.mkdir(output);
        active.add(runid);
        return output;
      } catch (error) {
        await purge(runid);
        throw error;
      }
    });
  }

  function finish(runid, success) {
    return exclusive(async () => {
      if (!active.delete(runid)) return;
      if (!success) return purge(runid);
      const record = await readRecord(runid);
      await writeRecord(directory(runid), { owner: record.owner, completedAt: Date.now() });
      await sweep();
    }).catch(error => report(error, runid));
  }

  async function ownedFiles(runid, req) {
    const record = await readRecord(runid);
    if (!record || record.owner !== ownerOf(req) || !record.completedAt || expired(record)) return [];
    return files(record);
  }

  // Desktop clients use the local path for Show in folder.
  function visibleFiles(entries, req) {
    return req ? entries.map(({ path, ...file }) => file) : entries;
  }

  function list(req) {
    return exclusive(async () => {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const entries = [];
      for (const runid of await fs.readdir(root)) {
        if (!isValidRunId(runid) || active.has(runid)) continue;
        try {
          entries.push(...await ownedFiles(runid, req));
        } catch (error) {
          report(error, runid);
        }
      }
      return { files: visibleFiles(entries.sort((a, b) => b.completedAt - a.completedAt), req), limit, retention, interval };
    });
  }

  async function findFile(runid, name, req) {
    const item = (await ownedFiles(runid, req)).find(file => file.name === name);
    if (!item) throw new Error('DBGM-00000 Export file unavailable or expired');
    return item;
  }

  function remove(runid, name, req) {
    return exclusive(async () => {
      const item = await findFile(runid, name, req);
      if (downloads.has(runid)) throw new Error('DBGM-00000 Export download in progress');
      await fs.unlink(item.path);
      if (!(await ownedFiles(runid, req)).length) await purge(runid);
      return { state: 'ok' };
    });
  }

  function acquire(runid, name, req) {
    return exclusive(async () => {
      const file = await findFile(runid, name, req);
      downloads.set(runid, (downloads.get(runid) || 0) + 1);
      let released = false;
      return {
        path: file.path,
        release() {
          if (released) return;
          released = true;
          const count = downloads.get(runid) - 1;
          if (count) downloads.set(runid, count);
          else downloads.delete(runid);
        },
      };
    });
  }

  async function download(req, res) {
    let lease;
    try {
      lease = await acquire(req.params.runid, req.params.name, req);
      if (res.destroyed) return lease.release();
      res.once('close', lease.release);
      res.set('Cache-Control', 'private, no-store');
      // Keep hidden workspace ancestors such as ~/.dbgate outside Express's dotfile check.
      const name = path.basename(lease.path);
      res.download(name, name, { root: path.dirname(lease.path) }, error => {
        lease.release();
        if (error && !res.headersSent) res.status(404).end();
      });
    } catch (error) {
      lease?.release();
      res.status(404).end();
    }
  }

  return { start, begin, finish, cleanup, list, remove, acquire, download, settings, configure,
    owns: async (runid, req) => (await readRecord(runid))?.owner === ownerOf(req),
    files: (runid, req) => exclusive(async () => visibleFiles(await ownedFiles(runid, req), req)),
    isManaged: runid => active.has(runid) || require('fs').existsSync(directory(runid)),
  };
}

let instance;
function exportHistory() {
  if (!instance) instance = createExportHistory(path.join(datadir(), 'exports'));
  return instance;
}

module.exports = { createExportHistory, exportHistory };
