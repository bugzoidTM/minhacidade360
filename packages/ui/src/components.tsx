/**
 * Componentes do design system. Todos são compatíveis com Server Components (nenhum cria
 * manipulador de evento próprio): a interatividade vem do componente cliente que os usa.
 */
import {
  useId,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

export function SkipLink({ href = '#conteudo' }: { href?: string }) {
  return (
    <a className="mc-skip" href={href}>
      Pular para o conteúdo
    </a>
  );
}

export function PrototypeBanner({ children }: { children: ReactNode }) {
  return (
    <aside className="mc-proto-banner" role="note" aria-label="Aviso de protótipo">
      {children}
    </aside>
  );
}

export function Logo({ href }: { href?: string }) {
  const mark = (
    <>
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="3" />
        <path
          d="M16 6.5a5.5 5.5 0 0 1 5.5 5.5c0 4.2-5.5 9.5-5.5 9.5S10.5 16.2 10.5 12A5.5 5.5 0 0 1 16 6.5z"
          fill="#f2b705"
          stroke="#14202b"
          strokeWidth="1.2"
        />
        <circle cx="16" cy="12" r="2" fill="#14202b" />
      </svg>
      <span>
        MinhaCidade<span className="mc-logo__360">360</span>
      </span>
    </>
  );
  return href ? (
    <a className="mc-logo" href={href} aria-label="MinhaCidade360, página inicial">
      {mark}
    </a>
  ) : (
    <span className="mc-logo">{mark}</span>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /**
   * Recurso que ainda não funciona. O botão continua focável, fica visivelmente indisponível e
   * explica o motivo em texto (nunca um botão "morto" sem explicação).
   */
  unavailableReason?: string;
}

export function Button({
  variant = 'primary',
  unavailableReason,
  className,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const reasonId = useId();
  const unavailable = Boolean(unavailableReason);
  return (
    <span>
      <button
        type="button"
        {...rest}
        className={cx('mc-btn', `mc-btn--${variant}`, className)}
        aria-disabled={unavailable || undefined}
        aria-describedby={unavailable ? reasonId : rest['aria-describedby']}
        onClick={unavailable ? undefined : onClick}
      >
        {children}
      </button>
      {unavailable && (
        <span id={reasonId} className="mc-hint">
          {unavailableReason}
        </span>
      )}
    </span>
  );
}

export function LinkButton({
  variant = 'secondary',
  className,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant }) {
  return (
    <a {...rest} className={cx('mc-btn', `mc-btn--${variant}`, className)}>
      {children}
    </a>
  );
}

export function Chip({
  pressed,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { pressed: boolean }) {
  return (
    <button type="button" {...rest} className="mc-chip" aria-pressed={pressed}>
      {children}
    </button>
  );
}

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  hint?: string;
  error?: string;
}

export function Field({ label, hint, error, ...input }: FieldProps) {
  const id = useId();
  const describedBy =
    [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') ||
    undefined;
  return (
    <div className="mc-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="mc-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...input}
      />
      {hint && (
        <span id={`${id}-hint`} className="mc-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="mc-error-text">
          {error}
        </span>
      )}
    </div>
  );
}

function describedBy(id: string, hint?: string, error?: string, extra?: string) {
  return (
    [extra, hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') ||
    undefined
  );
}

export interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  options: { value: string; label: string }[];
  hint?: string;
  error?: string;
}

export function SelectField({ label, options, hint, error, ...select }: SelectFieldProps) {
  const id = useId();
  return (
    <div className="mc-field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="mc-input mc-select"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        {...select}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <span id={`${id}-hint`} className="mc-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="mc-error-text">
          {error}
        </span>
      )}
    </div>
  );
}

export interface TextAreaFieldProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'id'
> {
  label: string;
  hint?: string;
  error?: string;
}

export function TextAreaField({ label, hint, error, ...area }: TextAreaFieldProps) {
  const id = useId();
  return (
    <div className="mc-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        className="mc-input mc-textarea"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        {...area}
      />
      {hint && (
        <span id={`${id}-hint`} className="mc-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="mc-error-text">
          {error}
        </span>
      )}
    </div>
  );
}

/** Aviso na página. Erro é anunciado na hora (role=alert); os demais, educadamente (role=status). */
export function Alert({
  kind = 'info',
  title,
  children,
}: {
  kind?: 'info' | 'sucesso' | 'aviso' | 'erro';
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cx('mc-alert', `mc-alert--${kind}`)}
      role={kind === 'erro' ? 'alert' : 'status'}
    >
      {title && <strong className="mc-alert__title">{title}</strong>}
      {children && <div>{children}</div>}
    </div>
  );
}

