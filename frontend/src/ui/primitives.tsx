import React from 'react';

type StackHAlign = 'start' | 'center' | 'end' | 'between' | 'stretch';
type StackVAlign = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
type JustifyValue = 'start' | 'center' | 'end' | 'between' | 'space-between';
type AlignValue = 'start' | 'center' | 'end' | 'stretch' | 'baseline';

export interface StackProps extends React.HTMLAttributes<HTMLDivElement> {
  gap?: number;
  hAlign?: StackHAlign;
  vAlign?: StackVAlign;
  justify?: JustifyValue;
  align?: AlignValue;
  wrap?: boolean | 'wrap' | 'nowrap';
  width?: number | string;
  height?: number | string;
  maxWidth?: number | string;
  paddingBlockStart?: number | string;
  children?: React.ReactNode;
}

function mapJustify(val?: JustifyValue | StackHAlign | StackVAlign): React.CSSProperties['justifyContent'] {
  switch (val) {
    case 'start':
      return 'flex-start';
    case 'center':
      return 'center';
    case 'end':
      return 'flex-end';
    case 'between':
    case 'space-between':
      return 'space-between';
    case 'stretch':
      return 'stretch';
    default:
      return undefined;
  }
}

function mapAlign(val?: AlignValue | StackHAlign | StackVAlign): React.CSSProperties['alignItems'] {
  switch (val) {
    case 'start':
      return 'flex-start';
    case 'center':
      return 'center';
    case 'end':
      return 'flex-end';
    case 'stretch':
      return 'stretch';
    case 'baseline':
      return 'baseline';
    default:
      return undefined;
  }
}

function resolveSpace(val?: number | string): number | string | undefined {
  if (val === undefined) return undefined;
  return typeof val === 'number' ? val * 4 : val;
}

