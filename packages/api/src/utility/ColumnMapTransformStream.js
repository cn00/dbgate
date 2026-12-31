const stream = require('stream');
const { compileCompoudEvalCondition } = require('dbgate-filterparser');
const { evaluateCondition } = require('dbgate-sqltree');
const { transformRowUsingColumnMap } = require('dbgate-tools');

class ColumnMapTransformStream extends stream.Transform {
  constructor(columns) {
    super({ objectMode: true });
    this.columns = columns.filter(column => !column.skip);
    // Compile once per mapping so duplicate source columns can have different conditions.
    this.conditions = columns
      .filter(column => column.filter?.trim())
      .map(({ src, filter }) => {
        const condition = compileCompoudEvalCondition({ [src]: filter });
        if (!condition) throw new Error(`DBGM-00000 Invalid export filter for column ${src}`);
        return condition;
      });
  }
  _transform(chunk, encoding, done) {
    if (chunk.__isStreamHeader) {
      // skip stream header
      done();
      return;
    }

    if (chunk.__isStreamInfo) {
      done(null, chunk);
      return;
    }
    if (this.conditions.every(condition => evaluateCondition(condition, chunk))) {
      this.push(transformRowUsingColumnMap(chunk, this.columns));
    }
    done();
  }
}

module.exports = ColumnMapTransformStream;
