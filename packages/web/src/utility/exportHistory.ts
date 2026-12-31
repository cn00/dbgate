import { writable } from 'svelte/store';
import { apiCall } from './api';
import { downloadFromApi } from './exportFileTools';
import getElectron from './getElectron';
import { showModal } from '../modals/modalTools';
import ConfirmModal from '../modals/ConfirmModal.svelte';
import { showSnackbarError } from './snackbar';
import { _t } from '../translations';

export const deletedExport = writable(null);

export async function downloadExport(row) {
  const { runid, name } = row;
  const electron = getElectron();
  if (!electron) {
    await downloadFromApi(`runners/export-data/${runid}/${encodeURIComponent(name)}`, name);
    return;
  }
  const destination = await electron.showSaveDialog({ defaultPath: name });
  if (!destination) return;
  const result = await apiCall('runners/save-export', { runid, name, destination });
  if (result?.errorMessage) showSnackbarError(result.errorMessage);
}

export function confirmDeleteExport({ runid, name }) {
  showModal(ConfirmModal, {
    header: _t('exportHistory.delete', { defaultMessage: 'Delete export' }),
    message: _t('exportHistory.confirm', {
      defaultMessage: 'Delete “{name}” from the server? Downloaded copies will be kept.',
      values: { name },
    }),
    confirmLabel: _t('common.delete', { defaultMessage: 'Delete' }),
    onConfirm: async () => {
      try {
        const result = await apiCall('runners/delete-export', { runid, name });
        if (result?.state === 'ok') deletedExport.set({ runid, name });
        else if (result?.errorMessage) showSnackbarError(result.errorMessage);
      } catch (error) {
        showSnackbarError(error.message);
      }
    },
  });
}
