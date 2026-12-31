const path = require('path');
const driver = require('./driver');

// Each table needs its own transaction, but concurrent handles for one output
// file must share a DuckDB instance, including while it is still opening.
const files = new Map();

async function openExportConnection(fileName) {
  const key = path.resolve(fileName);
  let entry = files.get(key);
  if (!entry) {
    entry = { opening: driver.connect({ databaseFile: key }), users: 0 };
    files.set(key, entry);
  }
  entry.users++;
  let owner;
  let client;
  async function close() {
    try {
      if (client) client.disconnectSync();
    } finally {
      if (--entry.users === 0) {
        files.delete(key);
        if (owner) await driver.close(owner);
      }
    }
  }
  try {
    owner = await entry.opening;
    client = await owner.instance.connect();
    return { client, close };
  } catch (error) {
    await close();
    throw error;
  }
}

module.exports = openExportConnection;
