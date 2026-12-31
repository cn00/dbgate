<script lang="ts">
  import { onMount } from 'svelte';
  import { apiCall } from '../utility/api';
  import { confirmDeleteExport, deletedExport, downloadExport } from '../utility/exportHistory';
  import formatFileSize from '../utility/formatFileSize';
  import { _t } from '../translations';
  import ModalBase from './ModalBase.svelte';
  import FormStyledButton from '../buttons/FormStyledButton.svelte';
  import Link from '../elements/Link.svelte';

  let files = [];
  let loading = true;
  let error = '';
  let search = '';
  let retention;
  let limit;

  async function refresh() {
    loading = true;
    error = '';
    try {
      const result = await apiCall('runners/export-history', {});
      if (!result?.files) throw new Error(result?.errorMessage || _t('exportHistory.failed', { defaultMessage: 'Could not load exports' }));
      files = result.files;
      retention = result.retention;
      limit = result.limit;
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    refresh();
    return deletedExport.subscribe(item => {
      if (item) files = files.filter(row => row.runid !== item.runid || row.name !== item.name);
    });
  });
  $: displayed = files.filter(row => row.name.toLowerCase().includes(search.trim().toLowerCase()));
</script>

<ModalBase {...$$restProps}>
  <div slot="header">{_t('exportHistory.title', { defaultMessage: 'Export history' })}</div>
  <div class="history" data-testid="ExportHistoryModal_content">
    <div class="tools">
      <input type="search" bind:value={search} data-testid="ExportHistoryModal_search"
        placeholder={_t('exportHistory.search', { defaultMessage: 'Search files' })} />
      <FormStyledButton type="button" disabled={loading} on:click={refresh}
        data-testid="ExportHistoryModal_refresh" value={_t('common.refresh', { defaultMessage: 'Refresh' })} />
    </div>
    {#if loading}
      <p>{_t('common.loading', { defaultMessage: 'Loading...' })}</p>
    {:else if error}
      <p>{error}</p>
    {:else if !displayed.length}
      <p>{search ? _t('exportHistory.noMatch', { defaultMessage: 'No matching files' })
        : _t('exportHistory.empty', { defaultMessage: 'No completed exports available' })}</p>
    {:else}
      <table>
        <thead><tr>
          <th>{_t('query.Name', { defaultMessage: 'Name' })}</th>
          <th>{_t('query.Size', { defaultMessage: 'Size' })}</th>
          <th>{_t('exportHistory.completed', { defaultMessage: 'Completed' })}</th>
          <th>{_t('exportHistory.expires', { defaultMessage: 'Expires' })}</th>
          <th></th>
        </tr></thead>
        <tbody>
          {#each displayed as row (row.runid + row.name)}
            <tr data-testid="ExportHistoryModal_row">
              <td class="name">{row.name}</td>
              <td>{formatFileSize(row.size)}</td>
              <td>{new Date(row.completedAt).toLocaleString()}</td>
              <td>{new Date(row.expiresAt).toLocaleString()}</td>
              <td>
                <Link onClick={() => downloadExport(row)} data-testid="ExportHistoryModal_download">
                  {_t('query.Download', { defaultMessage: 'Download' })}
                </Link>
                <Link onClick={() => confirmDeleteExport(row)} data-testid="ExportHistoryModal_delete">
                  {_t('common.delete', { defaultMessage: 'Delete' })}
                </Link>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
  <div slot="footer">
    {#if retention}
      {_t('exportHistory.policy', {
        defaultMessage: 'Kept for up to {hours} hours. Oldest exports are removed first when server storage exceeds {size} GiB.',
        values: { hours: retention / 3600000, size: limit / 1024 ** 3 },
      })}
    {/if}
  </div>
</ModalBase>

<style>
  .history { padding: 14px; }
  .tools { display: flex; gap: 8px; margin-bottom: 12px; }
  input {
    flex: 1;
    min-width: 0;
    color: var(--theme-input-foreground);
    background: var(--theme-input-background);
    border: var(--theme-input-border);
    border-radius: var(--dim-radius-md);
    padding: 6px 10px;
  }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px; border-bottom: var(--theme-table-border); }
  th { position: sticky; top: 0; background: var(--theme-table-header-background); }
  .name { overflow-wrap: anywhere; min-width: 100px; }
  td :global(a) { display: inline-block; margin: 3px 6px 3px 0; }
</style>
