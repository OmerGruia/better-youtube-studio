import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CHART_TOKENS, STUDIO_TOOLTIP_STYLE } from '../../theme';

export interface ReferenceLineSpec {
  axis: 'x' | 'y';
  value: string | number;
  stroke: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  dash?: number[];
  label?: string;
  labelColor?: string;
  labelPosition?: 'topRight' | 'bottomLeft' | 'topLeft' | 'top';
  extendDomain?: boolean;
}

export interface BarSeriesSpec<T> {
  dataKey: keyof T & string;
  name?: string;
  color?: string;
  getBarColor?: (row: T, index: number) => string;
  getBarOpacity?: (row: T, index: number) => number;
  radius?: number;
}

export interface StudioBarChartProps<T> {
  data: T[];
  height: number;
  series: BarSeriesSpec<T>[];
  xKey: keyof T & string;
  xTickFormatter?: (val: unknown, row: T, index: number) => string;
  yTickFormatter?: (val: number) => string;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showGrid?: boolean;
  showLegend?: boolean;
  barCategoryGap?: number;
  maxBarSize?: number;
  referenceLines?: ReferenceLineSpec[];
  onBarClick?: (row: T, index: number) => void;
  renderTooltip?: (row: T, index: number) => React.ReactNode;
  ariaLabel?: string;
}

export interface StudioAreaChartProps<T> {
  data: T[];
  height: number;
  xKey: keyof T & string;
  yKey: keyof T & string;
  xType?: 'category' | 'number';
  stroke: string;
  fillColor?: string;
  strokeWidth?: number;
  xTickFormatter?: (val: number | string) => string;
  yTickFormatter?: (val: number) => string;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showGrid?: boolean;
  referenceLines?: ReferenceLineSpec[];
  renderTooltip?: (row: T, index: number) => React.ReactNode;
  ariaLabel?: string;
}

export interface StudioScatterChartProps<T> {
  data: T[];
  height: number;
  xKey: keyof T & string;
  yKey: keyof T & string;
  xDomain?: [number, number];
  yDomain?: [number, number];
  allowXDecimals?: boolean;
  getPointColor?: (row: T) => string;
  getPointRadius?: (row: T) => number;
  xTickFormatter?: (val: number) => string;
  yTickFormatter?: (val: number) => string;
  referenceLines?: ReferenceLineSpec[];
  onPointClick?: (row: T) => void;
  renderTooltip?: (row: T) => React.ReactNode;
  ariaLabel?: string;
}

// ============================================================================
// Pure Testable Geometry & Math Helpers (Zero top-level DOM/window access)
// ============================================================================

export function clampDpr(rawDpr: number | undefined | null): number {
  const val = typeof rawDpr === 'number' && Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1;
  return Math.min(Math.max(val, 1), 3);
}

export interface DomainOptions {
  includeZero?: boolean;
  extendValues?: number[];
  explicitDomain?: [number, number];
  topHeadroomRatio?: number;
}

export function computeNumericDomain(
  values: number[],
  options: DomainOptions = {},
): [number, number] {
  if (options.explicitDomain) {
    let [lo, hi] = options.explicitDomain;
    if (options.extendValues) {
      for (const v of options.extendValues) {
        if (Number.isFinite(v)) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
    }
    if (lo === hi) {
      return [lo - 1, hi + 1];
    }
    return [lo, hi];
  }

  const all = [...values, ...(options.extendValues ?? [])].filter((v) => Number.isFinite(v));
  if (all.length === 0) {
    return [0, 1];
  }

  let min = options.includeZero ? Math.min(0, ...all) : Math.min(...all);
  let max = options.includeZero ? Math.max(0, ...all) : Math.max(...all);

  if (max === min) {
    if (options.includeZero && min === 0) {
      return [0, 1];
    }
    return [min - 1, max + 1];
  }

  if (options.topHeadroomRatio && options.topHeadroomRatio > 0 && max > 0) {
    max += (max - min) * options.topHeadroomRatio;
  }

  return [min, max];
}

export function computeNiceTicks(
  min: number,
  max: number,
  targetCount = 5,
  allowDecimals = true,
): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) return [min];

  const span = max - min;
  const roughStep = span / Math.max(1, targetCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;

  let niceNorm: number;
  if (norm <= 1.2) niceNorm = 1;
  else if (norm <= 2.5) niceNorm = 2;
  else if (norm <= 5) niceNorm = 5;
  else niceNorm = 10;

  let step = niceNorm * mag;
  if (!allowDecimals) {
    step = Math.max(1, Math.round(step));
  }

  const start = Math.ceil(min / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    const rounded = allowDecimals ? Number(v.toPrecision(10)) : Math.round(v);
    if (rounded >= min - step * 1e-6 && rounded <= max + step * 1e-6) {
      ticks.push(Object.is(rounded, -0) ? 0 : rounded);
    }
    if (ticks.length > 24) break;
  }

  if (ticks.length === 0) {
    return allowDecimals ? [min, max] : [Math.round(min), Math.round(max)];
  }
  return ticks;
}

export interface PlotPadding {
  l: number;
  r: number;
  t: number;
  b: number;
}

export interface BarRect {
  rowIndex: number;
  seriesIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  value: number;
  isNegative: boolean;
}

export interface CategorySlot {
  rowIndex: number;
  slotX: number;
  slotW: number;
  centerX: number;
}

export function computeBarGeometry<T>(
  data: T[],
  series: BarSeriesSpec<T>[],
  plot: { x: number; y: number; w: number; h: number },
  yMin: number,
  yMax: number,
  barCategoryGap = 0.22,
  maxBarSize?: number,
): { slots: CategorySlot[]; bars: BarRect[]; yZero: number } {
  const n = data.length;
  const sCount = Math.max(1, series.length);
  const span = yMax - yMin || 1;
  const valToY = (v: number) => plot.y + plot.h - ((v - yMin) / span) * plot.h;
  const clampedZero = Math.min(Math.max(0, yMin), yMax);
  const yZero = valToY(clampedZero);

  if (n === 0 || plot.w <= 0 || plot.h <= 0) {
    return { slots: [], bars: [], yZero };
  }

  const step = plot.w / n;
  const gapRatio = Math.min(Math.max(barCategoryGap, 0.05), 0.7);
  const categoryW = Math.max(2, step * (1 - gapRatio));
  const innerGap = sCount > 1 ? Math.min(3, Math.max(1, categoryW * 0.08)) : 0;
  let barW = (categoryW - innerGap * (sCount - 1)) / sCount;
  if (maxBarSize && maxBarSize > 0) {
    barW = Math.min(barW, maxBarSize);
  }
  barW = Math.max(1, barW);

  const totalBarsW = barW * sCount + innerGap * (sCount - 1);
  const slots: CategorySlot[] = [];
  const bars: BarRect[] = [];

  for (let i = 0; i < n; i += 1) {
    const slotX = plot.x + i * step;
    const centerX = slotX + step / 2;
    slots.push({ rowIndex: i, slotX, slotW: step, centerX });

    const startX = centerX - totalBarsW / 2;
    const row = data[i];

    for (let sIdx = 0; sIdx < series.length; sIdx += 1) {
      const raw = (row as Record<string, unknown>)[series[sIdx].dataKey];
      if (raw === null || raw === undefined) continue;
      const num = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(num)) continue;

      const x = startX + sIdx * (barW + innerGap);
      const yVal = valToY(num);
      const isNegative = num < 0;
      const top = isNegative ? yZero : yVal;
      const rawH = Math.abs(yVal - yZero);
      const h = num === 0 ? 0 : Math.max(1, rawH);

      bars.push({
        rowIndex: i,
        seriesIndex: sIdx,
        x,
        y: top,
        w: barW,
        h,
        value: num,
        isNegative,
      });
    }
  }

  return { slots, bars, yZero };
}

