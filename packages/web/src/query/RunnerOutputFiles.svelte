<script>
  import { onDestroy } from 'svelte';
  import { confirmDeleteExport, deletedExport, downloadExport } from '../utility/exportHistory';
  import ErrorInfo from '../elements/ErrorInfo.svelte';
  import TableControl from '../elements/TableControl.svelte';
  import { apiOff, apiOn, apiCall } from '../utility/api';

  import formatFileSize from '../utility/formatFileSize';
  import getElectron from '../utility/getElectron';
  import { downloadFromApi } from '../utility/exportFileTools';
  import useEffect from '../utility/useEffect';
  import Link from '../elements/Link.svelte';
  import { _t } from '../translations';

  export let runnerId;
  export let executeNumber;
  export let compact = false;

  const electron = getElectron();

  let files = [];
  onDestroy(deletedExport.subscribe(item => {
    if (item && item.runid === runnerId) files = files.filter(row => row.name !== item.name);
  }));

  $: if (executeNumber >= 0) files = [];

  $: effect = useEffect(() => registerRunnerDone(runnerId));

  function registerRunnerDone(rid) {
    if (rid) {
      apiOn(`runner-done-${rid}`, handleRunnerDone);
      return () => {
        apiOff(`runner-done-${rid}`, handleRunnerDone);
      };
    } else {
      return () => {};
    }
  }

  $: $effect;

  let refreshPending = false;
  let refreshRequested = false;
  const refreshFiles = async () => {
    if (refreshPending) {
      refreshRequested = true;
      return;
    }
    refreshPending = true;
    try {
      const resp = await apiCall('runners/files', { runid: runnerId });
      if (Array.isArray(resp)) files = resp;
    } finally {
      refreshPending = false;
      if (refreshRequested) {
        refreshRequested = false;
        refreshFiles();
      }
    }
  };

  const handleRunnerDone = () => refreshFiles();

  async function downloadFile(row) {
    if (row.managed) return downloadExport(row);
    if (!electron) {
      await downloadFromApi(`runners/data/${runnerId}/${row.name}`, row.name);
      return;
    }
    const file = await electron.showSaveDialog({ defaultPath: row.name });
    if (file) {
      const fs = window.require('fs');
      fs.copyFile(row.path, file, () => {});
    }
  }
</script>

{#if compact}
  {#if files?.length > 0}
    <div class="compact-output-files">
      {#each files as row (row.name)}
        <Link onClick={() => downloadFile(row)} title={row.name}>
          {_t('query.downloadPerformanceReport', { defaultMessage: 'Download performance report' })}
        </Link>
      {/each}
    </div>
  {/if}
{:else if !files || files.length == 0}
  <ErrorInfo message={_t('query.NoOutputFiles', { defaultMessage: 'No output files' })} icon="img alert" />
{:else}
  <div class="flex1 scroll">
    <TableControl
      rows={files}
      stickyHeader
      columns={[
        { fieldName: 'name', header: _t('query.Name', { defaultMessage: 'Name' }) },
        { fieldName: 'size', header: _t('query.Size', { defaultMessage: 'Size' }), formatter: row => formatFileSize(row.size) },
        !electron && {
          fieldName: 'download',
          header: _t('query.Download', { defaultMessage: 'Download' }),
          slot: 0,
          slotKey: 'name',
        },
        electron && {
          fieldName: 'copy',
          header: _t('query.Copy', { defaultMessage: 'Copy' }),
          slot: 1,
          slotKey: 'name',
        },
        files.some(row => row.managed) && {
          fieldName: 'delete',
          header: '',
          slot: 3,
          slotKey: 'name',
        },
        electron && {
          fieldName: 'show',
          header: _t('query.Show', { defaultMessage: 'Show' }),
          slot: 2,
          slotKey: 'name',
        },
      ]}
    >
      <svelte:fragment slot="0" let:row>
        <Link
          onClick={() => downloadFile(row)}
        >
          {_t('query.download', { defaultMessage: 'download' })}
        </Link>
      </svelte:fragment>

      <svelte:fragment slot="1" let:row>
        <Link
          onClick={() => downloadFile(row)}
        >
          {_t('query.save', { defaultMessage: 'save' })}
        </Link>
      </svelte:fragment>

      <svelte:fragment slot="3" let:row>
        {#if row.managed}
          <Link onClick={() => confirmDeleteExport(row)} data-testid="RunnerOutputFiles_delete">
            {_t('common.delete', { defaultMessage: 'Delete' })}
          </Link>
        {/if}
      </svelte:fragment>
      <svelte:fragment slot="2" let:row>
        <Link
          onClick={() => {
            electron.showItemInFolder(row.path);
          }}
        >
          {_t('query.show', { defaultMessage: 'show' })}
        </Link>
      </svelte:fragment>
    </TableControl>
  </div>
{/if}

<style>
  .compact-output-files {
    display: flex;
    gap: 10px;
  }
</style>
