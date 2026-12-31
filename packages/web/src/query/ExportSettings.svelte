<script lang="ts">
  import { onMount } from 'svelte';
  import { apiCall } from '../utility/api';
  import { _t } from '../translations';
  import { showModal } from '../modals/modalTools';
  import ConfirmModal from '../modals/ConfirmModal.svelte';
  import FormStyledButton from '../buttons/FormStyledButton.svelte';

  let settings;
  let saved;
  let busy = false;
  let error = '';

  onMount(() => {
    apiCall('runners/export-settings', {}).then(result => {
      if (result?.hours) {
        saved = result;
        settings = { ...result };
      } else error = result?.errorMessage;
    }).catch(err => error = err.message);
  });

  const fields = [
    { key: 'hours', label: _t('exportSettings.hours', { defaultMessage: 'Retention (hours)' }) },
    { key: 'minutes', label: _t('exportSettings.minutes', { defaultMessage: 'Cleanup interval (minutes)' }) },
    { key: 'gib', label: _t('exportSettings.gib', { defaultMessage: 'Storage limit (GiB)' }) },
  ];

  $: valid = settings && fields.every(({ key }) => settings[key] > 0);
  $: changed = settings && fields.some(({ key }) => settings[key] !== saved[key]);

  function confirmSave() {
    const { hours, minutes, gib } = settings;
    showModal(ConfirmModal, {
      header: _t('exportSettings.confirm', { defaultMessage: 'Apply export settings to all users?' }),
      message: _t('exportSettings.warning', {
        defaultMessage: 'This affects existing files. Shorter retention or a lower limit may permanently delete exports immediately.',
      }),
      confirmLabel: _t('common.apply', { defaultMessage: 'Apply' }),
      onConfirm: async () => {
        busy = true;
        error = '';
        try {
          const result = await apiCall('runners/configure-exports', { hours, minutes, gib });
          if (result?.hours) saved = result;
          else error = result?.errorMessage;
        } catch (err) {
          error = err.message;
        } finally {
          busy = false;
        }
      },
    });
  }
</script>

<section>
  <strong>{_t('exportSettings.title', { defaultMessage: 'Export files (all users)' })}</strong>
  {#if settings}
    {#each fields as field}
      <label>
        {field.label}
        <input type="number" step="any" min="0" disabled={busy || !settings.editable}
          data-testid={'ExportSettings_' + field.key} bind:value={settings[field.key]} />
      </label>
    {/each}
    {#if settings.editable}
      <FormStyledButton data-testid="ExportSettings_apply" disabled={!valid || !changed || busy}
        on:click={confirmSave} value={_t('common.apply', { defaultMessage: 'Apply' })} />
    {/if}
  {/if}
  {#if error}<div role="alert">{error}</div>{/if}
</section>

<style>
  section { margin: 12px 16px 18px; }
  label { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 8px 0; }
  input { width: 90px; min-width: 0; padding: 6px; }
</style>
