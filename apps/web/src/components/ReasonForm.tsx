'use client';

import { Button, TextAreaField } from '@mc360/ui';
import { useState, type FormEvent } from 'react';

export const MIN_REASON = 10;

/** Motivo obrigatório (≥ 10) antes de confirmar uma ação da moderação. */
export function ReasonForm({
  label,
  hint,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
  optional = false,
}: {
  label: string;
  hint: string;
  submitLabel: string;
  busy: boolean;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
  /** Motivo pode ficar em branco (ex.: "são empresas diferentes"). */
  optional?: boolean;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  function go(e: FormEvent) {
    e.preventDefault();
    if (!(optional && reason.trim() === '') && reason.trim().length < MIN_REASON)
      return setError(`Explique o motivo em pelo menos ${MIN_REASON} caracteres.`);
    setError(undefined);
    onSubmit(reason.trim());
  }
  return (
    <form onSubmit={go} className="mc-stack" aria-busy={busy}>
      <TextAreaField
        label={label}
        hint={hint}
        maxLength={500}
        required={!optional}
        error={error}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? 'Salvando…' : submitLabel}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Voltar
        </Button>
      </div>
    </form>
  );
}
