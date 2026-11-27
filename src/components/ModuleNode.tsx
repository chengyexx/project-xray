import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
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
import type { ModuleStatus, SkeletonModule } from '../types';

export interface ModuleNodeData extends Record<string, unknown> {
  module: SkeletonModule;
  status: ModuleStatus;
  selected: boolean;
  dimmed: boolean;
  changedFilesCount: number;
}

export type ModuleFlowNode = Node<ModuleNodeData, 'moduleCard'>;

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

const ACCENT_STRIP: Record<ModuleStatus, string> = {
  added: 'bg-emerald-500',
  modified: 'bg-amber-500',
  deleted: 'bg-rose-500',
  impacted: 'bg-indigo-400',
  unchanged: 'bg-slate-200',
};

const DOT_LABEL: Record<ModuleStatus, { dot: string; text: string; label: string } | null> = {
  added: { dot: 'bg-emerald-500', text: 'text-emerald-700', label: '新增' },
  modified: { dot: 'bg-amber-500', text: 'text-amber-700', label: '修改' },
  deleted: { dot: 'bg-rose-500', text: 'text-rose-700', label: '移除' },
  impacted: { dot: 'bg-indigo-500', text: 'text-indigo-700', label: '波及' },
  unchanged: null,
};

export function ModuleNode({ data }: NodeProps<ModuleFlowNode>) {
  const { module, status, selected, dimmed, changedFilesCount } = data;
  const Icon = CATEGORY_ICON[module.category] || FileCode2;
  const dotMeta = DOT_LABEL[status];

  return (
    <div
      className={`relative w-[228px] overflow-hidden rounded-xl border bg-white shadow-xs transition-all duration-150 ${
        selected
          ? 'border-slate-900 shadow-md ring-2 ring-slate-900/10'
          : status === 'impacted'
          ? 'border-indigo-200 bg-indigo-50/30'
          : 'border-slate-200 hover:border-slate-300'
      } ${dimmed ? 'opacity-25' : 'opacity-100'}`}
    >
      <div className={`absolute inset-y-0 left-0 w-[3px] ${ACCENT_STRIP[status]}`} />
      <Handle type="target" position={Position.Top} className="!h-2 !w-2 !bg-slate-400 !border !border-white" />

      <div className="pl-3.5 pr-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="truncate text-xs font-bold text-slate-900">{module.name}</span>
          </div>
          {dotMeta && (
            <span className={`inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold ${dotMeta.text}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${dotMeta.dot}`} />
              {dotMeta.label}
            </span>
          )}
        </div>

        <div className="mt-0.5 truncate pl-5 text-[10px] text-slate-400">{module.subtitle}</div>

        <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
          <span className="font-mono">
            ↑{module.inDegree} ↓{module.outDegree} · {module.fileCount} 文件
          </span>
          {changedFilesCount > 0 && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-semibold text-amber-800">
              ~{changedFilesCount}
            </span>
          )}
        </div>
      </div>

      <Handle type="source" position={Position.Bottom} className="!h-2 !w-2 !bg-slate-400 !border !border-white" />
    </div>
  );
}
