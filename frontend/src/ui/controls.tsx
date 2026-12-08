import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Tooltip } from './overlays';

// ============================================================================
// Button & IconButton
// ============================================================================

export interface ButtonProps {
  label?: string;
  children?: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
  isLoading?: boolean;
  isDisabled?: boolean;
  disabled?: boolean;
  tooltip?: string;
  href?: string;
  target?: string;
  rel?: string;
  onClick?: React.MouseEventHandler<HTMLElement>;
  type?: 'button' | 'submit' | 'reset';
  width?: number | string;
  className?: string;
  style?: React.CSSProperties;
}

export const Button: React.FC<ButtonProps> = ({
  label,
  children,
  variant = 'secondary',
  size = 'md',
  icon,
  isLoading = false,
  isDisabled = false,
  disabled = false,
  tooltip,
  href,
  target,
  rel,
  onClick,
  type = 'button',
  width,
  className = '',
  style,
}) => {
  const effectiveDisabled = isDisabled || disabled || isLoading;
  const resolvedVariant = variant === 'danger' ? 'destructive' : variant;
  const classes = `st-btn st-btn--${resolvedVariant} st-btn--${size} ${isLoading ? 'is-loading' : ''} ${className}`.trim();

  const content = (
    <>
      {isLoading ? (
        <Loader2 size={size === 'lg' ? 15 : 13} className="bys-spin" aria-hidden="true" />
      ) : icon ? (
        <span className="st-btn-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {children !== undefined ? children : label ? <span>{label}</span> : null}
    </>
  );

  const ariaLabel = children !== undefined && label ? label : undefined;

  const element =
    href && !effectiveDisabled ? (
      <a
        href={href}
        target={target}
        rel={rel}
        className={classes}
        style={{ width, ...style }}
        aria-label={ariaLabel}
        onClick={onClick}
      >
        {content}
      </a>
    ) : (
      <button
        type={type}
        className={classes}
        style={{ width, ...style }}
        disabled={effectiveDisabled}
        aria-label={ariaLabel}
        onClick={onClick}
      >
        {content}
      </button>
    );

  return tooltip ? <Tooltip content={tooltip}>{element}</Tooltip> : element;
};

export interface IconButtonProps {
  label: string;
  tooltip?: string;
  icon: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  isDisabled?: boolean;
  disabled?: boolean;
  href?: string;
  target?: string;
  rel?: string;
  onClick?: React.MouseEventHandler<HTMLElement>;
  className?: string;
  style?: React.CSSProperties;
}

export const IconButton: React.FC<IconButtonProps> = ({
  label,
  tooltip,
  icon,
  variant = 'ghost',
  size = 'md',
  isDisabled = false,
  disabled = false,
  href,
  target,
  rel,
  onClick,
  className = '',
  style,
}) => {
  const effectiveDisabled = isDisabled || disabled;
  const classes = `st-icon-btn st-icon-btn--${size} st-btn--${variant} ${className}`.trim();
  const btn =
    href && !effectiveDisabled ? (
      <a
        href={href}
        target={target}
        rel={rel}
        className={classes}
        aria-label={label}
        onClick={onClick}
        style={style}
      >
        {icon}
      </a>
    ) : (
      <button
        type="button"
        className={classes}
        aria-label={label}
        disabled={effectiveDisabled}
        onClick={onClick}
        style={style}
      >
        {icon}
      </button>
    );
  return tooltip ? <Tooltip content={tooltip}>{btn}</Tooltip> : btn;
};

// ============================================================================
// Switch
// ============================================================================

export interface SwitchProps {
  value: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  isLabelHidden?: boolean;
  labelPosition?: 'start' | 'end';
  labelSpacing?: 'tight' | 'spread';
  size?: 'sm' | 'md';
  width?: number | string;
  isDisabled?: boolean;
  disabled?: boolean;
  className?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  value,
  onChange,
  label,
  isLabelHidden = false,
  labelPosition = 'end',
  labelSpacing = 'tight',
  size = 'md',
  width,
  isDisabled = false,
  disabled = false,
  className = '',
}) => {
  const id = useId();
  const off = isDisabled || disabled;

  const track = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={isLabelHidden ? label : undefined}
      disabled={off}
      className={`st-switch st-switch--${size}`}
      data-checked={value ? 'checked' : undefined}
      onClick={() => {
        if (!off) onChange(!value);
      }}
    >
      <span
        className="st-switch-thumb"
        data-checked={value ? 'checked' : undefined}
      />
    </button>
  );

  if (isLabelHidden) {
    return <span className={`st-switch-wrap ${className}`.trim()} style={{ width }}>{track}</span>;
  }

  return (
    <div
      className={`st-switch-wrap st-switch-wrap--${labelSpacing} ${className}`.trim()}
      style={{ width }}
    >
      {labelPosition === 'start' && (
        <label htmlFor={id} className="st-switch-label">
          {label}
        </label>
      )}
      {track}
      {labelPosition === 'end' && (
        <label htmlFor={id} className="st-switch-label">
          {label}
        </label>
      )}
    </div>
  );
};