export function Badge({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'success' | 'warning' | 'neutral';
  children: ReactNode;
}) {
  return <span className={cx('mc-badge', tone !== 'info' && `mc-badge--${tone}`)}>{children}</span>;
}

export interface PlateAddress {
  street: string;
  number?: string | null;
  neighborhood?: string | null;
  postalCode?: string | null;
}

/** ASSINATURA VISUAL: o endereço como placa de esmalte. Sem endereço publicável, diz isso. */
export function AddressPlate({ address }: { address: PlateAddress | null }) {
  if (!address) {
    return <address className="mc-plate mc-plate--empty">Endereço não publicado</address>;
  }
  const line = [address.street, address.number].filter(Boolean).join(', ');
  const meta = [
    address.neighborhood,
    address.postalCode ? `CEP ${formatCep(address.postalCode)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <address className="mc-plate">
      <span className="mc-plate__inner">
        <span className="mc-plate__street">{line}</span>
        {meta && <span className="mc-plate__meta">{meta}</span>}
      </span>
    </address>
  );
}

export function formatCep(cep: string): string {
  const d = cep.replace(/\D/g, '');
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : cep;
}

export interface StateBlockProps {
  kind: 'empty' | 'error';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

/** Vazio e erro explicam o que houve e o que fazer. Erro é anunciado (role=alert). */
export function StateBlock({ kind, title, children, action }: StateBlockProps) {
  return (
    <div
      className={cx('mc-state', kind === 'error' && 'mc-state--error')}
      role={kind === 'error' ? 'alert' : undefined}
    >
      <h3>{title}</h3>
      {children && <p className="mc-muted">{children}</p>}
      {action}
    </div>
  );
}

export function LoadingList({
  count = 3,
  label = 'Carregando resultados',
}: {
  count?: number;
  label?: string;
}) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="mc-sr-only">{label}…</span>
      <div className="mc-list" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="mc-skeleton" />
        ))}
      </div>
    </div>
  );
}

export function ChecklistItem({
  done,
  label,
  hint,
}: {
  done: boolean;
  label: string;
  hint?: string;
}) {
  return (
    <li className="mc-check" data-done={done}>
      <span className="mc-check__mark" aria-hidden="true">
        {done ? '✓' : ''}
      </span>
      <span>
        <strong>{label}</strong>{' '}
        <span className="mc-sr-only">{done ? '(concluído)' : '(pendente)'}</span>
        {hint && <span className="mc-hint">{hint}</span>}
      </span>
    </li>
  );
}

export interface BusinessCardProps {
  name: string;
  href: string;
  categoryName: string;
  address: PlateAddress | null;
  badges?: ReactNode;
  freshness: string;
  selected?: boolean;
  /** Controle de "ver no mapa" fornecido pelo cliente (ou aviso de que não há pin). */
  mapAction?: ReactNode;
}

export function BusinessCard({
  name,
  href,
  categoryName,
  address,
  badges,
  freshness,
  selected,
  mapAction,
}: BusinessCardProps) {
  return (
    <article className="mc-card" aria-current={selected ? 'true' : undefined}>
      <div className="mc-cluster">
        <Badge tone="neutral">{categoryName}</Badge>
        {badges}
      </div>
      <h3 className="mc-card__title">
        <a href={href}>{name}</a>
      </h3>
      <AddressPlate address={address} />
      <p className="mc-small mc-muted">{freshness}</p>
      {mapAction}
    </article>
  );
}
