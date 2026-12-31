import { v4 as uuid } from 'uuid';
import { appLocalStorage } from './appStorage';
import getElectron from './getElectron';
import { isAdminPage, isOneOfPage } from './pageDefs';

let apiUrl = null;
try {
  apiUrl = process.env.API_URL;
} catch {}

export default function resolveApi() {
  if (apiUrl) {
    return apiUrl;
  }
  return (window.location.origin + window.location.pathname).replace(/\/[a-zA-Z-]+\.html$/, '').replace(/\/*$/, '');
}

export function exportHeaders() {
  let id = appLocalStorage.getItem('exportBrowserId');
  if (!id) {
    id = uuid();
    appLocalStorage.setItem('exportBrowserId', id);
  }
  return { 'x-dbgate-export-id': id };
}

export function resolveApiHeaders() {
  const electron = getElectron();

  const res = {};
  const accessToken = appLocalStorage.getItem(
    isOneOfPage('admin', 'admin-license') ? 'adminAccessToken' : 'accessToken'
  );
  if (accessToken) {
    res['Authorization'] = `Bearer ${accessToken}`;
  }
  // if (isAdminPage()) {
  //   res['x-is-admin-page'] = 'true';
  // }
  return res;
}
