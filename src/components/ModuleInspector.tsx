import { useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  Code2,
  GitCompare,
  Layers,
  Route,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AiConfig,
  ModuleChangeDetail,
  ModuleStatus,
  SkeletonEdge,
  SkeletonModule,
} from '../types';

interface ModuleInspectorProps {
  module: SkeletonModule | null;
  status: ModuleStatus;
  change: ModuleChangeDetail | null;
  edges: SkeletonEdge[];
  allModules: SkeletonModule[];
  repoRoot: string;
  aiConfig: AiConfig;
  onSelectModule: (id: string) => void;
  onTranslateSuccess: (moduleId: string, patch: Partial<ModuleChangeDetail>) => void;
  onClose: () => void;
}

type InspectorTab = 'diff' | 'impact' | 'files';
type PerspectiveMode = 'business' | 'technical';

const RISK_BADGE: Record<'low' | 'medium' | 'high', { label: string; cls: string }> = {
  low: { label: '低风险', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  medium: { label: '建议验证', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  high: { label: '高关注', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const KIND_TAG: Record<string, string> = {
  component: '组件',
  hook: 'Hook',
  route: '接口',
  function: '函数',
  class: '类',
  type: '类型',
  const: '配置',
};

export function ModuleInspector({
  module,
  status,
  change,
  edges,
  allModules,
  repoRoot,
  aiConfig,
  onSelectModule,
  onTranslateSuccess,
  onClose,
}: ModuleInspectorProps) {
  const [subTab, setSubTab] = useState<InspectorTab>('diff');
  const [perspective, setPerspective] = useState<PerspectiveMode>('business');
  const [previewFile, setPreviewFile] = useState<{ path: string; content: string; truncated: boolean } | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateNotice, setTranslateNotice] = useState<string | null>(null);

  if (!module) return null;

  const modMap = new Map(allModules.map((m) => [m.id, m]));
  const downstream = edges
    .filter((e) => e.source === module.id)
    .map((e) => ({ id: e.target, name: modMap.get(e.target)?.name || e.target, weight: e.weight }));
  const upstream = edges
    .filter((e) => e.target === module.id)
    .map((e) => ({ id: e.source, name: modMap.get(e.source)?.name || e.source, weight: e.weight }));

  async function handlePerspectiveSwitch(next: PerspectiveMode) {
    setPerspective(next);
    setTranslateNotice(null);
    if (next === 'business' && change && !change.aiEnhanced && aiConfig.apiKey) {
      setTranslating(true);
      try {
        const resp = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ moduleChange: change, config: aiConfig }),
        });
        const data = await resp.json();
        if (resp.ok) onTranslateSuccess(module!.id, data);
        else setTranslateNotice(data.error || 'AI 润色失败，已回退本地解析');
      } catch {
        setTranslateNotice('AI 接口暂不可达，已展示本地解析结果');
      } finally {
        setTranslating(false);
      }
    }
  }

  async function handleOpenFile(filePath: string) {
    if (repoRoot.startsWith('demo://')) {
      setPreviewFile({
        path: filePath,
        content: `// 演示项目文件：${filePath}\n// 扫描本地真实项目时，点击任意文件即可在此查看精简源码片段。`,
        truncated: false,
      });
      return;
    }
    try {
      const resp = await fetch('/api/file-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoPath: repoRoot, filePath }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setPreviewFile({ path: data.filePath, content: data.content, truncated: data.truncated });
      }
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* Drawer Header */}
      <div className="border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-bold text-slate-900">{module.name}</h2>
              {change && (
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${RISK_BADGE[change.riskLevel].cls}`}>
                  {RISK_BADGE[change.riskLevel].label}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              {module.subtitle} · {module.fileCount} 个文件 · ↑{module.inDegree} ↓{module.outDegree}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            title="收起详情面板"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-tabs + Perspective Switcher */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
            <button
              onClick={() => setSubTab('diff')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                subTab === 'diff' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitCompare className="h-3 w-3 shrink-0" />
              对比
            </button>
            <button
              onClick={() => setSubTab('impact')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                subTab === 'impact' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Route className="h-3 w-3 shrink-0" />
              链路
            </button>
            <button
              onClick={() => setSubTab('files')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                subTab === 'files' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-3 w-3 shrink-0" />
              文件
            </button>
          </div>

          {/* Perspective Segmented Control */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-semibold">
            <button
              onClick={() => handlePerspectiveSwitch('business')}
              className={`whitespace-nowrap rounded-md px-2 py-0.5 transition ${
                perspective === 'business' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500'
              }`}
            >
              业务
            </button>
            <button
              onClick={() => handlePerspectiveSwitch('technical')}
              className={`whitespace-nowrap rounded-md px-2 py-0.5 transition ${
                perspective === 'technical' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
              }`}
            >
              技术
            </button>
          </div>
        </div>
      </div>

      {/* Single Scrollable Drawer Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {translating && (
          <div className="flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
            <Sparkles className="h-3.5 w-3.5 animate-spin" /> 正在按业务视角生成摘要...
          </div>
        )}
        {translateNotice && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">{translateNotice}</div>
        )}

        {/* TAB 1: Diff / Role Overview */}
        {subTab === 'diff' && (
          <>
            {change ? (
              <div className="space-y-3">
                {perspective === 'business' ? (
                  <>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">改动前 · BEFORE</div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">{change.beforeSummary}</p>
                    </div>

                    <div className="flex justify-center -my-1">
                      <ArrowRight className="h-3.5 w-3.5 rotate-90 text-slate-400" />
                    </div>

                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">改动后 · AFTER</span>
                        {change.aiEnhanced && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700">
                            <Sparkles className="h-3 w-3" /> AI 增强
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-900">{change.afterSummary}</p>
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                    <div className="font-bold text-slate-800">静态符号实体 Diff</div>
                    {change.entitiesDelta.added.map((e, i) => (
                      <div key={`a-${i}`} className="font-mono text-[11px] text-emerald-700">
                        + {e.kind} {e.name}({(e.params || []).join(', ')})
                      </div>
                    ))}
                    {change.entitiesDelta.modified.map((e, i) => (
                      <div key={`m-${i}`} className="font-mono text-[11px] text-amber-700">
                        ~ {e.kind} {e.name}({(e.beforeParams || []).join(', ')}) → ({(e.afterParams || []).join(', ')})
                      </div>
                    ))}
                    {change.entitiesDelta.removed.map((e, i) => (
                      <div key={`r-${i}`} className="font-mono text-[11px] text-rose-700">
                        - {e.kind} {e.name}
                      </div>
                    ))}
                    {!change.entitiesDelta.added.length &&
                      !change.entitiesDelta.modified.length &&
                      !change.entitiesDelta.removed.length && (
                        <div className="text-slate-500">仅文件内部实现语句调整，对外签名未变。</div>
                      )}
                  </div>
                )}

                {/* Compact Diff Bullets */}
                {change.bullets.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="text-[11px] font-bold text-slate-700">能力变化清单</div>
                    <ul className="mt-2 space-y-1.5">
                      {change.bullets.map((b, i) => {
                        const prefix =
                          b.type === 'added' || b.type === 'edge-added'
                            ? { sym: '+', cls: 'text-emerald-600 bg-emerald-50' }
                            : b.type === 'removed' || b.type === 'edge-removed'
                            ? { sym: '-', cls: 'text-rose-600 bg-rose-50' }
                            : { sym: '~', cls: 'text-amber-600 bg-amber-50' };
                        return (
                          <li key={i} className="flex items-start gap-2 text-xs text-slate-700">
                            <span className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold ${prefix.cls}`}>
                              {prefix.sym}
                            </span>
                            <span>{b.text}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Layers className="h-3.5 w-3.5 text-slate-500" />
                    <span>{status === 'impacted' ? '下游变化波及此模块' : '模块职责说明'}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {perspective === 'business' ? module.description : module.roleSummary}
                  </p>
                </div>

                {module.entities.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="text-[11px] font-bold text-slate-700">对外提供的核心能力（{module.entities.length}）</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {module.entities.slice(0, 16).map((ent, idx) => (
                        <span
                          key={`${ent.name}-${idx}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                        >
                          <span className="text-[10px] text-slate-400">{KIND_TAG[ent.kind] || ent.kind}</span>
                          <span className={perspective === 'technical' ? 'font-mono font-semibold' : 'font-medium'}>
                            {ent.name}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* TAB 2: Breadcrumb Impact Chain */}
        {subTab === 'impact' && (
          <div className="space-y-4">
            {/* Horizontal Visual Breadcrumb Flow */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <div className="text-[11px] font-bold text-slate-700">调用与波及流向（点击节点跳转）</div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {upstream.length > 0 ? (
                  upstream.map((u) => (
                    <button
                      key={u.id}
                      onClick={() => onSelectModule(u.id)}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      {u.name}
                    </button>
                  ))
                ) : (
                  <span className="rounded-lg border border-dashed border-slate-300 px-2 py-1 text-[11px] text-slate-400">
                    顶层入口
                  </span>
                )}

                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white">
                  {module.name}
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />

                {downstream.length > 0 ? (
                  downstream.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => onSelectModule(d.id)}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                    >
                      {d.name}
                    </button>
                  ))
                ) : (
                  <span className="rounded-lg border border-dashed border-slate-300 px-2 py-1 text-[11px] text-slate-400">
                    底层叶子
                  </span>
                )}
              </div>
            </div>

            {change && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5">
                <div className="text-[11px] font-bold text-indigo-900">影响评估</div>
                <p className="mt-1 text-xs leading-relaxed text-indigo-950/80">{change.impactSummary}</p>
                {change.checkTip && (
                  <p className="mt-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-xs font-medium text-indigo-900">
                    自测建议：{change.checkTip}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: File Drill-down */}
        {subTab === 'files' && (
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-700">模块内部文件（点击可预览片段）</div>
            <div className="space-y-1">
              {module.files.map((f) => {
                const fc = change?.fileChanges.find((c) => c.path === f);
                return (
                  <button
                    key={f}
                    onClick={() => handleOpenFile(f)}
                    className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left font-mono text-[11px] transition ${
                      previewFile?.path === f
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{f}</span>
                    {fc && (
                      <span className="ml-2 shrink-0 rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-800">
                        {fc.status} ({fc.beforeLines}→{fc.afterLines}行)
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {previewFile && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-900 p-3 text-slate-100">
                <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="truncate font-mono">{previewFile.path}</span>
                  <button onClick={() => setPreviewFile(null)} className="hover:text-white">
                    关闭
                  </button>
                </div>
                <pre className="max-h-64 overflow-auto font-mono text-[11px] leading-relaxed">
                  {previewFile.content}
                </pre>
                {previewFile.truncated && (
                  <div className="mt-1 text-[10px] text-slate-400">仅展示前 140 行以控制阅读负担。</div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