// ============================================================================
// SegmentedControl & SegmentedControlItem
// ============================================================================

interface SegmentedCtxValue {
  value: string;
  onChange: (val: string) => void;
  size: 'sm' | 'md';
  layout: 'hug' | 'fill';
  registerItem: (val: string, el: HTMLButtonElement | null) => void;
  onKeyNav: (currentVal: string, e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

const SegmentedCtx = createContext<SegmentedCtxValue | null>(null);

export interface SegmentedControlProps {
  value: string;
  onChange: (val: string) => void;
  label: string;
  size?: 'sm' | 'md';
  layout?: 'hug' | 'fill';
  children: React.ReactNode;
  className?: string;
}

export const SegmentedControl: React.FC<SegmentedControlProps> = ({
  value,
  onChange,
  label,
  size = 'md',
  layout = 'hug',
  children,
  className = '',
}) => {
  const itemsRef = useRef<Array<{ value: string; el: HTMLButtonElement }>>([]);

  const registerItem = useCallback((val: string, el: HTMLButtonElement | null) => {
    itemsRef.current = itemsRef.current.filter((entry) => entry.value !== val && entry.el.isConnected);
    if (el) {
      itemsRef.current.push({ value: val, el });
    }
  }, []);

  const onKeyNav = useCallback(
    (currentVal: string, e: React.KeyboardEvent<HTMLButtonElement>) => {
      const list = itemsRef.current;
      if (list.length === 0) return;
      const idx = list.findIndex((entry) => entry.value === currentVal);
      if (idx < 0) return;

      let nextIdx = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        nextIdx = (idx + 1) % list.length;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        nextIdx = (idx - 1 + list.length) % list.length;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = list.length - 1;
      }
      if (nextIdx >= 0) {
        e.preventDefault();
        const target = list[nextIdx];
        onChange(target.value);
        target.el.focus();
      }
    },
    [onChange],
  );

  return (
    <SegmentedCtx.Provider value={{ value, onChange, size, layout, registerItem, onKeyNav }}>
      <div
        role="radiogroup"
        aria-label={label}
        className={`st-seg st-seg--${size} st-seg--${layout} ${className}`.trim()}
      >
        {children}
      </div>
    </SegmentedCtx.Provider>
  );
};

export interface SegmentedControlItemProps {
  value: string;
  label: string;
  icon?: React.ReactNode;
  isLabelHidden?: boolean;
}

export const SegmentedControlItem: React.FC<SegmentedControlItemProps> = ({
  value,
  label,
  icon,
  isLabelHidden = false,
}) => {
  const ctx = useContext(SegmentedCtx);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const isSelected = ctx?.value === value;

  useEffect(() => {
    ctx?.registerItem(value, btnRef.current);
    return () => ctx?.registerItem(value, null);
  }, [ctx, value]);

  return (
    <button
      ref={btnRef}
      type="button"
      role="radio"
      aria-checked={isSelected}
      aria-label={isLabelHidden ? label : undefined}
      tabIndex={isSelected ? 0 : -1}
      className="st-seg-item"
      data-selected={isSelected ? 'selected' : undefined}
      onClick={() => ctx?.onChange(value)}
      onKeyDown={(e) => ctx?.onKeyNav(value, e)}
    >
      {icon && <span className="st-seg-icon" aria-hidden="true">{icon}</span>}
      {!isLabelHidden && <span>{label}</span>}
    </button>
  );
};

// ============================================================================
// Form Fields: TextInput, TextArea, NumberInput, Selector
// ============================================================================

export interface TextInputProps {
  label: string;
  isLabelHidden?: boolean;
  isOptional?: boolean;
  description?: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
  isDisabled?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  width?: number | string;
  className?: string;
}

export const TextInput: React.FC<TextInputProps> = ({
  label,
  isLabelHidden = false,
  isOptional = false,
  description,
  value,
  onChange,
  placeholder,
  type = 'text',
  autoComplete,
  isDisabled = false,
  disabled = false,
  size = 'md',
  width,
  className = '',
}) => {
  const id = useId();
  return (
    <div className={`st-field ${className}`.trim()} style={{ width }}>
      {!isLabelHidden && (
        <label htmlFor={id} className="st-field-label">
          <span>{label}</span>
          {isOptional && <span className="st-field-optional">(optional)</span>}
        </label>
      )}
      <input
        id={id}
        type={type}
        autoComplete={autoComplete}
        aria-label={isLabelHidden ? label : undefined}
        className={`st-input st-input--${size}`}
        value={value}
        placeholder={placeholder}
        disabled={isDisabled || disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {description && <div className="st-field-desc">{description}</div>}
    </div>
  );
};

export interface TextAreaProps {
  label: string;
  isLabelHidden?: boolean;
  isOptional?: boolean;
  description?: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  rows?: number;
  isDisabled?: boolean;
  disabled?: boolean;
  width?: number | string;
  className?: string;
}

export const TextArea: React.FC<TextAreaProps> = ({
  label,
  isLabelHidden = false,
  isOptional = false,
  description,
  value,
  onChange,
  placeholder,
  rows = 4,
  isDisabled = false,
  disabled = false,
  width,
  className = '',
}) => {
  const id = useId();
  return (
    <div className={`st-field ${className}`.trim()} style={{ width }}>
      {!isLabelHidden && (
        <label htmlFor={id} className="st-field-label">
          <span>{label}</span>
          {isOptional && <span className="st-field-optional">(optional)</span>}
        </label>
      )}
      <textarea
        id={id}
        rows={rows}
        aria-label={isLabelHidden ? label : undefined}
        className="st-textarea"
        value={value}
        placeholder={placeholder}
        disabled={isDisabled || disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {description && <div className="st-field-desc">{description}</div>}
    </div>
  );
};

export interface NumberInputProps {
  label: string;
  isLabelHidden?: boolean;
  description?: string;
  value: number;
  onChange: (val: number) => void;
  min?: number;
  max?: number;
  step?: number;
  size?: 'sm' | 'md';
  isIntegerOnly?: boolean;
  isDisabled?: boolean;
  disabled?: boolean;
  width?: number | string;
  className?: string;
}

export const NumberInput: React.FC<NumberInputProps> = ({
  label,
  isLabelHidden = false,
  description,
  value,
  onChange,
  min,
  max,
  step = 1,
  size = 'md',
  isIntegerOnly = false,
  isDisabled = false,
  disabled = false,
  width,
  className = '',
}) => {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);

  const clampVal = (num: number): number => {
    let out = isIntegerOnly ? Math.round(num) : num;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return out;
  };

  return (
    <div className={`st-field ${className}`.trim()} style={{ width }}>
      {!isLabelHidden && (
        <label htmlFor={id} className="st-field-label">
          <span>{label}</span>
        </label>
      )}
      <input
        id={id}
        type="number"
        inputMode={isIntegerOnly ? 'numeric' : 'decimal'}
        aria-label={isLabelHidden ? label : undefined}
        className={`st-input st-input--${size} tabular-nums`}
        value={draft !== null ? draft : Number.isFinite(value) ? String(value) : ''}
        min={min}
        max={max}
        step={step}
        disabled={isDisabled || disabled}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw.trim() === '') return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onChange(isIntegerOnly ? Math.round(parsed) : parsed);
          }
        }}
        onBlur={() => {
          if (draft !== null) {
            if (draft.trim() !== '') {
              const parsed = Number(draft);
              if (Number.isFinite(parsed)) {
                onChange(clampVal(parsed));
              }
            }
            setDraft(null);
          }
        }}
      />
      {description && <div className="st-field-desc">{description}</div>}
    </div>
  );
};