export function hitTestBarSlot(
  px: number,
  py: number,
  slots: CategorySlot[],
  plotTop: number,
  plotBottom: number,
  clampToEdges = false,
): number | null {
  if (slots.length === 0) return null;
  if (!clampToEdges && (py < plotTop - 8 || py > plotBottom + 8)) return null;
  if (clampToEdges) {
    const first = slots[0];
    const last = slots[slots.length - 1];
    if (px <= first.slotX) return first.rowIndex;
    if (px >= last.slotX + last.slotW) return last.rowIndex;
  }
  for (const s of slots) {
    if (px >= s.slotX && px <= s.slotX + s.slotW) {
      return s.rowIndex;
    }
  }
  return null;
}

export interface ScatterHitPoint {
  index: number;
  cx: number;
  cy: number;
}

export function hitTestScatterPoint(
  px: number,
  py: number,
  points: ScatterHitPoint[],
  maxRadius = 18,
): number | null {
  let bestIdx: number | null = null;
  let bestDistSq = maxRadius * maxRadius;
  for (const pt of points) {
    const dx = px - pt.cx;
    const dy = py - pt.cy;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestDistSq) {
      bestDistSq = d2;
      bestIdx = pt.index;
    }
  }
  return bestIdx;
}

export interface AreaHitPoint {
  index: number;
  cx: number;
  cy: number;
}

export function hitTestAreaIndex(
  px: number,
  points: AreaHitPoint[],
  plotLeft: number,
  plotRight: number,
  clampToEdges = false,
): number | null {
  if (points.length === 0) return null;
  if (!clampToEdges && (px < plotLeft - 12 || px > plotRight + 12)) return null;
  let bestIdx = points[0].index;
  let bestDist = Infinity;
  for (const pt of points) {
    const d = Math.abs(px - pt.cx);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = pt.index;
    }
  }
  return bestIdx;
}

// ============================================================================
// Theme-Reactive Color Resolution (Revision-keyed cache, zero stale colors)
// ============================================================================

let cachedColorKey = '';
const resolvedColorCache = new Map<string, string>();

function getActiveThemeSignature(revision: number): string {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return `ssr:${revision}`;
  }
  const root = document.documentElement;
  const dataTheme = root.getAttribute('data-theme') ?? 'system';
  const colorScheme = root.style.colorScheme || '';
  const prefersDark =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
  return `${dataTheme}|${colorScheme}|${prefersDark ? 'dark' : 'light'}|${revision}`;
}

export function useThemeRevision(): number {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const bump = () => setRevision((r) => r + 1);
    const observer = new MutationObserver(bump);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style'],
    });

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    mql?.addEventListener('change', bump);

    return () => {
      observer.disconnect();
      mql?.removeEventListener('change', bump);
    };
  }, []);

  return revision;
}

export function resolveCssColor(color: string, el: HTMLElement, revision: number): string {
  const activeKey = getActiveThemeSignature(revision);
  if (cachedColorKey !== activeKey) {
    resolvedColorCache.clear();
    cachedColorKey = activeKey;
  }

  if (!color) return '#8c847a';
  if (!color.includes('var(') && !color.includes('light-dark(')) {
    return color;
  }

  const cached = resolvedColorCache.get(color);
  if (cached) return cached;

  let probe = el.querySelector<HTMLSpanElement>(':scope > [data-st-color-probe]');
  if (!probe) {
    probe = document.createElement('span');
    probe.setAttribute('data-st-color-probe', '1');
    probe.style.position = 'absolute';
    probe.style.width = '0';
    probe.style.height = '0';
    probe.style.overflow = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.visibility = 'hidden';
    el.appendChild(probe);
  }

  probe.style.color = '';
  probe.style.color = color;
  const computed = getComputedStyle(probe).color.trim();
  const result = computed || color;
  resolvedColorCache.set(color, result);
  return result;
}

function toRgba(cssColor: string, alpha: number): string {
  const c = cssColor.trim();
  if (c.startsWith('#')) {
    let hex = c.slice(1);
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((ch) => ch + ch)
        .join('');
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  const rgbMatch = c.match(/^rgba?\(([^)]+)\)$/i);
  if (rgbMatch) {
    const parts = rgbMatch[1].split(/[,\s/]+/).filter(Boolean);
    if (parts.length >= 3) {
      return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
    }
  }
  const srgbMatch = c.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
  if (srgbMatch) {
    const r = Math.round(Number(srgbMatch[1]) * 255);
    const g = Math.round(Number(srgbMatch[2]) * 255);
    const b = Math.round(Number(srgbMatch[3]) * 255);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return c;
}

// ============================================================================
// Shared Canvas Lifecycle, Tooltip & Drawing Primitives
// ============================================================================

function syncCanvasBuffer(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  explicitHeight: number,
): { w: number; h: number; dpr: number; ctx: CanvasRenderingContext2D | null } {
  const w = Math.max(0, container.clientWidth);
  const h = Math.max(0, explicitHeight);
  const dpr = clampDpr(typeof window !== 'undefined' ? window.devicePixelRatio : 1);
  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
  }
  return { w, h, dpr, ctx };
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  isNegative: boolean,
) {
  const r = Math.min(radius, w / 2, h / 2);
  if (r <= 0.5) {
    ctx.fillRect(x, y, w, h);
    return;
  }
  ctx.beginPath();
  if (!isNegative) {
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.closePath();
  }
  ctx.fill();
}

