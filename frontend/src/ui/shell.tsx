import React, { createContext, useContext } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

interface SideNavCtxValue {
  isCollapsed: boolean;
}

const SideNavCtx = createContext<SideNavCtxValue>({ isCollapsed: false });

export interface StudioAppShellProps {
  height?: 'fill' | string;
  variant?: 'wash' | 'default';
  contentPadding?: number;
  banner?: React.ReactNode;
  topNav: React.ReactNode;
  sideNav: React.ReactNode;
  children: React.ReactNode;
}

export const StudioAppShell: React.FC<StudioAppShellProps> = ({
  height = 'fill',
  variant = 'wash',
  contentPadding = 0,
  banner,
  topNav,
  sideNav,
  children,
}) => (
  <div
    className={`st-shell st-shell--${variant} ${height === 'fill' ? 'is-fill' : ''}`}
    style={height && height !== 'fill' ? { minHeight: height } : undefined}
  >
    {sideNav}
    <div className="st-shell-main">
      {topNav}
      {banner && <div className="st-shell-banner">{banner}</div>}
      <main
        className="st-shell-content"
        style={contentPadding ? { padding: contentPadding * 4 } : undefined}
      >
        {children}
      </main>
    </div>
  </div>
);

export interface TopNavProps {
  label: string;
  startContent?: React.ReactNode;
  centerContent?: React.ReactNode;
  endContent?: React.ReactNode;
}

export const TopNav: React.FC<TopNavProps> = ({
  label,
  startContent,
  centerContent,
  endContent,
}) => (
  <header className="st-shell-header" aria-label={label}>
    <div className="st-shell-header-start">{startContent}</div>
    <div className="st-shell-header-center">{centerContent}</div>
    <div className="st-shell-header-end">{endContent}</div>
  </header>
);

export interface SideNavProps {
  'aria-label'?: string;
  collapsible?: {
    isCollapsed: boolean;
    onCollapsedChange: (next: boolean) => void;
    hasButton?: boolean;
    buttonLabel?: string;
  };
  header?: React.ReactNode;
  footer?: React.ReactNode;
  footerIcons?: React.ReactNode;
  children: React.ReactNode;
}

export const SideNav: React.FC<SideNavProps> = ({
  'aria-label': ariaLabel = 'Navigation',
  collapsible,
  header,
  footer,
  footerIcons,
  children,
}) => {
  const isCollapsed = Boolean(collapsible?.isCollapsed);
  return (
    <SideNavCtx.Provider value={{ isCollapsed }}>
      <aside
        className={`st-shell-sidenav ${isCollapsed ? 'is-collapsed' : ''}`}
        aria-label={ariaLabel}
      >
        <div className="st-sidenav-top">
          <div className="st-sidenav-header-row">
            {header}
            {collapsible?.hasButton && (
              <button
                type="button"
                className="st-icon-btn st-icon-btn--sm st-btn--ghost st-sidenav-collapse-btn"
                aria-label={collapsible.buttonLabel ?? (isCollapsed ? 'Expand sidebar' : 'Collapse sidebar')}
                onClick={() => collapsible.onCollapsedChange(!isCollapsed)}
              >
                {isCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
              </button>
            )}
          </div>
          <nav className="st-sidenav-body" aria-label={ariaLabel}>
            {children}
          </nav>
        </div>

        {(footer || footerIcons) && (
          <div className="st-sidenav-footer">
            {isCollapsed ? footerIcons : footer}
          </div>
        )}
      </aside>
    </SideNavCtx.Provider>
  );
};

export interface SideNavHeadingProps {
  heading: string;
  subheading?: string;
  icon?: React.ReactNode;
}

export const SideNavHeading: React.FC<SideNavHeadingProps> = ({
  heading,
  subheading,
  icon,
}) => {
  const { isCollapsed } = useContext(SideNavCtx);
  return (
    <div className="st-sidenav-heading" title={heading}>
      {icon && <span className="st-sidenav-heading-icon">{icon}</span>}
      {!isCollapsed && (
        <div className="st-sidenav-heading-text">
          <div className="st-sidenav-heading-title">{heading}</div>
          {subheading && <div className="st-sidenav-heading-sub">{subheading}</div>}
        </div>
      )}
    </div>
  );
};

export interface SideNavSectionProps {
  title: string;
  isHeaderHidden?: boolean;
  children: React.ReactNode;
}

export const SideNavSection: React.FC<SideNavSectionProps> = ({
  title,
  isHeaderHidden = false,
  children,
}) => {
  const { isCollapsed } = useContext(SideNavCtx);
  return (
    <div className="st-sidenav-section">
      {!isHeaderHidden && !isCollapsed && (
        <div className="st-sidenav-section-title">{title}</div>
      )}
      <div className="st-sidenav-section-items">{children}</div>
    </div>
  );
};

export interface SideNavItemProps {
  label: string;
  icon?: React.ReactNode;
  isSelected?: boolean;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onFocus?: () => void;
  endContent?: React.ReactNode;
}

export const SideNavItem: React.FC<SideNavItemProps> = ({
  label,
  icon,
  isSelected = false,
  onClick,
  onMouseEnter,
  onFocus,
  endContent,
}) => {
  const { isCollapsed } = useContext(SideNavCtx);
  return (
    <button
      type="button"
      className="st-sidenav-item"
      data-selected={isSelected ? 'selected' : undefined}
      aria-current={isSelected ? 'page' : undefined}
      title={isCollapsed ? label : undefined}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onFocus={onFocus}
    >
      {icon && <span className="st-sidenav-item-icon" aria-hidden="true">{icon}</span>}
      {!isCollapsed && <span className="st-sidenav-item-label">{label}</span>}
      {!isCollapsed && endContent && <span className="st-sidenav-item-end">{endContent}</span>}
    </button>
  );
};
