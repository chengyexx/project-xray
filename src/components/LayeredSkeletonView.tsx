import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  Boxes,
  Database,
  FileCode2,
  FlaskConical,
  Layers,
  LayoutDashboard,
  Server,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { ModuleChangeDetail, ModuleStatus, SkeletonEdge, SkeletonModule } from '../types';

interface LayeredSkeletonViewProps {
  modules: SkeletonModule[];
  edges: SkeletonEdge[];
  statusById: Map<string, ModuleStatus>;
  changedModules: Record<string, ModuleChangeDetail>;
  selectedId: string | null;
  focusChangedOnly: boolean;
  onSelect: (id: string | null) => void;
}

interface ComputedPath {
  id: string;
  source: string;
  target: string;
  d: string;
  midX: number;
  midY: number;
  kind: 'upstream' | 'downstream' | 'changed' | 'ambient';
  weight: number;
}

const CATEGORY_ICON: Record<string, typeof Boxes> = {
  entry: Layers,
  ui: LayoutDashboard,
  logic: Sparkles,
  data: Database,
  backend: Server,
  infra: Wrench,
  test: FlaskConical,
  feature: Boxes,
};

const LAYER_GROUPS = [
  {
    key: 'presentation',
    title: '表现与交互层',
    hint: '入口 · 页面 · 组件',
    categories: new Set(['entry', 'ui']),
  },
  {
    key: 'business',
    title: '逻辑与业务层',
    hint: '状态 · Hooks · 业务模块',
    categories: new Set(['logic', 'feature']),
  },
  {
    key: 'foundation',
    title: '服务与数据底座',
    hint: '接口 · 后端 · 模型 · 工具',
    categories: new Set(['backend', 'data', 'infra']),
  },
  {
    key: 'verification',
    title: '校验层',
    hint: '自动化测试',
    categories: new Set(['test']),
  },
];

// Orthogonal color channels:
// - Change type -> 3px left accent bar + subtle title dot
// - Impacted -> faint indigo tint
// - Selected -> dark slate border + elevated shadow
const ACCENT_STRIP: Record<ModuleStatus, string> = {
  added: 'bg-emerald-500',
  modified: 'bg-amber-500',
  deleted: 'bg-rose-500',
  impacted: 'bg-indigo-400',
  unchanged: 'bg-slate-200',
};

const STATUS_DOT: Record<ModuleStatus, { dot: string; text: string; label: string } | null> = {
  added: { dot: 'bg-emerald-500', text: 'text-emerald-700', label: '新增' },
  modified: { dot: 'bg-amber-500', text: 'text-amber-700', label: '修改' },
  deleted: { dot: 'bg-rose-500', text: 'text-rose-700', label: '移除' },
  impacted: { dot: 'bg-indigo-500 animate-pulse', text: 'text-indigo-700', label: '波及' },
  unchanged: null,
};

