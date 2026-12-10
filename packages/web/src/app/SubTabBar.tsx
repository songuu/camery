import type { SubTabOption } from './navigation.js';

interface Props<T extends string> {
  readonly label: string;
  readonly kicker: string;
  readonly title: string;
  readonly options: readonly SubTabOption<T>[];
  readonly value: T;
  readonly connected: boolean;
  readonly onChange: (next: T) => void;
}

export function SubTabBar<T extends string>({
  label,
  kicker,
  title,
  options,
  value,
  connected,
  onChange,
}: Props<T>) {
  const activeOption = options.find((item) => item.id === value) ?? options[0];

  return (
    <div className="studio-subnav-shell">
      <div className="studio-subnav-header">
        <div>
          <p className="studio-subnav-kicker">{kicker}</p>
          <h2 className="studio-subnav-title">{title}</h2>
        </div>
        {activeOption && <p className="studio-subnav-desc">{activeOption.description}</p>}
      </div>
      <nav className="studio-subnav-tabs" aria-label={label}>
        {options.map((option, index) => {
          const disabled = Boolean(option.requiresConnection && !connected);
          const selected = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              className={`studio-subnav-tab${selected ? ' is-active' : ''}`}
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onChange(option.id)}
            >
              <span className="studio-subnav-index" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span>{option.label}</span>
              {disabled && (
                <span className="studio-subnav-lock" aria-hidden="true">
                  需连接
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