function drawMonotonePath(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>) {
  if (pts.length === 0) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) return;
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
    return;
  }

  const n = pts.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const ddx = pts[i + 1].x - pts[i].x;
    const ddy = pts[i + 1].y - pts[i].y;
    dx.push(ddx);
    dy.push(ddy);
    slopes.push(ddx !== 0 ? ddy / ddx : 0);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const m0 = slopes[i - 1];
      const m1 = slopes[i];
      tangents[i] = (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m0 + (dx[i] + 2 * dx[i - 1]) / m1);
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i] / 3;
    const cp1x = pts[i].x + h;
    const cp1y = pts[i].y + tangents[i] * h;
    const cp2x = pts[i + 1].x - h;
    const cp2y = pts[i + 1].y - tangents[i + 1] * h;
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, pts[i + 1].x, pts[i + 1].y);
  }
}

function drawReferenceLines(
  ctx: CanvasRenderingContext2D,
  refs: ReferenceLineSpec[],
  plot: { x: number; y: number; w: number; h: number },
  mapX: (val: string | number) => number | null,
  mapY: (val: string | number) => number | null,
  el: HTMLElement,
  rev: number,
  monoFont: string,
) {
  for (const ref of refs) {
    const strokeColor = resolveCssColor(ref.stroke, el, rev);
    const lw = ref.strokeWidth ?? 1;
    const opacity = ref.strokeOpacity ?? 1;

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lw;
    ctx.globalAlpha = opacity;
    if (ref.dash?.length) {
      ctx.setLineDash(ref.dash);
    }

    if (ref.axis === 'y') {
      const py = mapY(ref.value);
      if (py !== null && Number.isFinite(py)) {
        const yAligned = Math.round(py) + 0.5;
        ctx.beginPath();
        ctx.moveTo(plot.x, yAligned);
        ctx.lineTo(plot.x + plot.w, yAligned);
        ctx.stroke();

        if (ref.label) {
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
          ctx.font = `500 10px ${monoFont}`;
          ctx.fillStyle = resolveCssColor(ref.labelColor ?? ref.stroke, el, rev);
          const pos = ref.labelPosition ?? 'topRight';
          if (pos === 'bottomLeft') {
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(ref.label, plot.x + 4, yAligned + 4);
          } else if (pos === 'topLeft') {
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(ref.label, plot.x + 4, yAligned - 4);
          } else {
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillText(ref.label, plot.x + plot.w - 4, yAligned - 4);
          }
        }
      }
    } else {
      const px = mapX(ref.value);
      if (px !== null && Number.isFinite(px)) {
        const xAligned = Math.round(px) + 0.5;
        ctx.beginPath();
        ctx.moveTo(xAligned, plot.y);
        ctx.lineTo(xAligned, plot.y + plot.h);
        ctx.stroke();

        if (ref.label) {
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
          ctx.font = `500 10px ${monoFont}`;
          ctx.fillStyle = resolveCssColor(ref.labelColor ?? ref.stroke, el, rev);
          const pos = ref.labelPosition ?? 'topRight';
          if (pos === 'top') {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            const clampedX = Math.min(Math.max(xAligned, plot.x + 28), plot.x + plot.w - 28);
            ctx.fillText(ref.label, clampedX, plot.y - 4);
          } else if (pos === 'topLeft') {
            ctx.textAlign = 'right';
            ctx.textBaseline = 'top';
            ctx.fillText(ref.label, xAligned - 5, plot.y + 3);
          } else {
            const nearRight = xAligned > plot.x + plot.w - 76;
            ctx.textAlign = nearRight ? 'right' : 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(ref.label, nearRight ? xAligned - 5 : xAligned + 5, plot.y + 3);
          }
        }
      }
    }
    ctx.restore();
  }
}

interface TooltipAnchor {
  localX: number;
  localY: number;
  containerRect: DOMRect;
  isTouch?: boolean;
}

interface FloatingTooltipProps {
  anchor: TooltipAnchor | null;
  children: React.ReactNode;
}

export function computeTooltipPosition(
  anchor: {
    localX: number;
    localY: number;
    containerRect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;
    isTouch?: boolean;
  },
  tipSize: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number } {
  const { localX, localY, containerRect, isTouch } = anchor;
  const vw = viewport.width;
  const vh = viewport.height;
  const absX = containerRect.left + localX;
  const absY = containerRect.top + localY;

  if (isTouch) {
    // Center over the active column and float cleanly above the chart so the user's
    // finger never covers the values while scrubbing horizontally.
    const maxLeft = Math.max(8, vw - tipSize.width - 8);
    const left = Math.max(8, Math.min(absX - tipSize.width / 2, maxLeft));

    let top = containerRect.top - tipSize.height - 8;
    if (top < 8) {
      if (absY - tipSize.height - 36 >= 8) {
        top = absY - tipSize.height - 36;
      } else if (containerRect.bottom + 8 + tipSize.height <= vh - 8) {
        top = containerRect.bottom + 8;
      } else {
        top = Math.max(8, Math.min(vh - tipSize.height - 8, absY + 28));
      }
    }
    return { left, top };
  }

  const offset = 12;
  const minLeft = containerRect.width >= tipSize.width + 16 ? containerRect.left + 6 : 8;
  const maxLeft =
    containerRect.width >= tipSize.width + 16
      ? containerRect.right - tipSize.width - 6
      : vw - tipSize.width - 8;

  let left =
    localX > containerRect.width * 0.58
      ? absX - tipSize.width - offset
      : absX + offset;
  left = Math.max(minLeft, Math.min(left, Math.max(minLeft, maxLeft)));

  let top: number;
  if (containerRect.height >= tipSize.height + 16) {
    const minTop = containerRect.top + 6;
    const maxTop = containerRect.bottom - tipSize.height - 6;
    top = Math.max(minTop, Math.min(absY - tipSize.height / 2, maxTop));
  } else {
    // Compact sparkline/bar charts (e.g. 64px SubscriberWidget): float cleanly above chart
    top = containerRect.top - tipSize.height - 8;
    if (top < 8) {
      top = Math.min(vh - tipSize.height - 8, containerRect.bottom + 8);
    }
  }
  top = Math.max(8, Math.min(top, vh - tipSize.height - 8));

  return { left, top };
}

const ChartPortalTooltip: React.FC<FloatingTooltipProps> = ({ anchor, children }) => {
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!anchor || !tipRef.current || typeof window === 'undefined') {
      setCoords(null);
      return;
    }
    const tipRect = tipRef.current.getBoundingClientRect();
    setCoords(
      computeTooltipPosition(
        anchor,
        { width: tipRect.width, height: tipRect.height },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [anchor, children]);

  if (!anchor || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={tipRef}
      className="st-chart-tooltip"
      style={{
        ...STUDIO_TOOLTIP_STYLE,
        position: 'fixed',
        left: coords?.left ?? -9999,
        top: coords?.top ?? -9999,
        visibility: coords ? 'visible' : 'hidden',
        zIndex: 90,
        pointerEvents: 'none',
      }}
    >
      {children}
    </div>,
    document.body,
  );
};

