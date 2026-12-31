// Take the next table as soon as a slot frees up. On error, stop dispatching
// and wait for active streams to close before runScript exits the process.
async function runExportQueue(tasks, concurrency = 5) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10) {
    throw new Error('DBGM-00000 Export concurrency must be an integer from 1 to 10');
  }
  let next = 0;
  let failure;
  async function worker() {
    while (!failure && next < tasks.length) {
      const task = tasks[next++];
      try {
        await task();
      } catch (error) {
        failure ??= error || new Error('DBGM-00000 Table export failed');
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  if (failure) throw failure;
}

module.exports = runExportQueue;
