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
If a copy fails, the queue stops taking new tables and waits for active copies to finish. Completed tables remain in the output.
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