interface ChartHitResult {
  index: number;
  anchorX: number;
  anchorY: number;
}

interface UseChartInteractionParams<T> {
  containerRef: React.RefObject<HTMLDivElement | null>;
  hoveredIdxRef: React.MutableRefObject<number | null>;
  data: T[];
  hasTooltip: boolean;
  onItemClick?: (row: T, index: number) => void;
  scheduleDraw: () => void;
  hitTest: (
    px: number,
    py: number,
    opts: { isTouch: boolean; isTouchDrag: boolean },
  ) => ChartHitResult | null;
}

function useChartInteraction<T>({
  containerRef,
  hoveredIdxRef,
  data,
  hasTooltip,
  onItemClick,
  scheduleDraw,
  hitTest,
}: UseChartInteractionParams<T>) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tooltipAnchor, setTooltipAnchor] = useState<TooltipAnchor | null>(null);
  const [isTouchPinned, setIsTouchPinned] = useState(false);

  const isTouchActiveRef = useRef(false);
  const touchGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
    lockedHorizontal: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);

  const clearSelection = useCallback(() => {
    touchGestureRef.current = null;
    isTouchActiveRef.current = false;
    setIsTouchPinned(false);
    if (hoveredIdxRef.current !== null) {
      hoveredIdxRef.current = null;
      setHoveredIdx(null);
      scheduleDraw();
    }
    setTooltipAnchor(null);
  }, [hoveredIdxRef, scheduleDraw]);

  useEffect(() => {
    if (hoveredIdxRef.current !== null && hoveredIdxRef.current >= data.length) {
      clearSelection();
    }
  }, [clearSelection, data.length, hoveredIdxRef]);

  useEffect(() => {
    if (!isTouchPinned) return;
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const handleDocPointerDown = (e: PointerEvent) => {
      const container = containerRef.current;
      if (container && e.target instanceof Node && container.contains(e.target)) {
        return;
      }
      clearSelection();
    };

    const handleScroll = () => {
      // Dismiss sticky touch tooltip once the user scrolls the page
      if (!touchGestureRef.current?.lockedHorizontal) {
        clearSelection();
      }
    };

    const handleWindowPointerEnd = (e: PointerEvent) => {
      const g = touchGestureRef.current;
      if (g && g.pointerId === e.pointerId) {
        if (g.moved) {
          suppressClickUntilRef.current = Date.now() + 450;
        }
        touchGestureRef.current = null;
      }
    };

    document.addEventListener('pointerdown', handleDocPointerDown, true);
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);
    return () => {
      document.removeEventListener('pointerdown', handleDocPointerDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
    };
  }, [clearSelection, containerRef, isTouchPinned]);

  const applyHit = (
    clientX: number,
    clientY: number,
    opts: { isTouch: boolean; isTouchDrag: boolean },
  ) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const hit = hitTest(px, py, opts);
    const nextIdx = hit ? hit.index : null;

    if (hoveredIdxRef.current !== nextIdx) {
      hoveredIdxRef.current = nextIdx;
      setHoveredIdx(nextIdx);
      scheduleDraw();
    }
    setIsTouchPinned(opts.isTouch && nextIdx !== null);
    if (hit !== null && hasTooltip) {
      setTooltipAnchor({
        localX: hit.anchorX,
        localY: hit.anchorY,
        containerRect: rect,
        isTouch: opts.isTouch,
      });
    } else {
      setTooltipAnchor(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    suppressClickUntilRef.current = 0;
    if (e.pointerType !== 'touch') return;
    touchGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      lockedHorizontal: false,
    };
    isTouchActiveRef.current = true;
    applyHit(e.clientX, e.clientY, { isTouch: true, isTouchDrag: false });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isTouch = e.pointerType === 'touch';
    if (isTouch) {
      const g = touchGestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (!g.moved && Math.hypot(dx, dy) > 8) {
        g.moved = true;
      }
      if (!g.lockedHorizontal) {
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx) * 1.3) {
          // User is scrolling vertically (or pulling to refresh) rather than scrubbing
          clearSelection();
          return;
        }
        if (Math.abs(dx) > 6 && Math.abs(dx) >= Math.abs(dy)) {
          g.lockedHorizontal = true;
        }
      }
      isTouchActiveRef.current = true;
      applyHit(e.clientX, e.clientY, { isTouch: true, isTouchDrag: true });
      return;
    }

    isTouchActiveRef.current = false;
    applyHit(e.clientX, e.clientY, { isTouch: false, isTouchDrag: false });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType !== 'touch') return;
    const g = touchGestureRef.current;
    if (g && g.pointerId === e.pointerId) {
      if (g.moved) {
        suppressClickUntilRef.current = Date.now() + 450;
      }
      touchGestureRef.current = null;
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      clearSelection();
    }
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') return;
    clearSelection();
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onItemClick) return;
    if (Date.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const wasTouch = isTouchActiveRef.current;
    const hit = hitTest(px, py, { isTouch: wasTouch, isTouchDrag: false });
    if (hit !== null && data[hit.index]) {
      if (wasTouch) {
        clearSelection();
      }
      onItemClick(data[hit.index], hit.index);
    }
  };

  return {
    hoveredIdx,
    tooltipAnchor,
    canvasHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onPointerLeave: handlePointerLeave,
      onClick: handleClick,
    },
  };
}

function getMonoFont(el: HTMLElement): string {
  const val = getComputedStyle(el).getPropertyValue('--font-family-code').trim();
  return val || '"IBM Plex Mono", ui-monospace, monospace';
}

// ============================================================================
// 1. StudioBarChart
// ============================================================================

