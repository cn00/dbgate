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
