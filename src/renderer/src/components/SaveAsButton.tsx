/**
 * "Save as…" button that asks for a name inline (Electron has no window.prompt).
 * Click → small text field + OK; Enter saves, Escape cancels.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function SaveAsButton({ label, onSave }: { label: string; onSave: (name: string) => Promise<void> | void }) {
  const { t } = useTranslation();
  const [name, setName] = useState<string | null>(null);
  if (name === null) return <button type="button" className="btn" onClick={() => setName('')}>{label}</button>;
  const done = async () => {
    const n = name.trim();
    if (n) await onSave(n);
    setName(null);
  };
  return (
    <span className="save-as">
      <input className="input" autoFocus dir="auto" value={name} placeholder={t('templates.namePrompt')} aria-label={t('templates.namePrompt')}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); void done(); }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setName(null); }
        }} />
      <button type="button" className="btn primary small" disabled={!name.trim()} onClick={() => void done()}>{t('common.ok')}</button>
    </span>
  );
}
