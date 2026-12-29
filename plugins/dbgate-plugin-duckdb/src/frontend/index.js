import driver from './driver';

function getOutputFileName(sourceName, values, extension) {
  const source = String(values.sourceDatabaseName || sourceName || 'export')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/[. ]+$/g, '');
  return `${source || 'export'}.${extension}`;
}

export default {
  packageName: 'dbgate-plugin-duckdb',
  drivers: [driver],
  fileFormats: [
    {
      storageType: 'parquet',
      extension: 'parquet',
      name: 'Parquet',
      writerFunc: 'parquetWriter@dbgate-plugin-duckdb',
    },
    ...['sqlite', 'duckdb'].map(format => ({
      storageType: format,
      extension: format,
      name: format === 'sqlite' ? 'SQLite' : 'DuckDB',
      writerFunc: `${format}Writer@dbgate-plugin-duckdb`,
      getDefaultOutputName: sourceName => sourceName,
      getOutputParams: (sourceName, values) => ({
        fileName: getOutputFileName(sourceName, values, format),
        tableName: values[`targetName_${sourceName}`] || sourceName,
        schemaName: values.sourceSchemaName,
      }),
    })),
  ],
};
