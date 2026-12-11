const { SqlDumper, arrayToHexString } = require('dbgate-tools');
const { isQualifiedSchemaName } = require('../qualifiedSchema');

class Dumper extends SqlDumper {
  autoIncrement() {}

  putFormattedValue(format, value) {
    if (format === 'f' && isQualifiedSchemaName(value?.schemaName)) {
      this.putRaw(`${value.schemaName}.${this.dialect.quoteIdentifier(value.pureName)}`);
      return;
    }
    super.putFormattedValue(format, value);
  }

  renameSqlObject(obj, newname) {
    this.putCmd('^alter %k %f ^rename ^to %i', this.getSqlObjectSqlName(obj.objectTypeField), obj, newname);
  }

  renameTable(obj, newname) {
    this.putCmd('^alter ^table %f ^rename ^to %i', obj, newname);
  }

  renameColumn(column, newcol) {
    this.putCmd('^alter ^table %f ^rename %i ^to %i', column, column.columnName, newcol);
  }
}

module.exports = Dumper;