export function LayeredSkeletonView({
  modules,
  edges,
  statusById,
  changedModules,
  selectedId,
  focusChangedOnly,
  onSelect,
}: LayeredSkeletonViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [svgSize, setSvgSize] = useState({ width: 0, height: 0 });
  const [paths, setPaths] = useState<ComputedPath[]>([]);

  const activeFocusId = hoveredId || selectedId;

  const visibleModules = focusChangedOnly
    ? modules.filter((m) => (statusById.get(m.id) || 'unchanged') !== 'unchanged')
    : modules;
  const visibleSet = new Set(visibleModules.map((m) => m.id));

  const maxFiles = Math.max(1, ...modules.map((m) => m.fileCount));

  // Direct neighbors of activeFocusId (for Focus & Dim)
  const directDownstream = new Set(
    activeFocusId ? edges.filter((e) => e.source === activeFocusId).map((e) => e.target) : []
  );
  const directUpstream = new Set(
    activeFocusId ? edges.filter((e) => e.target === activeFocusId).map((e) => e.source) : []
  );

  const grouped = LAYER_GROUPS.map((layer) => ({
    ...layer,
    items: visibleModules.filter((m) => layer.categories.has(m.category)),
  })).filter((g) => g.items.length > 0);

  const assignedIds = new Set(grouped.flatMap((g) => g.items.map((i) => i.id)));
  const leftovers = visibleModules.filter((m) => !assignedIds.has(m.id));
  if (leftovers.length) {
    grouped.push({
      key: 'other',
      title: '其他模块',
      hint: '独立目录',
      categories: new Set(),
      items: leftovers,
    });
  }

  const recomputePaths = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const cRect = container.getBoundingClientRect();
    const width = container.scrollWidth;
    const height = container.scrollHeight;
    setSvgSize({ width, height });

    const layerIdxByModule = new Map<string, number>();
    grouped.forEach((g, idx) => {
      for (const item of g.items) layerIdxByModule.set(item.id, idx);
    });
    const edgeSet = new Set(edges.map((e) => `${e.source}->${e.target}`));

    const nextPaths: ComputedPath[] = [];
    for (const edge of edges) {
      if (!visibleSet.has(edge.source) || !visibleSet.has(edge.target)) continue;
      const srcEl = cardRefs.current.get(edge.source);
      const tgtEl = cardRefs.current.get(edge.target);
      if (!srcEl || !tgtEl) continue;

      const sRect = srcEl.getBoundingClientRect();
      const tRect = tgtEl.getBoundingClientRect();
      const sLayer = layerIdxByModule.get(edge.source) ?? 0;
      const tLayer = layerIdxByModule.get(edge.target) ?? 0;
      const isMutual = edgeSet.has(`${edge.target}->${edge.source}`);
      const mutualOffset = isMutual ? (edge.source < edge.target ? -12 : 12) : 0;

      const sx = sRect.left - cRect.left + container.scrollLeft + sRect.width / 2 + mutualOffset;
      const syTop = sRect.top - cRect.top + container.scrollTop;
      const syBot = syTop + sRect.height;

      const tx = tRect.left - cRect.left + container.scrollLeft + tRect.width / 2 + mutualOffset;
      const tyTop = tRect.top - cRect.top + container.scrollTop;
      const tyBot = tyTop + tRect.height;

      let x1 = sx;
      let y1 = syBot;
      let x2 = tx;
      let y2 = tyTop;
      let d = '';

      const sameRow = Math.abs(syTop - tyTop) < 28;
      const skipsLayer = Math.abs(sLayer - tLayer) >= 2 && Math.abs(sx - tx) < sRect.width * 0.65;

      if (sameRow) {
        const leftToRight = sx <= tx;
        x1 = leftToRight
          ? sRect.right - cRect.left + container.scrollLeft
          : sRect.left - cRect.left + container.scrollLeft;
        x2 = leftToRight
          ? tRect.left - cRect.left + container.scrollLeft
          : tRect.right - cRect.left + container.scrollLeft;
        y1 = syTop + sRect.height / 2;
        y2 = tyTop + tRect.height / 2;
        const lift = Math.min(44, Math.max(22, Math.abs(x2 - x1) * 0.18));
        d = `M ${x1} ${y1} C ${x1} ${y1 - lift}, ${x2} ${y2 - lift}, ${x2} ${y2}`;
      } else if (skipsLayer) {
        // Route around intermediate cards along the left/right gutter to prevent line-through-card overlap
        const goLeft = sRect.left - cRect.left < 160;
        const sideAnchorS = goLeft
          ? sRect.left - cRect.left + container.scrollLeft
          : sRect.right - cRect.left + container.scrollLeft;
        const sideAnchorT = goLeft
          ? tRect.left - cRect.left + container.scrollLeft
          : tRect.right - cRect.left + container.scrollLeft;
        const gutterOffset = goLeft ? -34 : 34;
        x1 = sideAnchorS;
        y1 = syTop + sRect.height * 0.5;
        x2 = sideAnchorT;
        y2 = tyTop + tRect.height * 0.5;
        d = `M ${x1} ${y1} C ${x1 + gutterOffset} ${y1}, ${x2 + gutterOffset} ${y2}, ${x2} ${y2}`;
      } else if (syTop < tyTop) {
        y1 = syBot;
        y2 = tyTop;
        const dy = Math.max(28, (y2 - y1) * 0.5);
        d = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
      } else {
        y1 = syTop;
        y2 = tyBot;
        const dy = Math.max(28, (y1 - y2) * 0.5);
        d = `M ${x1} ${y1} C ${x1} ${y1 - dy}, ${x2} ${y2 + dy}, ${x2} ${y2}`;
      }

      let kind: ComputedPath['kind'] = 'ambient';
      if (activeFocusId) {
        if (edge.source === activeFocusId) kind = 'downstream';
        else if (edge.target === activeFocusId) kind = 'upstream';
      } else {
        const srcSt = statusById.get(edge.source) || 'unchanged';
        const tgtSt = statusById.get(edge.target) || 'unchanged';
        if (srcSt !== 'unchanged' && tgtSt !== 'unchanged') kind = 'changed';
      }

      nextPaths.push({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        d,
        midX: (x1 + x2) / 2,
        midY: (y1 + y2) / 2,
        kind,
        weight: edge.weight,
      });
    }

    setPaths(nextPaths);
  }, [activeFocusId, edges, statusById, visibleModules.length]);

  useLayoutEffect(() => {
    recomputePaths();
    const container = containerRef.current;
    if (!container) return;

    const ro = new ResizeObserver(() => recomputePaths());
    ro.observe(container);
    window.addEventListener('resize', recomputePaths);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recomputePaths);
    };
  }, [recomputePaths]);

  if (!grouped.length) {
    return (
      <div className="flex h-full items-center justify-center p-10 text-sm text-slate-500">
        当前过滤下没有改动模块，切回「全部架构」即可查看完整分层骨架。
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
      className="relative h-full overflow-x-hidden overflow-y-auto px-5 py-4"
    >
      {/* Dynamic SVG Bezier Dependency Overlay */}
      <svg
        width={svgSize.width}
        height={svgSize.height}
        className="pointer-events-none absolute inset-0 z-20 overflow-visible"
      >
        <defs>
          <marker id="arrow-downstream" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#0284c7" />
          </marker>
          <marker id="arrow-upstream" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#6366f1" />
          </marker>
          <marker id="arrow-changed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#f59e0b" />
          </marker>
        </defs>

        {paths.map((p) => {
          if (activeFocusId && p.kind === 'ambient') {
            return (
              <path
                key={p.id}
                d={p.d}
                fill="none"
                stroke="#cbd5e1"
                strokeWidth={1}
                strokeOpacity={0.12}
              />
            );
          }

          if (!activeFocusId && p.kind === 'ambient') {
            return (
              <path
                key={p.id}
                d={p.d}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={1.1}
                strokeOpacity={0.14}
              />
            );
          }

          const stroke =
            p.kind === 'downstream'
              ? '#0284c7'
              : p.kind === 'upstream'
              ? '#6366f1'
              : '#f59e0b';
          const markerEnd =
            p.kind === 'downstream'
              ? 'url(#arrow-downstream)'
              : p.kind === 'upstream'
              ? 'url(#arrow-upstream)'
              : 'url(#arrow-changed)';

          return (
            <path
              key={p.id}
              d={p.d}
              fill="none"
              stroke={stroke}
              strokeWidth={p.kind === 'changed' ? 1.7 : 2.2}
              strokeOpacity={p.kind === 'changed' ? 0.65 : 0.92}
              strokeDasharray={p.kind === 'upstream' ? '5 4' : undefined}
              markerEnd={markerEnd}
            />
          );
        })}
      </svg>

      {/* Layered Swimlanes */}
      <div className="relative z-10 space-y-3.5">
        {grouped.map((layer, idx) => (
          <section
            key={layer.key}
            className="rounded-xl border border-slate-200/80 bg-white/65 px-4 py-3 backdrop-blur-[1px]"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-400">0{idx + 1}</span>
                <h2 className="text-xs font-bold tracking-wide text-slate-800">{layer.title}</h2>
                <span className="text-[11px] text-slate-400">· {layer.hint}</span>
              </div>
              <span className="text-[11px] text-slate-400">{layer.items.length} 个模块</span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {layer.items.map((mod) => {
                const status = statusById.get(mod.id) || 'unchanged';
                const change = changedModules[mod.id];
                const dotMeta = STATUS_DOT[status];
                const Icon = CATEGORY_ICON[mod.category] || FileCode2;
                const isSelected = mod.id === selectedId;
                const isNeighbor =
                  activeFocusId &&
                  (mod.id === activeFocusId || directDownstream.has(mod.id) || directUpstream.has(mod.id));
                const isDimmed = Boolean(activeFocusId && !isNeighbor);
                const heatPct = Math.max(12, Math.round((mod.fileCount / maxFiles) * 100));

                return (
                  <button
                    key={mod.id}
                    ref={(el) => {
                      if (el) cardRefs.current.set(mod.id, el);
                      else cardRefs.current.delete(mod.id);
                    }}
                    type="button"
                    onMouseEnter={() => setHoveredId(mod.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(isSelected ? null : mod.id);
                    }}
                    title={mod.roleSummary}
                    className={`group relative overflow-hidden rounded-xl border text-left transition-all duration-150 ${
                      isSelected
                        ? 'border-slate-900 bg-white shadow-md ring-2 ring-slate-900/10'
                        : status === 'impacted'
                        ? 'border-indigo-200 bg-indigo-50/35 hover:border-indigo-300'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs'
                    } ${isDimmed ? 'opacity-30' : 'opacity-100'}`}
                  >
                    {/* Left 3px orthogonal change-type accent bar */}
                    <div className={`absolute inset-y-0 left-0 w-[3px] ${ACCENT_STRIP[status]}`} />

                    <div className="pl-3.5 pr-3 py-2.5">
                      {/* Title row */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          <span className="truncate text-[13px] font-bold text-slate-900">{mod.name}</span>
                        </div>

                        {dotMeta && (
                          <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold ${dotMeta.text}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${dotMeta.dot}`} />
                            {dotMeta.label}
                          </span>
                        )}
                      </div>

                      {/* Subtitle (compact path/scope) */}
                      <div className="mt-0.5 truncate pl-5.5 text-[11px] text-slate-400">{mod.subtitle}</div>

                      {/* Fixed dual micro-metrics row */}
                      <div className="mt-2.5 flex items-center justify-between text-[11px]">
                        <div className="flex items-center gap-2 font-mono text-slate-500">
                          <span title="上游调用方 / 下游依赖数">
                            ↑{mod.inDegree} ↓{mod.outDegree}
                          </span>
                          <span className="text-slate-300">|</span>
                          <span className="font-sans">{mod.fileCount} 文件</span>
                        </div>

                        {change ? (
                          <span className="rounded bg-amber-100/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                            {change.status === 'added' ? `+${change.fileChanges.length}` : `~${change.fileChanges.length}`}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            {mod.entities.length > 0 ? `${mod.entities.length} 能力` : '配置'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 2px bottom heat bar representing module weight */}
                    <div className="h-[2px] w-full bg-slate-100">
                      <div
                        className={`h-full transition-all ${
                          change
                            ? change.status === 'added'
                              ? 'bg-emerald-400'
                              : 'bg-amber-400'
                            : 'bg-slate-300'
                        }`}
                        style={{ width: `${heatPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {/* Subtle Bottom Hint */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> 新增
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-500" /> 修改
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-indigo-500" /> 波及
          </span>
          <span>· 悬停或点击积木聚焦上下游依赖（实线=它调用的下游，虚线=调用它的上游）</span>
        </div>
        <span>点击画布空白处可收起详情抽屉</span>
      </div>
    </div>
  );
}