export function StudioBarChart<T extends object>({
  data,
  height,
  series,
  xKey,
  xTickFormatter,
  yTickFormatter,
  showXAxis = true,
  showYAxis = true,
  showGrid = true,
  showLegend = false,
  barCategoryGap = 0.22,
  maxBarSize,
  referenceLines = [],
  onBarClick,
  renderTooltip,
  ariaLabel,
}: StudioBarChartProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRev = useThemeRevision();

  const hoveredIdxRef = useRef<number | null>(null);

  const geometryRef = useRef<{
    slots: CategorySlot[];
    plotTop: number;
    plotBottom: number;
  }>({ slots: [], plotTop: 0, plotBottom: 0 });

  const legendHeight = showLegend ? 24 : 0;
  const canvasHeight = Math.max(32, height - legendHeight);

  const draw = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const { w, h, ctx } = syncCanvasBuffer(canvas, container, canvasHeight);
    if (!ctx || w <= 0 || h <= 0) return;

    const pad: PlotPadding = {
      l: showYAxis ? 46 : 2,
      r: 8,
      t: referenceLines.some((r) => r.axis === 'x' && r.labelPosition === 'top') ? 18 : 10,
      b: showXAxis ? 22 : 2,
    };
    const plot = {
      x: pad.l,
      y: pad.t,
      w: Math.max(1, w - pad.l - pad.r),
      h: Math.max(1, h - pad.t - pad.b),
    };

    const allVals: number[] = [];
    for (const row of data) {
      for (const s of series) {
        const raw = (row as Record<string, unknown>)[s.dataKey];
        if (raw !== null && raw !== undefined) {
          const num = typeof raw === 'number' ? raw : Number(raw);
          if (Number.isFinite(num)) allVals.push(num);
        }
      }
    }

    const extY = referenceLines
      .filter((r) => r.axis === 'y' && r.extendDomain !== false)
      .map((r) => Number(r.value))
      .filter((v) => Number.isFinite(v));

    const [yMin, yMax] = computeNumericDomain(allVals, {
      includeZero: true,
      extendValues: extY,
      topHeadroomRatio: showYAxis ? 0.08 : 0.04,
    });
    const ySpan = yMax - yMin || 1;
    const valToY = (v: number) => plot.y + plot.h - ((v - yMin) / ySpan) * plot.h;

    const monoFont = getMonoFont(container);
    const gridColor = resolveCssColor(CHART_TOKENS.gridStroke, container, themeRev);
    const axisColor = resolveCssColor(CHART_TOKENS.axisStroke, container, themeRev);
    const tickColor = resolveCssColor(CHART_TOKENS.axisTick, container, themeRev);
    const cursorColor = resolveCssColor(CHART_TOKENS.cursorFill, container, themeRev);

    // Grid & Y-axis ticks
    const yTicks = showGrid || showYAxis ? computeNiceTicks(yMin, yMax, 4) : [];
    if (showGrid) {
      ctx.save();
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      for (const t of yTicks) {
        const ty = Math.round(valToY(t)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(plot.x, ty);
        ctx.lineTo(plot.x + plot.w, ty);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (showYAxis) {
      ctx.save();
      ctx.fillStyle = tickColor;
      ctx.font = `400 11px ${monoFont}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const t of yTicks) {
        const ty = valToY(t);
        if (ty < plot.y - 4 || ty > plot.y + plot.h + 4) continue;
        const label = yTickFormatter ? yTickFormatter(t) : String(t);
        ctx.fillText(label, plot.x - 6, ty);
      }
      ctx.restore();
    }

    const { slots, bars } = computeBarGeometry(
      data,
      series,
      plot,
      yMin,
      yMax,
      barCategoryGap,
      maxBarSize,
    );
    geometryRef.current = { slots, plotTop: plot.y, plotBottom: plot.y + plot.h };

    // Hover slot highlight
    const activeIdx = hoveredIdxRef.current;
    if (activeIdx !== null && slots[activeIdx]) {
      ctx.save();
      ctx.fillStyle = cursorColor;
      ctx.fillRect(slots[activeIdx].slotX, plot.y, slots[activeIdx].slotW, plot.h);
      ctx.restore();
    }

    // X-axis baseline
    if (showXAxis) {
      ctx.save();
      ctx.strokeStyle = axisColor;
      ctx.lineWidth = 1;
      const by = Math.round(plot.y + plot.h) + 0.5;
      ctx.beginPath();
      ctx.moveTo(plot.x, by);
      ctx.lineTo(plot.x + plot.w, by);
      ctx.stroke();
      ctx.restore();
    }

    // Bars
    for (const bar of bars) {
      if (bar.h <= 0) continue;
      const row = data[bar.rowIndex];
      const sSpec = series[bar.seriesIndex];
      const rawColor = sSpec.getBarColor
        ? sSpec.getBarColor(row, bar.rowIndex)
        : (sSpec.color ?? CHART_TOKENS.mutedBar);
      const opacity = sSpec.getBarOpacity ? sSpec.getBarOpacity(row, bar.rowIndex) : 1;

      ctx.save();
      ctx.fillStyle = resolveCssColor(rawColor, container, themeRev);
      ctx.globalAlpha = opacity;
      drawRoundedBar(ctx, bar.x, bar.y, bar.w, bar.h, sSpec.radius ?? 3, bar.isNegative);
      ctx.restore();
    }

    // Reference lines
    if (referenceLines.length > 0) {
      const slotByXVal = new Map<string, number>();
      for (let i = 0; i < data.length; i += 1) {
        slotByXVal.set(String((data[i] as Record<string, unknown>)[xKey]), slots[i]?.centerX ?? plot.x);
      }
      drawReferenceLines(
        ctx,
        referenceLines,
        plot,
        (val) => slotByXVal.get(String(val)) ?? null,
        (val) => valToY(Number(val)),
        container,
        themeRev,
        monoFont,
      );
    }

    // X-axis labels (thin out automatically so ticks never overlap)
    if (showXAxis && slots.length > 0) {
      ctx.save();
      ctx.fillStyle = tickColor;
      ctx.font = `400 11px ${monoFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let lastRight = -Infinity;
      const minGap = 14;

      for (let i = 0; i < slots.length; i += 1) {
        const row = data[i];
        const raw = (row as Record<string, unknown>)[xKey];
        const label = xTickFormatter ? xTickFormatter(raw, row, i) : String(raw ?? '');
        if (!label) continue;
        const textW = ctx.measureText(label).width;
        const cx = Math.min(Math.max(slots[i].centerX, plot.x + textW / 2), plot.x + plot.w - textW / 2);
        const leftEdge = cx - textW / 2;
        if (leftEdge >= lastRight + minGap) {
          ctx.fillText(label, cx, plot.y + plot.h + 6);
          lastRight = cx + textW / 2;
        }
      }
      ctx.restore();
    }
  }, [
    barCategoryGap,
    canvasHeight,
    data,
    maxBarSize,
    referenceLines,
    series,
    showGrid,
    showXAxis,
    showYAxis,
    themeRev,
    xKey,
    xTickFormatter,
    yTickFormatter,
  ]);

  const rafRef = useRef<number | null>(null);
  const scheduleDraw = useCallback(() => {
    if (typeof requestAnimationFrame === 'undefined') return;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleDraw());
      ro.observe(container);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleDraw);
    }

    return () => {
      ro?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', scheduleDraw);
      }
      if (rafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleDraw]);

  const { hoveredIdx, tooltipAnchor, canvasHandlers } = useChartInteraction({
    containerRef,
    hoveredIdxRef,
    data,
    hasTooltip: Boolean(renderTooltip),
    onItemClick: onBarClick,
    scheduleDraw,
    hitTest: (px, py, { isTouch, isTouchDrag }) => {
      const { slots, plotTop, plotBottom } = geometryRef.current;
      const hit = hitTestBarSlot(px, py, slots, plotTop, plotBottom, isTouchDrag);
      if (hit === null) return null;
      const slot = slots[hit];
      return {
        index: hit,
        anchorX: isTouch && slot ? slot.centerX : px,
        anchorY: py,
      };
    },
  });

  return (
    <div style={{ width: '100%', height }}>
      <div
        ref={containerRef}
        className="st-chart-box"
        style={{ height: canvasHeight }}
        role="img"
        aria-label={ariaLabel}
      >
        <canvas
          ref={canvasRef}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            touchAction: 'pan-y',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            WebkitTouchCallout: 'none',
            cursor: onBarClick ? 'pointer' : 'default',
          }}
          {...canvasHandlers}
        />
      </div>

      {showLegend && (
        <div className="st-chart-legend">
          {series.map((s) => (
            <span key={s.dataKey} className="st-chart-legend-item">
              <span
                className="st-chart-legend-swatch"
                style={{ backgroundColor: s.color ?? CHART_TOKENS.mutedBar }}
              />
              <span>{s.name ?? s.dataKey}</span>
            </span>
          ))}
        </div>
      )}

      {renderTooltip && hoveredIdx !== null && data[hoveredIdx] && (
        <ChartPortalTooltip anchor={tooltipAnchor}>
          {renderTooltip(data[hoveredIdx], hoveredIdx)}
        </ChartPortalTooltip>
      )}
    </div>
  );
}

