# dbgate-api

Allows run DbGate data-manipulation scripts.

Dynamic API authorization storage (PostgreSQL, MySQL or SQLite) is documented in
[RBAC storage](../../docs/rbac-storage.md), including configuration and the current delivery boundary.

## Installation

    yarn add dbgate-api

## Usage

This example exports table Customer info CSV file.

```javascript
const dbgateApi = require('dbgate-api');
const dbgatePluginMysql = require("dbgate-plugin-mysql");
const dbgatePluginCsv = require("dbgate-plugin-csv");

dbgateApi.registerPlugins(dbgatePluginMysql);

async function run() {
  const reader = await dbgateApi.tableReader({
    connection: { server: 'localhost', engine: 'mysql@dbgate-plugin-mysql', user: 'root', password: 'xxxx', database: 'Chinook' },
    pureName: 'Customer',
  });
  const writer = await dbgatePluginCsv.shellApi.writer({ fileName: 'Customer.csv' });
  await dbgateApi.copyStream(reader, writer);

  console.log('Finished job script');
}
dbgateApi.runScript(run);

```

Silly example, runs without any dependencies. Copy [fakeObjectReader](https://github.com/dbgate/dbgate/blob/master/packages/api/src/shell/fakeObjectReader.js) to [consoleObjectWriter](https://github.com/dbgate/dbgate/blob/master/packages/api/src/shell/consoleObjectWriter.js) .

```javascript

const dbgateApi = require('dbgate-api');
async function run() {
  const reader = await dbgateApi.fakeObjectReader();
  const writer = await dbgateApi.consoleObjectWriter();
  await dbgateApi.copyStream(reader, writer);
  console.log('Finished job script');
}
dbgateApi.runScript(run);

```

## dbgateApi functions

### dbgateApi.copyStream
Copies data from reader into writer. Reader and writer should be created from functions listed below.
```js
  await dbgateApi.copyStream(reader, writer);
```

For OData Advanced Export, use **Source configuration → Tables** to select one or more entity sets on the same server.
**All tables** adds all readable entity sets. **Remove all** clears the selection. Each table has its own column mapping and filters.

DuckDB and SQLite exports use the OData connection display name for the shared output file.
For example, the connection `duckdb_odata` produces `duckdb_odata.duckdb`. Unnamed connections use `export` as the base name.

**Concurrent tables** defaults to 5 for OData exports to DuckDB, CSV, JSON, JSONL, Excel and Parquet.
Choose 1–10 to match the service's request limits. Selecting 1 runs the tables in sequence.
As each table finishes, the next starts. Pages of a single table are read in order.
DuckDB tables share one output database with independent transactions. SQLite and live database targets run sequentially.
DuckDB, SQLite and Parquet file exports skip dynamic sources with no rows, including empty filter results.
These show **Skipped (no rows)** and the queue continues. An explicit schema still allows an empty table to be created.
If a copy fails, the queue stops taking new tables and waits for active copies to finish. Failed or cancelled Advanced Export jobs discard their temporary output files. This does not undo changes already written to a database or archive.
ZIP creation starts only after all copies succeed.

In Advanced Export, open **Map source tables/files → Columns** to set a **Filter** next to each source column.
Search **Source column** to narrow the list by field name. The **Use** header checkbox selects or clears only the visible rows.
The search does not filter exported data. Source names are read-only. Edit **Target column** to rename fields in the output.
The same mappings can be passed to `copyStream` through `options.columns`.

```js
  await dbgateApi.copyStream(reader, writer, {
    columns: [
      { src: 'name', dst: 'customer' },
      { src: 'score', dst: 'score', filter: '>=10', skip: true },
    ],
  });
```

Filters use the DataGrid row evaluator. All conditions must match the source row before columns are renamed or omitted.
Uncheck **Use** (`skip: true`) to filter on a field without exporting it. The example exports only the customer name.
Filtering happens in the stream, so the reader still fetches all source rows.

### dbgateApi.tableReader
Reads table or view.
```js
  const reader = await dbgateApi.tableReader({
    connection: { server: 'localhost', engine: 'postgres@dbgate-plugin-postgres', user: 'root', password: 'xxxx', database: 'DB_NAME' },
    schemaName: 'public',
    pureName: 'Customer',
  });
```

### dbgateApi.queryReader
Executes query and reads its result.
```js
  const reader = await dbgateApi.tableReader({
    connection: { server: 'localhost', engine: 'mysql@dbgate-plugin-mysql', user: 'root', password: 'xxxx', database: 'DB_NAME' },
    sql: 'SELECT * FROM Album',
  });
```

### dbgateApi.tableWriter
Imports data into table. Options are optional, default values are false.
- dropIfExists - if table already exists, it is dropped before import
- truncate - delete table content before import
- createIfNotExists - create table, if not exists
```js
  const reader = await dbgateApi.tableWriter({
    connection: { server: 'localhost', engine: 'mysql@dbgate-plugin-mysql', user: 'root', password: 'xxxx', database: 'DB_NAME' },
    pureName: 'Customer',
    options: {
      dropIfExists: false,
      truncate: false,
      createIfNotExists: false,
    }
  });
```

### dbgateApi.jsonLinesReader
Reads JSON lines data file. On first line could be structure. Every line contains one row as JSON serialized object.
```js
  const reader = await dbgateApi.jsonLinesReader({
    fileName: 'test.jsonl',
    encoding: 'utf-8',
    header: true,
    limitRows: null
  });
```

### dbgateApi.jsonLinesWriter
Writes JSON lines data file. On first line could be structure. Every line contains one row as JSON serialized object.
```js
  const reader = await dbgateApi.jsonLinesWriter({
    fileName: 'test.jsonl',
    encoding: 'utf-8',
    header: true
  });
```

### Export file history

Open **Export history** from the Advanced Export toolbar or the **+** menu to search, download or delete files after closing the export tab. **Output files** also supports deletion. Downloaded copies are independent. Web quick exports and Advanced Export share the same history and retention policy. Quick export automatically downloads the completed file. Desktop quick exports save directly to the chosen path. Existing runner files, scripts, backups and archives retain their previous lifecycle.

The default output location is `~/.dbgate/exports/<runid>/output/`, with ownership and completion metadata in the adjacent `record.json`. With a custom workspace the location is `<WORKSPACE_DIR>/exports/<runid>/output/`. The `run/` directory is reserved for other runner jobs. Use one API process per workspace. Signed-in users see their own exports. Anonymous access depends on an identifier in browser local storage. Clearing that storage loses access to earlier anonymous downloads. Desktop history belongs to the local workspace.

| API environment variable | Default | Purpose |
| --- | ---: | --- |
| `EXPORT_RETENTION_HOURS` | 24 | Maximum download lifetime from completion |
| `EXPORT_CLEANUP_MINUTES` | 30 | Background sweep interval |
| `EXPORT_MAX_GB` | 10 | Shared completed-file budget in GiB |

Under **Advanced configuration → Export files (all users)**, users with the `admin/settings` permission can change all three values. Other users have read-only access. On servers without permission restrictions, anyone with access can change these settings. **Apply** requires confirmation and immediately rechecks existing files against the new policy. The cleanup interval must be between one second and the Node.js timer maximum (about 24.8 days).

The environment variables provide startup defaults. Saved workspace settings in `exports/settings.json` take precedence across restarts. To restore environment defaults, stop the API, remove just this settings file, and restart the API.

Cleanup also runs at startup and after successful jobs. It removes abandoned jobs and expired files, then evicts whole jobs oldest first until within budget. A single oversized job can be evicted immediately. Running jobs and active downloads are protected. Expired files become unavailable immediately and are removed on a subsequent sweep.
