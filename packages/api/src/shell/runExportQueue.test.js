const runExportQueue = require('./runExportQueue');
const { jsonScriptToJavascript, ScriptWriterJson } = require('dbgate-tools');

function exportScript() {
  const script = new ScriptWriterJson();
  for (let i = 0; i < 7; i++) {
    script.assign('source' + i, 'restDataReader', { endpoint: '/' + i });
    script.assign('target' + i, 'jsonWriter', { fileName: i + '.json' });
    script.assignValue('map' + i, [{ src: 'id', dst: 'id' + i }]);
    script.copyStream('source' + i, 'target' + i, 'map' + i, 'table' + i);
    script.endLine();
  }
  script.zipDirectory('.', 'result.zip');
  return script.getScript();
}

test.each([1, 5])('generated export runs %i tables at a time and zips after all copies', async concurrency => {
  const source = await jsonScriptToJavascript({ ...exportScript(), exportConcurrency: concurrency });
  const events = [];
  let active = 0;
  let peak = 0;
  const api = {
    runExportQueue,
    restDataReader: async ({ endpoint }) => Number(endpoint.slice(1)),
    jsonWriter: async ({ fileName }) => fileName,
    async copyStream(i, fileName, { columns, progressName }) {
      expect(fileName).toBe(i + '.json');
      expect(columns[0].dst).toBe('id' + i);
      expect(progressName).toBe('table' + i);
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setImmediate(resolve));
      active--;
      events.push(i);
    },
    finalizer: { run: () => events.push('close') },
    zipDirectory: () => events.push('zip'),
  };
  await new Function('dbgateApi', 'return (async () => {' + source + '})()')(api);
  expect(peak).toBe(concurrency);
  expect(events).toEqual([0, 1, 2, 3, 4, 5, 6, 'close', 'zip']);
});

test('default queue refills free slots without waiting for the slowest table', async () => {
  const started = [];
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const result = runExportQueue(Array.from({ length: 6 }, (_, i) => async () => {
    started.push(i);
    if (!i) await slow;
  }));
  expect(started).toHaveLength(5);
  await Promise.resolve();
  expect(started).toHaveLength(6);
  release();
  await result;
});

test('failure stops dispatch and drains active copies before rejecting', async () => {
  const events = [];
  await expect(runExportQueue([
    async () => { throw new Error('copy failed'); },
    async () => { await new Promise(resolve => setImmediate(resolve)); events.push('finished'); },
    async () => events.push('queued'),
  ], 2)).rejects.toThrow('copy failed');
  expect(events).toEqual(['finished']);
});

test('rejects invalid limits before generating code', async () => {
  await expect(jsonScriptToJavascript({ ...exportScript(), exportConcurrency: '5' })).rejects.toThrow('Invalid export concurrency');
});
