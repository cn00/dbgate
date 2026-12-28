const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { ScriptWriterEval } = require('dbgate-tools');
const zipDirectory = require('./zipDirectory');
const unzipDirectory = require('./unzipDirectory');
const finalizer = require('./finalizer');
const excelWriter = require('../../../../plugins/dbgate-plugin-excel/src/backend/writer');
const xlsx = require('xlsx');

test('includes finalized Excel files in an evaluated ZIP export', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-zip-export-'));
  const fileName = path.join(directory, 'data.xlsx');
  const zipFile = path.join(directory, 'export.zip');
  const extracted = path.join(directory, 'extracted');
  try {
    const api = { finalizer, zipDirectory };
    excelWriter.initialize({ dbgateApi: api });
    await pipeline(
      Readable.from([
        { __isStreamHeader: true, columns: [{ columnName: 'name' }] },
        { name: 'example' },
      ]),
      await excelWriter({ fileName })
    );
    expect(fs.existsSync(fileName)).toBe(false);
    await new ScriptWriterEval(api, null, null, 'run').zipDirectory(directory, zipFile);
    await unzipDirectory(zipFile, extracted);
    const workbook = xlsx.readFile(path.join(extracted, 'data.xlsx'));
    expect(xlsx.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]])).toEqual([{ name: 'example' }]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects when the ZIP output cannot be created', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-zip-export-'));
  try {
    await expect(zipDirectory(directory, path.join(directory, 'missing', 'export.zip'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