// ============================================================================
// 2. StudioAreaChart
// ============================================================================

export function StudioAreaChart<T extends object>({
  data,
  height,
  xKey,
  yKey,
  xType = 'category',
  stroke,
  fillColor,
  strokeWidth = 1.75,
  xTickFormatter,
  yTickFormatter,
  showXAxis = true,
  showYAxis = true,
  showGrid = true,
  referenceLines = [],
  renderTooltip,
  ariaLabel,
}: StudioAreaChartProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRev = useThemeRevision();

  const hoveredIdxRef = useRef<number | null>(null);

  const hitPointsRef = useRef<{ points: AreaHitPoint[]; plotLeft: number; plotRight: number }>({
    points: [],
    plotLeft: 0,
    plotRight: 0,
  });

  const draw = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const { w, h, ctx } = syncCanvasBuffer(canvas, container, height);
    if (!ctx || w <= 0 || h <= 0) return;

    const pad: PlotPadding = {
      l: showYAxis ? 46 : 6,
      r: 8,
      t: 10,
      b: showXAxis ? 22 : 6,
    };
    const plot = {
      x: pad.l,
      y: pad.t,
      w: Math.max(1, w - pad.l - pad.r),
      h: Math.max(1, h - pad.t - pad.b),
    };

    const yVals: number[] = [];
    const xNums: number[] = [];
    for (let i = 0; i < data.length; i += 1) {
      const rec = data[i] as Record<string, unknown>;
      const yRaw = Number(rec[yKey]);
      if (Number.isFinite(yRaw)) yVals.push(yRaw);
      if (xType === 'number') {
        const xRaw = Number(rec[xKey]);
        if (Number.isFinite(xRaw)) xNums.push(xRaw);
      }
    }

    const extY = referenceLines
      .filter((r) => r.axis === 'y' && r.extendDomain !== false)
      .map((r) => Number(r.value))
      .filter((v) => Number.isFinite(v));

    const [yMin, yMax] = computeNumericDomain(yVals, {
      includeZero: true,
      extendValues: extY,
      topHeadroomRatio: 0.08,
    });
    const ySpan = yMax - yMin || 1;
    const valToY = (v: number) => plot.y + plot.h - ((v - yMin) / ySpan) * plot.h;

    const [xMin, xMax] = xType === 'number' ? computeNumericDomain(xNums) : [0, Math.max(1, data.length - 1)];
    const xSpan = xMax - xMin;

    const monoFont = getMonoFont(container);
    const gridColor = resolveCssColor(CHART_TOKENS.gridStroke, container, themeRev);
    const axisColor = resolveCssColor(CHART_TOKENS.axisStroke, container, themeRev);
    const tickColor = resolveCssColor(CHART_TOKENS.axisTick, container, themeRev);
    const lineColor = resolveCssColor(stroke, container, themeRev);
    const areaBaseColor = resolveCssColor(fillColor ?? stroke, container, themeRev);

    const yTicks = showGrid || showYAxis ? computeNiceTicks(yMin, yMax, 4) : [];
    if (showGrid) {
      ctx.save();
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      for (const t of yTicks) {
        const ty = Math.round(valToY(t)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(plot.x, ty);
        ctx.lineTo(plot.x + plot.w, ty);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (showYAxis) {
      ctx.save();
      ctx.fillStyle = tickColor;
      ctx.font = `400 11px ${monoFont}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const t of yTicks) {
        const ty = valToY(t);
        if (ty < plot.y - 4 || ty > plot.y + plot.h + 4) continue;
        ctx.fillText(yTickFormatter ? yTickFormatter(t) : String(t), plot.x - 6, ty);
      }
      ctx.restore();
    }

    if (showXAxis) {
      ctx.save();
      ctx.strokeStyle = axisColor;
      ctx.lineWidth = 1;
      const by = Math.round(plot.y + plot.h) + 0.5;
      ctx.beginPath();
      ctx.moveTo(plot.x, by);
      ctx.lineTo(plot.x + plot.w, by);
      ctx.stroke();
      ctx.restore();
    }

    const pts: Array<{ index: number; x: number; y: number }> = [];
    for (let i = 0; i < data.length; i += 1) {
      const rec = data[i] as Record<string, unknown>;
      const yNum = Number(rec[yKey]);
      if (!Number.isFinite(yNum)) continue;
      let cx: number;
      if (data.length === 1 || (xType === 'number' && xSpan === 0)) {
        cx = plot.x + plot.w / 2;
      } else if (xType === 'number') {
        const xNum = Number(rec[xKey]);
        cx = plot.x + ((xNum - xMin) / xSpan) * plot.w;
      } else {
        cx = plot.x + (i / (data.length - 1)) * plot.w;
      }
      pts.push({ index: i, x: cx, y: valToY(yNum) });
    }

    hitPointsRef.current = {
      points: pts.map((p) => ({ index: p.index, cx: p.x, cy: p.y })),
      plotLeft: plot.x,
      plotRight: plot.x + plot.w,
    };

    if (pts.length >= 2) {
      const baseLineY = plot.y + plot.h;
      ctx.save();
      ctx.beginPath();
      drawMonotonePath(ctx, pts);
      ctx.lineTo(pts[pts.length - 1].x, baseLineY);
      ctx.lineTo(pts[0].x, baseLineY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, plot.y, 0, baseLineY);
      grad.addColorStop(0, toRgba(areaBaseColor, 0.16));
      grad.addColorStop(1, toRgba(areaBaseColor, 0));
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      drawMonotonePath(ctx, pts);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    } else if (pts.length === 1) {
      ctx.save();
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (referenceLines.length > 0) {
      drawReferenceLines(
        ctx,
        referenceLines,
        plot,
        (val) => {
          if (xType === 'number') {
            if (xSpan === 0) return plot.x + plot.w / 2;
            return plot.x + ((Number(val) - xMin) / xSpan) * plot.w;
          }
          const idx = data.findIndex((r) => String((r as Record<string, unknown>)[xKey]) === String(val));
          return idx >= 0 && pts[idx] ? pts[idx].x : null;
        },
        (val) => valToY(Number(val)),
        container,
        themeRev,
        monoFont,
      );
    }

    // Hover crosshair & active dot
    const activeIdx = hoveredIdxRef.current;
    if (activeIdx !== null) {
      const activePt = pts.find((p) => p.index === activeIdx);
      if (activePt) {
        ctx.save();
        ctx.strokeStyle = axisColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.round(activePt.x) + 0.5, plot.y);
        ctx.lineTo(Math.round(activePt.x) + 0.5, plot.y + plot.h);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = lineColor;
        ctx.beginPath();
        ctx.arc(activePt.x, activePt.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // X-axis ticks
    if (showXAxis && pts.length > 0) {
      ctx.save();
      ctx.fillStyle = tickColor;
      ctx.font = `400 11px ${monoFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let lastRight = -Infinity;
      const minGap = 24;

      if (xType === 'number' && xSpan > 0) {
        const xTicks = computeNiceTicks(xMin, xMax, 5);
        for (const tv of xTicks) {
          const cx = plot.x + ((tv - xMin) / xSpan) * plot.w;
          const label = xTickFormatter ? xTickFormatter(tv) : String(tv);
          const tw = ctx.measureText(label).width;
          const clampedX = Math.min(Math.max(cx, plot.x + tw / 2), plot.x + plot.w - tw / 2);
          if (clampedX - tw / 2 >= lastRight + minGap) {
            ctx.fillText(label, clampedX, plot.y + plot.h + 6);
            lastRight = clampedX + tw / 2;
          }
        }
      } else {
        for (const p of pts) {
          const raw = (data[p.index] as Record<string, unknown>)[xKey];
          const label = xTickFormatter ? xTickFormatter(raw as string | number) : String(raw ?? '');
          if (!label) continue;
          const tw = ctx.measureText(label).width;
          const clampedX = Math.min(Math.max(p.x, plot.x + tw / 2), plot.x + plot.w - tw / 2);
          if (clampedX - tw / 2 >= lastRight + minGap) {
            ctx.fillText(label, clampedX, plot.y + plot.h + 6);
            lastRight = clampedX + tw / 2;
          }
        }
      }
      ctx.restore();
    }
  }, [
    data,
    fillColor,
    height,
    referenceLines,
    showGrid,
    showXAxis,
    showYAxis,
    stroke,
    strokeWidth,
    themeRev,
    xKey,
    xTickFormatter,
    xType,
    yKey,
    yTickFormatter,
  ]);

  const rafRef = useRef<number | null>(null);
  const scheduleDraw = useCallback(() => {
    if (typeof requestAnimationFrame === 'undefined') return;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleDraw());
      ro.observe(container);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleDraw);
    }

    return () => {
      ro?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', scheduleDraw);
      }
      if (rafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleDraw]);

  const { hoveredIdx, tooltipAnchor, canvasHandlers } = useChartInteraction({
    containerRef,
    hoveredIdxRef,
    data,
    hasTooltip: Boolean(renderTooltip),
    scheduleDraw,
    hitTest: (px, py, { isTouchDrag }) => {
      const { points, plotLeft, plotRight } = hitPointsRef.current;
      const hit = hitTestAreaIndex(px, points, plotLeft, plotRight, isTouchDrag);
      if (hit === null) return null;
      const pt = points.find((p) => p.index === hit);
      return {
        index: hit,
        anchorX: pt?.cx ?? px,
        anchorY: pt?.cy ?? py,
      };
    },
  });

  return (
    <div style={{ width: '100%', height }}>
      <div
        ref={containerRef}
        className="st-chart-box"
        style={{ height }}
        role="img"
        aria-label={ariaLabel}
      >
        <canvas
          ref={canvasRef}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            touchAction: 'pan-y',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            WebkitTouchCallout: 'none',
          }}
          {...canvasHandlers}
        />
      </div>

      {renderTooltip && hoveredIdx !== null && data[hoveredIdx] && (
        <ChartPortalTooltip anchor={tooltipAnchor}>
          {renderTooltip(data[hoveredIdx], hoveredIdx)}
        </ChartPortalTooltip>
      )}
    </div>
  );
}