export const HStack: React.FC<StackProps> = ({
  gap = 0,
  hAlign,
  vAlign,
  justify,
  align,
  wrap,
  width,
  height,
  maxWidth,
  paddingBlockStart,
  className = '',
  style,
  children,
  ...rest
}) => {
  const flexWrap: React.CSSProperties['flexWrap'] =
    wrap === true || wrap === 'wrap' ? 'wrap' : wrap === false || wrap === 'nowrap' ? 'nowrap' : undefined;

  return (
    <div
      className={`st-stack st-hstack ${className}`.trim()}
      style={{
        gap: gap * 4,
        justifyContent: mapJustify(justify ?? hAlign),
        alignItems: mapAlign(align ?? vAlign),
        flexWrap,
        width,
        height,
        maxWidth,
        paddingBlockStart: resolveSpace(paddingBlockStart),
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
};

export const VStack: React.FC<StackProps> = ({
  gap = 0,
  hAlign,
  vAlign,
  justify,
  align,
  wrap,
  width,
  height,
  maxWidth,
  paddingBlockStart,
  className = '',
  style,
  children,
  ...rest
}) => {
  const flexWrap: React.CSSProperties['flexWrap'] =
    wrap === true || wrap === 'wrap' ? 'wrap' : wrap === false || wrap === 'nowrap' ? 'nowrap' : undefined;

  return (
    <div
      className={`st-stack st-vstack ${className}`.trim()}
      style={{
        gap: gap * 4,
        alignItems: mapAlign(align ?? hAlign),
        justifyContent: mapJustify(justify ?? vAlign),
        flexWrap,
        width,
        height,
        maxWidth,
        paddingBlockStart: resolveSpace(paddingBlockStart),
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
};

export interface HeadingProps extends React.HTMLAttributes<HTMLHeadingElement> {
  level?: 1 | 2 | 3 | 4;
  weight?: 'normal' | 'medium' | 'semibold' | 'bold';
  children?: React.ReactNode;
}

export const Heading: React.FC<HeadingProps> = ({
  level = 2,
  weight,
  className = '',
  style,
  children,
  ...rest
}) => {
  const Tag = (`h${level}` as 'h1' | 'h2' | 'h3' | 'h4');
  return (
    <Tag
      className={`st-heading st-heading--${level} ${className}`.trim()}
      data-weight={weight}
      style={style}
      {...rest}
    >
      {children}
    </Tag>
  );
};

export interface TextProps extends React.HTMLAttributes<HTMLElement> {
  size?: 'xsm' | 'sm' | 'md' | 'lg';
  weight?: 'normal' | 'medium' | 'semibold' | 'bold';
  color?: 'primary' | 'secondary' | 'disabled' | 'accent' | 'success' | 'warning' | 'error';
  type?: 'body' | 'supporting';
  hasTabularNumbers?: boolean;
  maxLines?: number;
  as?: React.ElementType;
  children?: React.ReactNode;
}

export const Text: React.FC<TextProps> = ({
  size = 'md',
  weight,
  color = 'primary',
  type = 'body',
  hasTabularNumbers = false,
  maxLines,
  as: Component = 'span',
  className = '',
  style,
  children,
  ...rest
}) => {
  const clampStyle: React.CSSProperties | undefined =
    maxLines === 1
      ? {
          display: 'block',
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          minWidth: 0,
        }
      : maxLines && maxLines > 1
        ? {
            display: '-webkit-box',
            WebkitLineClamp: maxLines,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }
        : undefined;

  return (
    <Component
      className={`st-text st-text--${size} ${hasTabularNumbers ? 'tabular-nums' : ''} ${className}`.trim()}
      data-color={color}
      data-weight={weight}
      data-type={type}
      style={{ ...clampStyle, ...style }}
      {...rest}
    >
      {children}
    </Component>
  );
};

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: number;
  variant?: 'default' | 'muted';
  height?: number | string;
  maxWidth?: number | string;
  children?: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({
  padding = 4,
  variant = 'default',
  height,
  maxWidth,
  className = '',
  style,
  children,
  ...rest
}) => (
  <div
    className={`st-card st-card--${variant} ${className}`.trim()}
    style={{
      padding: padding * 4,
      height,
      maxWidth,
      ...style,
    }}
    {...rest}
  >
    {children}
  </div>
);

export interface BadgeProps {
  variant?: 'neutral' | 'warning' | 'success' | 'error' | 'info' | 'red' | 'teal' | 'pink';
  label: string;
  icon?: React.ReactNode;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  label,
  icon,
  className = '',
}) => (
  <span className={`st-badge ${className}`.trim()} data-variant={variant}>
    {icon && <span className="st-badge-icon" aria-hidden="true">{icon}</span>}
    <span>{label}</span>
  </span>
);

export interface BannerProps {
  status?: 'info' | 'warning' | 'error' | 'success';
  title: string;
  description?: React.ReactNode;
  role?: string;
  container?: 'section' | 'page';
  endContent?: React.ReactNode;
  isDismissable?: boolean;
  onDismiss?: () => void;
  className?: string;
}

export const Banner: React.FC<BannerProps> = ({
  status = 'info',
  title,
  description,
  role,
  container = 'section',
  endContent,
  isDismissable = false,
  onDismiss,
  className = '',
}) => (
  <div
    className={`st-banner st-banner--${container} ${className}`.trim()}
    data-status={status}
    role={role}
  >
    <span className="st-banner-dot" aria-hidden="true" />
    <div className="st-banner-body">
      <div className="st-banner-title">{title}</div>
      {description && <div className="st-banner-desc">{description}</div>}
    </div>
    {(endContent || isDismissable) && (
      <div className="st-banner-actions">
        {endContent}
        {isDismissable && onDismiss && (
          <button
            type="button"
            className="st-banner-close"
            onClick={onDismiss}
            aria-label="Dismiss"
          >
            ×
          </button>
        )}
      </div>
    )}
  </div>
);

export interface StatusDotProps {
  variant?: 'success' | 'warning' | 'error' | 'neutral' | 'accent';
  label?: string;
  isPulsing?: boolean;
  className?: string;
}

export const StatusDot: React.FC<StatusDotProps> = ({
  variant = 'neutral',
  label,
  isPulsing = false,
  className = '',
}) => (
  <span
    className={`st-status-dot ${isPulsing ? 'is-pulsing' : ''} ${className}`.trim()}
    data-variant={variant}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
  />
);

export interface ProgressBarProps {
  value: number;
  max?: number;
  label?: string;
  isLabelHidden?: boolean;
  variant?: string;
  className?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  max = 100,
  label,
  isLabelHidden = false,
  variant = 'neutral',
  className = '',
}) => {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));
  return (
    <div className={`st-progress ${className}`.trim()}>
      {label && !isLabelHidden && <div className="st-progress-label">{label}</div>}
      <div
        className="st-progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.round(value)}
      >
        <div
          className="st-progress-fill"
          data-variant={variant}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

export const Code: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => <code className={`st-code ${className}`.trim()}>{children}</code>;

export const Divider: React.FC<{ className?: string }> = ({ className = '' }) => (
  <hr className={`st-divider ${className}`.trim()} />
);

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  borderRadius?: number | string;
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 16,
  borderRadius,
  className = '',
}) => (
  <div
    className={`st-skeleton ${className}`.trim()}
    aria-hidden="true"
    style={{ width, height, borderRadius }}
  />
);

export interface EmptyStateProps {
  isCompact?: boolean;
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  isCompact = false,
  title,
  description,
  icon,
  actions,
  className = '',
}) => (
  <div className={`st-empty ${isCompact ? 'is-compact' : ''} ${className}`.trim()}>
    {icon && <div className="st-empty-icon" aria-hidden="true">{icon}</div>}
    <div className="st-empty-title">{title}</div>
    {description && <div className="st-empty-desc">{description}</div>}
    {actions && <div className="st-empty-actions">{actions}</div>}
  </div>
);

export interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  className = '',
}) => {
  const [imgError, setImgError] = React.useState(false);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '?';

  return (
    <span className={`st-avatar st-avatar--${size} ${className}`.trim()} aria-label={name}>
      {src && !imgError ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={() => setImgError(true)}
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </span>
  );
};

export interface LayoutProps {
  height?: 'fill' | string;
  header?: React.ReactNode;
  content?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export const Layout: React.FC<LayoutProps> = ({
  height,
  header,
  content,
  children,
  className = '',
}) => (
  <div
    className={`st-layout ${height === 'fill' ? 'is-fill' : ''} ${className}`.trim()}
    style={height && height !== 'fill' ? { height } : undefined}
  >
    {header && <div className="st-layout-header">{header}</div>}
    {content ?? children}
  </div>
);

export const LayoutContent: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => <div className={`st-layout-content ${className}`.trim()}>{children}</div>;
