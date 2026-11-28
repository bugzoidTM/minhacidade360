'use client';

import { Button, Field } from '@mc360/ui';
import { useId, useState, type FormEvent } from 'react';
import { validatePanel, type PanelErrors, type PanelValues } from '../../../prototype/panel';

export function PanelForm({ initial }: { initial: PanelValues }) {
  const [values, setValues] = useState<PanelValues>(initial);
  const [errors, setErrors] = useState<PanelErrors>({});
  const [checked, setChecked] = useState<'nao' | 'ok' | 'erro'>('nao');
  const descId = useId();

  function onCheck(event: FormEvent) {
    event.preventDefault();
    const found = validatePanel(values);
    setErrors(found);
    setChecked(Object.keys(found).length === 0 ? 'ok' : 'erro');
  }
  const set = (key: keyof PanelValues) => (value: string) =>
    setValues((v) => ({ ...v, [key]: value }));

  return (
    <form className="panel" onSubmit={onCheck} noValidate aria-labelledby="dados-titulo">
      <h2 id="dados-titulo">Dados do perfil</h2>
      <Field
        label="Nome da empresa"
        value={values.name}
        onChange={(e) => set('name')(e.target.value)}
        error={errors.name}
        autoComplete="organization"
      />
      <Field
        label="Telefone com DDD"
        value={values.phone}
        onChange={(e) => set('phone')(e.target.value)}
        error={errors.phone}
        inputMode="tel"
        autoComplete="tel"
        hint="Opcional. Só aparece no perfil se você autorizar."
      />
      <div className="mc-field">
        <label htmlFor={descId}>Descrição</label>
        <textarea
          id={descId}
          className="mc-input"
          rows={4}
          value={values.description}
          onChange={(e) => set('description')(e.target.value)}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={errors.description ? `${descId}-erro` : undefined}
        />
        {errors.description && (
          <span id={`${descId}-erro`} className="mc-error-text">
            {errors.description}
          </span>
        )}
      </div>
      <div role="status" aria-live="polite">
        {checked === 'ok' && (
          <p className="mc-badge mc-badge--success">Os campos estão corretos.</p>
        )}
        {checked === 'erro' && <p className="mc-error-text">Corrija os campos destacados.</p>}
      </div>
      <div className="actions">
        <button type="submit" className="mc-btn mc-btn--primary">
          Conferir campos
        </button>
        <Button
          variant="secondary"
          unavailableReason="Salvar alterações abre na Fase 1. Hoje o painel só confere os campos."
        >
          Salvar alterações
        </Button>
      </div>
    </form>
  );
}
