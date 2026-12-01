import './SegmentedControl.css';

type Props<T extends string> = {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  size?: 'toolbar' | 'default' | 'compact';
  disabled?: boolean;
  className?: string;
};

export function SegmentedControl<T extends string>({ label, options, value, onChange, size = 'default', disabled = false, className }: Props<T>) {
  return (
    <div role="group" aria-label={label} className={`seg seg--${size}${className ? ` ${className}` : ''}`}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          disabled={disabled}
          onClick={() => onChange(option.id)}
          className="seg__item"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
