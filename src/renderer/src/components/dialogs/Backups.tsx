/**
 * Backups of the project (automatic every ten minutes when something changed,
 * or named by the user) with restore. Restoring first backs up the current state.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BackupInfo } from '@shared/api';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export function BackupsDialog() {
  const { t, i18n } = useTranslation();
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [label, setLabel] = useState('');
  const [confirm, setConfirm] = useState<BackupInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { if (!busy) useApp.getState().setDialog(null); };
  const fmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'medium' });
  const size = (n: number) => `${(n / 1024 / 1024).toFixed(n > 10 * 1024 * 1024 ? 0 : 1)} MB`;
  const reload = async () => setList(await api('backup:list'));

  useEffect(() => { void reload(); }, []);

  const now = async () => {
    setBusy(true);
    await useApp.getState().flush();
    await api('backup:now', label.trim());
    setLabel('');
    await reload();
    setBusy(false);
  };

  const restore = async (b: BackupInfo) => {
    setBusy(true);
    await useApp.getState().flush();
    const info = await api('backup:restore', b.file);
    await useApp.getState().setProject(info);
    setBusy(false);
    useApp.getState().setDialog(null);
  };

  return (
    <Modal wide title={t('backups.title')} onClose={close}
      footer={<>
        <button type="button" className="btn" onClick={() => void api('backup:reveal')}>{t('backups.reveal')}</button>
        <span className="spacer" />
        <button type="button" className="btn" disabled={busy} onClick={close}>{t('common.close')}</button>
      </>}>
      <p className="hint">{t('backups.hint')}</p>
      <div className="row">
        <input className="input" value={label} placeholder={t('backups.labelPlaceholder')} onChange={(e) => setLabel(e.target.value)} aria-label={t('backups.label')}
          onKeyDown={(e) => { if (e.key === 'Enter') void now(); }} />
        <button type="button" className="btn primary" disabled={busy} onClick={() => void now()}>{t('backups.now')}</button>
      </div>
      <table className="backups">
        <thead><tr><th>{t('backups.when')}</th><th>{t('backups.label')}</th><th>{t('backups.size')}</th><th /></tr></thead>
        <tbody>
          {list?.map((b) => (
            <tr key={b.file}>
              <td>{fmt.format(new Date(b.ts))}</td>
              <td>{b.label ? <strong dir="auto">{b.label}</strong> : <span className="muted">{t('backups.auto')}</span>}</td>
              <td className="muted">{size(b.size)}</td>
              <td>
                {confirm?.file === b.file
                  ? <span className="row"><span className="warn small">{t('backups.confirm')}</span>
                      <button type="button" className="btn small primary" disabled={busy} onClick={() => void restore(b)}>{t('backups.restore')}</button>
                      <button type="button" className="btn small" onClick={() => setConfirm(null)}>{t('common.cancel')}</button></span>
                  : <button type="button" className="btn small" onClick={() => setConfirm(b)}>{t('backups.restore')}</button>}
              </td>
            </tr>
          ))}
          {list && !list.length && <tr><td colSpan={4} className="muted">{t('backups.none')}</td></tr>}
        </tbody>
      </table>
    </Modal>
  );
}