// ============================================================================
// 3. StudioScatterChart
// ============================================================================

export function StudioScatterChart<T extends object>({
  data,
  height,
  xKey,
  yKey,
  xDomain,
  yDomain,
  allowXDecimals = true,
  getPointColor,
  getPointRadius,
  xTickFormatter,
  yTickFormatter,
  referenceLines = [],
  onPointClick,
  renderTooltip,
  ariaLabel,
}: StudioScatterChartProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRev = useThemeRevision();

  const hoveredIdxRef = useRef<number | null>(null);

  const hitPointsRef = useRef<ScatterHitPoint[]>([]);

  const draw = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const { w, h, ctx } = syncCanvasBuffer(canvas, container, height);
    if (!ctx || w <= 0 || h <= 0) return;

    const hasTopLabel = referenceLines.some((r) => r.labelPosition === 'top');
    const pad: PlotPadding = {
      l: 48,
      r: 14,
      t: hasTopLabel ? 18 : 12,
      b: 24,
    };
    const plot = {
      x: pad.l,
      y: pad.t,
      w: Math.max(1, w - pad.l - pad.r),
      h: Math.max(1, h - pad.t - pad.b),
    };

    const xVals: number[] = [];
    const yVals: number[] = [];
    for (const row of data) {
      const rec = row as Record<string, unknown>;
      const xv = Number(rec[xKey]);
      const yv = Number(rec[yKey]);
      if (Number.isFinite(xv) && Number.isFinite(yv)) {
        xVals.push(xv);
        yVals.push(yv);
      }
    }

    const extX = referenceLines
      .filter((r) => r.axis === 'x' && r.extendDomain)
      .map((r) => Number(r.value))
      .filter((v) => Number.isFinite(v));
    const extY = referenceLines
      .filter((r) => r.axis === 'y' && r.extendDomain)
      .map((r) => Number(r.value))
      .filter((v) => Number.isFinite(v));

    const [xMin, xMax] = computeNumericDomain(xVals, {
      explicitDomain: xDomain,
      extendValues: extX,
    });
    const [yMin, yMax] = computeNumericDomain(yVals, {
      explicitDomain: yDomain,
      extendValues: extY,
      topHeadroomRatio: 0.06,
    });

    const xSpan = xMax - xMin || 1;
    const ySpan = yMax - yMin || 1;
    const valToX = (v: number) => plot.x + ((v - xMin) / xSpan) * plot.w;
    const valToY = (v: number) => plot.y + plot.h - ((v - yMin) / ySpan) * plot.h;

    const monoFont = getMonoFont(container);
    const gridColor = resolveCssColor(CHART_TOKENS.gridStroke, container, themeRev);
    const axisColor = resolveCssColor(CHART_TOKENS.axisStroke, container, themeRev);
    const tickColor = resolveCssColor(CHART_TOKENS.axisTick, container, themeRev);

    const xTicks = computeNiceTicks(xMin, xMax, 5, allowXDecimals);
    const yTicks = computeNiceTicks(yMin, yMax, 5);

    // Full Cartesian grid (horizontal + vertical)
    ctx.save();
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (const tyVal of yTicks) {
      const ty = Math.round(valToY(tyVal)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(plot.x, ty);
      ctx.lineTo(plot.x + plot.w, ty);
      ctx.stroke();
    }
    for (const txVal of xTicks) {
      const tx = Math.round(valToX(txVal)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(tx, plot.y);
      ctx.lineTo(tx, plot.y + plot.h);
      ctx.stroke();
    }
    ctx.restore();

    // Axes lines & ticks
    ctx.save();
    ctx.strokeStyle = axisColor;
    ctx.lineWidth = 1;
    const by = Math.round(plot.y + plot.h) + 0.5;
    ctx.beginPath();
    ctx.moveTo(plot.x, by);
    ctx.lineTo(plot.x + plot.w, by);
    ctx.stroke();

    ctx.fillStyle = tickColor;
    ctx.font = `400 11px ${monoFont}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tv of yTicks) {
      const ty = valToY(tv);
      if (ty < plot.y - 4 || ty > plot.y + plot.h + 4) continue;
      ctx.fillText(yTickFormatter ? yTickFormatter(tv) : String(tv), plot.x - 6, ty);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let lastRight = -Infinity;
    for (const tv of xTicks) {
      const label = xTickFormatter ? xTickFormatter(tv) : String(tv);
      if (!label) continue;
      const cx = valToX(tv);
      const tw = ctx.measureText(label).width;
      const clampedX = Math.min(Math.max(cx, plot.x + tw / 2), plot.x + plot.w - tw / 2);
      if (clampedX - tw / 2 >= lastRight + 14) {
        ctx.fillText(label, clampedX, plot.y + plot.h + 6);
        lastRight = clampedX + tw / 2;
      }
    }
    ctx.restore();

    // Reference lines
    if (referenceLines.length > 0) {
      drawReferenceLines(
        ctx,
        referenceLines,
        plot,
        (val) => valToX(Number(val)),
        (val) => valToY(Number(val)),
        container,
        themeRev,
        monoFont,
      );
    }

    // Hover crosshair
    const hitPts: ScatterHitPoint[] = [];
    for (let i = 0; i < data.length; i += 1) {
      const rec = data[i] as Record<string, unknown>;
      const xv = Number(rec[xKey]);
      const yv = Number(rec[yKey]);
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
      hitPts.push({ index: i, cx: valToX(xv), cy: valToY(yv) });
    }
    hitPointsRef.current = hitPts;

    const activeIdx = hoveredIdxRef.current;
    if (activeIdx !== null) {
      const activePt = hitPts.find((p) => p.index === activeIdx);
      if (activePt) {
        ctx.save();
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.round(activePt.cx) + 0.5, plot.y);
        ctx.lineTo(Math.round(activePt.cx) + 0.5, plot.y + plot.h);
        ctx.moveTo(plot.x, Math.round(activePt.cy) + 0.5);
        ctx.lineTo(plot.x + plot.w, Math.round(activePt.cy) + 0.5);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Points
    for (const pt of hitPts) {
      const row = data[pt.index];
      const baseR = getPointRadius ? getPointRadius(row) : 5;
      const isActive = pt.index === activeIdx;
      const r = isActive ? baseR + 2 : baseR;
      const rawColor = getPointColor ? getPointColor(row) : 'var(--color-info)';
      const color = resolveCssColor(rawColor, container, themeRev);

      ctx.save();
      ctx.fillStyle = color;
      ctx.globalAlpha = isActive ? 1 : 0.88;
      ctx.beginPath();
      ctx.arc(pt.cx, pt.cy, r, 0, Math.PI * 2);
      ctx.fill();
      if (isActive) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = resolveCssColor(CHART_TOKENS.primaryStroke, container, themeRev);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [
    allowXDecimals,
    data,
    getPointColor,
    getPointRadius,
    height,
    referenceLines,
    themeRev,
    xDomain,
    xKey,
    xTickFormatter,
    yDomain,
    yKey,
    yTickFormatter,
  ]);

  const rafRef = useRef<number | null>(null);
  const scheduleDraw = useCallback(() => {
    if (typeof requestAnimationFrame === 'undefined') return;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleDraw());
      ro.observe(container);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleDraw);
    }

    return () => {
      ro?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', scheduleDraw);
      }
      if (rafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleDraw]);

  const { hoveredIdx, tooltipAnchor, canvasHandlers } = useChartInteraction({
    containerRef,
    hoveredIdxRef,
    data,
    hasTooltip: Boolean(renderTooltip),
    onItemClick: onPointClick ? (row) => onPointClick(row) : undefined,
    scheduleDraw,
    hitTest: (px, py, { isTouch }) => {
      const hit = hitTestScatterPoint(px, py, hitPointsRef.current, isTouch ? 28 : 18);
      if (hit === null) return null;
      const pt = hitPointsRef.current.find((p) => p.index === hit);
      return {
        index: hit,
        anchorX: pt?.cx ?? px,
        anchorY: pt?.cy ?? py,
      };
    },
  });

  return (
    <div style={{ width: '100%', height }}>
      <div
        ref={containerRef}
        className="st-chart-box"
        style={{ height }}
        role="img"
        aria-label={ariaLabel}
      >
        <canvas
          ref={canvasRef}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            touchAction: 'pan-y',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            WebkitTouchCallout: 'none',
            cursor: onPointClick && hoveredIdx !== null ? 'pointer' : onPointClick ? 'crosshair' : 'default',
          }}
          {...canvasHandlers}
        />
      </div>

      {renderTooltip && hoveredIdx !== null && data[hoveredIdx] && (
        <ChartPortalTooltip anchor={tooltipAnchor}>
          {renderTooltip(data[hoveredIdx])}
        </ChartPortalTooltip>
      )}
    </div>
  );
}
