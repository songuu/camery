export interface PendingRecoveryBannerProps {
  readonly variant: 'inline' | 'shell';
  readonly title: string;
  readonly summary: string;
  readonly detail: string;
  readonly error?: string | undefined;
  readonly payload?: { readonly label: string; readonly value: unknown } | undefined;
  readonly exportLabel: string;
  readonly onExport: () => void;
  readonly restore?: { readonly label: string; readonly disabled: boolean; readonly onRestore: () => void } | undefined;
  readonly dismissLabel: string;
  readonly onDismiss: () => void;
}

const INLINE_STYLE = { margin: '12px 24px', padding: 18, border: '1px solid #c8af87', background: '#f3ead9' } as const;

export function PendingRecoveryBanner(props: PendingRecoveryBannerProps) {
  return (
    <section
      role="status"
      className={props.variant === 'shell' ? 'crew-answer-recovery crew-answer-shell' : undefined}
      style={props.variant === 'inline' ? INLINE_STYLE : undefined}
    >
      <h2>{props.title}</h2>
      <p>{props.summary}</p>
      <p>{props.detail}</p>
      {props.error && <p role="alert">{props.error}</p>}
      {props.payload && (
        <details>
          <summary>{props.payload.label}</summary>
          <pre>{JSON.stringify(props.payload.value, null, 2)}</pre>
        </details>
      )}
      <button type="button" onClick={props.onExport}>{props.exportLabel}</button>
      {props.variant === 'inline' && ' '}
      {props.restore && (
        <button type="button" disabled={props.restore.disabled} onClick={props.restore.onRestore}>
          {props.restore.label}
        </button>
      )}
      <button type="button" onClick={props.onDismiss}>{props.dismissLabel}</button>
    </section>
  );
}