export interface SelectorOptionData {
  value: string;
  label: string;
  description?: string;
}

export interface SelectorProps {
  label: string;
  description?: string;
  options: SelectorOptionData[];
  value?: string;
  onChange: (val: string | undefined) => void;
  placeholder?: string;
  size?: 'sm' | 'md';
  isDisabled?: boolean;
  width?: number | string;
  className?: string;
}

export const Selector: React.FC<SelectorProps> = ({
  label,
  description,
  options,
  value,
  onChange,
  placeholder = 'Select…',
  size = 'md',
  isDisabled = false,
  width,
  className = '',
}) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; minWidth: number } | null>(null);

  const selected = options.find((o) => o.value === value);

  const updatePos = useCallback(() => {
    const trig = triggerRef.current;
    if (!trig || typeof window === 'undefined') return;
    const r = trig.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 6;
    const menuEl = menuRef.current;
    const measuredH = menuEl ? Math.min(menuEl.scrollHeight || menuEl.offsetHeight || 200, 260) : 200;
    const minWidth = Math.max(r.width, 180);
    const menuWidth = menuEl ? Math.max(minWidth, menuEl.offsetWidth || minWidth) : minWidth;
    const left = Math.max(margin, Math.min(r.left, vw - menuWidth - margin));
    const spaceBelow = vh - r.bottom - margin - gap;
    const spaceAbove = r.top - margin - gap;
    const openAbove = spaceBelow < measuredH && spaceAbove > spaceBelow;
    const top = openAbove
      ? Math.max(margin, r.top - Math.min(measuredH, spaceAbove) - gap)
      : Math.min(r.bottom + gap, vh - Math.min(measuredH, Math.max(spaceBelow, 120)) - margin);
    setPos({ left, top, minWidth });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePos();
    const raf = requestAnimationFrame(updatePos);
    return () => cancelAnimationFrame(raf);
  }, [open, updatePos, options.length]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const scrollStartY = window.scrollY;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length > 0) {
        e.preventDefault();
        const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
        if (!items || items.length === 0) return;
        const activeIdx = Array.from(items).findIndex((el) => el === document.activeElement);
        const selIdx = Math.max(
          0,
          options.findIndex((o) => o.value === value),
        );
        const base = activeIdx >= 0 ? activeIdx : selIdx;
        const nextIdx =
          e.key === 'ArrowDown'
            ? (base + 1) % items.length
            : (base - 1 + items.length) % items.length;
        items[nextIdx]?.focus();
      }
    };
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      if (target === document || target === document.documentElement || target === window) {
        if (Math.abs(window.scrollY - scrollStartY) < 12) return;
      }
      setOpen(false);
    };
    const onResize = () => updatePos();
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, options, value, updatePos]);

  return (
    <div className={`st-field ${className}`.trim()} style={{ width }}>
      <label htmlFor={id} className="st-field-label">
        <span>{label}</span>
      </label>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        disabled={isDisabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`st-select-trigger st-input st-input--${size}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`bys-truncate ${selected ? '' : 'bys-text-secondary'}`}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown size={14} className="st-select-chevron" aria-hidden="true" />
      </button>
      {description && <div className="st-field-desc">{description}</div>}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={label}
            className="st-select-menu"
            style={{
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              minWidth: pos?.minWidth,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className="st-select-item"
                  data-selected={isSelected ? 'selected' : undefined}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  <span className="st-select-item-text">
                    <span>{opt.label}</span>
                    {opt.description && (
                      <span className="st-select-item-desc">{opt.description}</span>
                    )}
                  </span>
                  {isSelected && <Check size={13} aria-hidden="true" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
};

// ============================================================================
// Pagination
// ============================================================================

export interface PaginationProps {
  page: number;
  onChange: (nextPage: number) => void;
  totalItems: number;
  pageSize: number;
  variant?: 'count' | 'default';
  size?: 'sm' | 'md';
  label?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  onChange,
  totalItems,
  pageSize,
  size = 'md',
  label = 'Pagination',
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const safePage = Math.min(Math.max(1, page), totalPages);

  return (
    <nav className={`st-pagination st-pagination--${size}`} aria-label={label}>
      <button
        type="button"
        className="st-icon-btn st-icon-btn--sm st-btn--secondary"
        disabled={safePage <= 1}
        aria-label="Previous page"
        onClick={() => onChange(Math.max(1, safePage - 1))}
      >
        <ChevronLeft size={14} />
      </button>
      <span className="st-pagination-count tabular-nums">
        {safePage} / {totalPages}
      </span>
      <button
        type="button"
        className="st-icon-btn st-icon-btn--sm st-btn--secondary"
        disabled={safePage >= totalPages}
        aria-label="Next page"
        onClick={() => onChange(Math.min(totalPages, safePage + 1))}
      >
        <ChevronRight size={14} />
      </button>
    </nav>
  );
};
