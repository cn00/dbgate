module.exports = {
  connections_meta: true,
  connections_access: { permission: 'admin/connections' },
  async connections(req) {
    return null;
  },

  async getExportedDatabase() {
    return {};
  },

  getConnection_meta: true,
  getConnection_access: { permission: 'admin/connections' },
  async getConnection({ conid }) {
    return null;
  },

  getConnectionsForLoginPage_meta: true,
  getConnectionsForLoginPage_access: 'public',
  async getConnectionsForLoginPage() {
    return null;
  },

  getStorageConnectionError() {
    return null;
  },

  readConfig_meta: true,
  readConfig_access: { permission: 'admin/settings' },
  async readConfig({ group }) {
    return {};
  },

  sendAuditLog_meta: true,
  sendAuditLog_access: 'user',
  async sendAuditLog({}) {
    return null;
  },

  startRefreshLicense() {},

  async getUsedEngines() {
    return null;
  },

  async readQueryHistory({ skip, limit, filter }, req) {
    return null;
  },

  async writeQueryHistory({ data }, req) {
    return null;
  },

  async storageReadRolePermissions(roleId) {
    return [];
  },

  async readComplexRolePermissions(roleId, permissionType) {
    return [];
  },

  async resolvePermissionConnectionIds(permissions) {
    return permissions ?? [];
  },

  async storageCheckMcpConnectionAccess(req, conid) {
    return false;
  },

  getMcpAuthProvider() {
    return null;
  },
};
