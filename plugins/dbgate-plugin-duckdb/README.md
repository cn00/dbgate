[![styled with prettier](https://img.shields.io/badge/styled_with-prettier-ff69b4.svg)](https://github.com/prettier/prettier)
[![NPM version](https://img.shields.io/npm/v/dbgate-plugin-sqlite.svg)](https://www.npmjs.com/package/dbgate-plugin-sqlite)

# dbgate-plugin-sqlite

Use DbGate for install of this plugin

## Connection options

On the Advanced tab, search for and add DuckDB configuration options. The available options and their descriptions
come from the installed DuckDB version. Values are passed to DuckDB as strings; invalid values are reported when
connecting. Sensitive option values are encrypted when saved and must be replaced to change them later.

Use `access_mode` to choose `AUTOMATIC`, `READ_ONLY`, or `READ_WRITE`. Existing read-only connections remain read-only.

Each DuckDB file is opened as a single-database connection. Attached databases appear as qualified schemas.
Existing connections created in server mode must be edited and saved again to use single-database mode.

## Advanced export

The DuckDB plugin provides Parquet, SQLite, and DuckDB output formats. Parquet creates one file per
source; SQLite and DuckDB create one file named after the source database (for example, `spm.sqlite` or
`spm.duckdb`) containing the mapped tables. DuckDB tables keep their source schema, and a single DuckDB export
can contain tables from multiple schemas. SQLite has no custom schema support, so source schemas are prefixed
to target table names with an underscore (for example, `sales_orders` in `main`). For sources without a
database name, the source name is used.
Table names must be distinct. SQLite export uses DuckDB's SQLite extension, which must be installed
or available for DuckDB to download.

Common numeric, boolean and binary columns are preserved. Date and timestamp columns are stored as
text in SQLite. Decimal values are also stored as text in SQLite, and types without a supported
mapping are stored as text. Objects and arrays are serialized as JSON. When the source supplies no
column type information, columns are stored as text.
