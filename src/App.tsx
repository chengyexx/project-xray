import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import dagre from '@dagrejs/dagre';
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
} from '@xyflow/react';
import {
  ChevronDown,
  ChevronUp,
  FolderSearch,
  GitBranch,
  Layers,
  Network,
  RefreshCw,
  ScanEye,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { ModuleNode, type ModuleFlowNode } from './components/ModuleNode';
import { ModuleInspector } from './components/ModuleInspector';
import { AiSettingsModal } from './components/AiSettingsModal';
import { LayeredSkeletonView } from './components/LayeredSkeletonView';
import type {
  AiConfig,
  AnalysisResponse,
  ModuleChangeDetail,
  ModuleStatus,
} from './types';

const nodeTypes = { moduleCard: ModuleNode };

const NODE_WIDTH = 228;
const NODE_HEIGHT = 86;

type ViewTab = 'layered' | 'graph';

function layoutGraph(
  modules: AnalysisResponse['skeleton']['modules'],
  edges: AnalysisResponse['skeleton']['edges'],
  statusById: Map<string, ModuleStatus>,
  changedCountById: Map<string, number>,
  selectedId: string | null,
  focusChangedOnly: boolean
): { nodes: ModuleFlowNode[]; flowEdges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', nodesep: 42, ranksep: 72, marginx: 24, marginy: 24 });

  for (const m of modules) {
    g.setNode(m.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const e of edges) {
    g.setEdge(e.source, e.target);
  }
  dagre.layout(g);

  const nodes: ModuleFlowNode[] = modules.map((m) => {
    const pos = g.node(m.id);
    const status = statusById.get(m.id) || 'unchanged';
    const isRelevant = status !== 'unchanged';
    return {
      id: m.id,
      type: 'moduleCard',
      position: {
        x: (pos?.x || 0) - NODE_WIDTH / 2,
        y: (pos?.y || 0) - NODE_HEIGHT / 2,
      },
      data: {
        module: m,
        status,
        selected: m.id === selectedId,
        dimmed: focusChangedOnly && !isRelevant,
        changedFilesCount: changedCountById.get(m.id) || 0,
      },
    };
  });

  const flowEdges: Edge[] = edges.map((e) => {
    const srcStatus = statusById.get(e.source) || 'unchanged';
    const tgtStatus = statusById.get(e.target) || 'unchanged';
    const touchesSelected = selectedId ? e.source === selectedId || e.target === selectedId : false;
    const touchesChange = srcStatus !== 'unchanged' || tgtStatus !== 'unchanged';
    const isDimmed = focusChangedOnly && !touchesChange;

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      animated: touchesSelected,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: touchesSelected ? '#0284c7' : touchesChange ? '#f59e0b' : '#cbd5e1',
      },
      style: {
        stroke: touchesSelected ? '#0284c7' : touchesChange ? '#f59e0b' : '#cbd5e1',
        strokeWidth: touchesSelected ? 2 : 1.2,
        opacity: isDimmed ? 0.1 : touchesSelected ? 1 : 0.35,
      },
    };
  });

  return { nodes, flowEdges };
}

export function App() {
  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [sourcePreset, setSourcePreset] = useState<'demo' | 'self' | 'custom'>('demo');
  const [repoInput, setRepoInput] = useState('');
  const [defaultSelfPath, setDefaultSelfPath] = useState('');
  const [compareMode, setCompareMode] = useState<'working' | 'commit'>('working');
  const [selectedCommit, setSelectedCommit] = useState<string>('HEAD');
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ViewTab>('layered');
  const [focusChangedOnly, setFocusChangedOnly] = useState(false);
  const [bannerExpanded, setBannerExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => {
    try {
      const saved = localStorage.getItem('xray_ai_config');
      if (saved) return JSON.parse(saved);
    } catch {}
    return { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' };
  });

  const loadDemo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/demo');
      const res: AnalysisResponse = await resp.json();
      setData(res);
      setSourcePreset('demo');
      setRepoInput('demo://shop-lite');
      setCompareMode('working');
      setSelectedModuleId(null);
    } catch {
      setError('无法连接本地分析服务，请确认服务已启动');
    } finally {
      setLoading(false);
    }
  }, []);

  const analyzeLocal = useCallback(
    async (
      targetPath: string,
      mode: 'working' | 'commit' = 'working',
      commit = 'HEAD',
      preset: 'self' | 'custom' = 'custom'
    ) => {
      if (!targetPath || targetPath.startsWith('demo://')) {
        await loadDemo();
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ repoPath: targetPath, mode, commit }),
        });
        const json = await resp.json();
        if (!resp.ok) throw new Error(json.error || '分析失败');
        setData(json);
        setSourcePreset(preset);
        setRepoInput(json.skeleton.repoRoot);
        setSelectedModuleId(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : '分析失败');
      } finally {
        setLoading(false);
      }
    },
    [loadDemo]
  );

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => {
        if (h?.defaultPath) setDefaultSelfPath(h.defaultPath);
      })
      .catch(() => {});
    loadDemo();
  }, [loadDemo]);

  useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('connected', () => setLiveConnected(true));
    es.addEventListener('repo-changed', (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        if (data?.skeleton.repoRoot && payload.repoPath === data.skeleton.repoRoot && compareMode === 'working') {
          analyzeLocal(payload.repoPath, 'working', 'HEAD', sourcePreset === 'self' ? 'self' : 'custom');
        }
      } catch {}
    });
    es.onerror = () => setLiveConnected(false);
    return () => es.close();
  }, [analyzeLocal, compareMode, data?.skeleton.repoRoot, sourcePreset]);

  const statusById = useMemo(() => {
    const map = new Map<string, ModuleStatus>();
    if (!data) return map;
    for (const m of data.skeleton.modules) {
      map.set(m.id, 'unchanged');
    }
    for (const [id, ch] of Object.entries(data.changes.changedModules)) {
      map.set(id, ch.status);
    }
    for (const id of data.changes.impactedModuleIds) {
      if (!data.changes.changedModules[id]) {
        map.set(id, 'impacted');
      }
    }
    return map;
  }, [data]);

  const changedCountById = useMemo(() => {
    const map = new Map<string, number>();
    if (!data) return map;
    for (const [id, ch] of Object.entries(data.changes.changedModules)) {
      map.set(id, ch.fileChanges.length);
    }
    return map;
  }, [data]);

  const { nodes, flowEdges } = useMemo(() => {
    if (!data) return { nodes: [], flowEdges: [] };
    return layoutGraph(
      data.skeleton.modules,
      data.skeleton.edges,
      statusById,
      changedCountById,
      selectedModuleId,
      focusChangedOnly
    );
  }, [changedCountById, data, focusChangedOnly, selectedModuleId, statusById]);

  const selectedModule = useMemo(
    () => data?.skeleton.modules.find((m) => m.id === selectedModuleId) || null,
    [data, selectedModuleId]
  );

  const selectedChange: ModuleChangeDetail | null = useMemo(
    () => (selectedModuleId && data ? data.changes.changedModules[selectedModuleId] || null : null),
    [data, selectedModuleId]
  );

  const handleTranslateSuccess = (moduleId: string, patch: Partial<ModuleChangeDetail>) => {
    setData((prev) => {
      if (!prev) return prev;
      const existing = prev.changes.changedModules[moduleId];
      if (!existing) return prev;
      return {
        ...prev,
        changes: {
          ...prev.changes,
          changedModules: {
            ...prev.changes.changedModules,
            [moduleId]: { ...existing, ...patch },
          },
        },
      };
    });
  };

  const handleSaveAiConfig = (next: AiConfig) => {
    setAiConfig(next);
    try {
      localStorage.setItem('xray_ai_config', JSON.stringify(next));
    } catch {}
  };

  const changedModulesList = data ? Object.values(data.changes.changedModules) : [];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-50">
      {/* Slim Single-Row Header */}
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
            <ScanEye className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold text-slate-900">Project X-Ray</span>
          {data && (
            <span className="hidden md:inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {data.skeleton.totalModules} 模块 · {data.skeleton.totalFiles} 文件
            </span>
          )}
        </div>

        {/* Unified Source Switcher + Path Input */}
        <div className="flex flex-1 items-center gap-2 max-w-2xl">
          <div className="flex flex-1 items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 focus-within:border-slate-400 focus-within:bg-white">
            <select
              value={sourcePreset}
              onChange={(e) => {
                const v = e.target.value as 'demo' | 'self' | 'custom';
                if (v === 'demo') {
                  loadDemo();
                } else if (v === 'self' && defaultSelfPath) {
                  setCompareMode('working');
                  analyzeLocal(defaultSelfPath, 'working', 'HEAD', 'self');
                } else {
                  setSourcePreset('custom');
                }
              }}
              className="shrink-0 whitespace-nowrap border-r border-slate-200 bg-slate-100/80 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none"
            >
              <option value="demo">演示项目</option>
              {defaultSelfPath && <option value="self">当前工具自身</option>}
              <option value="custom">本地路径</option>
            </select>

            <FolderSearch className="ml-2 mr-1.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="text"
              value={repoInput}
              onChange={(e) => {
                setSourcePreset('custom');
                setRepoInput(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setCompareMode('working');
                  analyzeLocal(repoInput, 'working', 'HEAD', 'custom');
                }
              }}
              placeholder="粘贴本地 JS/TS 项目路径..."
              className="w-full bg-transparent py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              onClick={() => {
                setCompareMode('working');
                analyzeLocal(repoInput, 'working', 'HEAD', sourcePreset === 'self' ? 'self' : 'custom');
              }}
              disabled={loading}
              className="mr-1 shrink-0 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? '扫描中' : '扫描'}
            </button>
          </div>

          {data && !data.skeleton.repoRoot.startsWith('demo://') && data.changes.gitAvailable && (
            <div className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2">
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <select
                value={compareMode === 'working' ? '__working__' : selectedCommit}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__working__') {
                    setCompareMode('working');
                    analyzeLocal(data.skeleton.repoRoot, 'working', 'HEAD', sourcePreset === 'self' ? 'self' : 'custom');
                  } else {
                    setCompareMode('commit');
                    setSelectedCommit(val);
                    analyzeLocal(data.skeleton.repoRoot, 'commit', val, sourcePreset === 'self' ? 'self' : 'custom');
                  }
                }}
                className="h-7 w-[175px] truncate whitespace-nowrap bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
              >
                <option value="__working__">工作区未提交改动</option>
                {data.commits.map((c) => {
                  const shortSubj = c.subject.length > 22 ? `${c.subject.slice(0, 22)}…` : c.subject;
                  return (
                    <option key={c.hash} value={c.hash} title={`[${c.shortHash}] ${c.subject}`}>
                      [{c.shortHash}] {shortSubj}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>

        {/* Right Compact Controls: View Switcher + Mode Switch + AI Icon */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
            <button
              onClick={() => setActiveTab('layered')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                activeTab === 'layered' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              分层透视
            </button>
            <button
              onClick={() => setActiveTab('graph')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                activeTab === 'graph' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              全景拓扑
            </button>
          </div>

          {changedModulesList.length > 0 && (
            <button
              onClick={() => setFocusChangedOnly(!focusChangedOnly)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                focusChangedOnly
                  ? 'border-amber-400 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {focusChangedOnly ? '仅看改动链路' : '全部架构'}
            </button>
          )}

          <button
            onClick={() => setAiModalOpen(true)}
            title={aiConfig.apiKey ? 'AI 翻译官已配置' : '配置 AI 接口（可选）'}
            className={`relative rounded-lg border p-1.5 transition ${
              aiConfig.apiKey
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            }`}
          >
            <Settings2 className="h-4 w-4" />
            {aiConfig.apiKey && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-indigo-500" />
            )}
          </button>

          <span
            title={liveConnected ? '实时文件监听中' : '离线'}
            className={`h-2 w-2 rounded-full ${liveConnected ? 'bg-emerald-500' : 'bg-slate-300'}`}
          />
        </div>
      </header>

      {/* Error Bar */}
      {error && (
        <div className="flex items-center justify-between border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-xs text-rose-700">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="font-semibold underline">
            忽略
          </button>
        </div>
      )}

      {/* Single-Line Collapsible Diagnostic Strip */}
      {data && (
        <div className="border-b border-slate-200 bg-white/90 px-4 py-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <p className={`text-xs text-slate-700 ${bannerExpanded ? '' : 'truncate'}`}>
                {data.changes.overallSummary}
              </p>
              <button
                onClick={() => setBannerExpanded(!bannerExpanded)}
                className="shrink-0 text-[11px] font-medium text-slate-400 hover:text-slate-700"
                title={bannerExpanded ? '收起摘要' : '展开完整摘要'}
              >
                {bannerExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {changedModulesList.slice(0, 4).map((ch) => (
                <button
                  key={ch.moduleId}
                  onClick={() => setSelectedModuleId(ch.moduleId)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    selectedModuleId === ch.moduleId
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {ch.status === 'added' ? '+ ' : '~ '}
                  {ch.moduleName}
                </button>
              ))}

              {!data.skeleton.repoRoot.startsWith('demo://') && (
                <button
                  onClick={() =>
                    analyzeLocal(
                      data.skeleton.repoRoot,
                      compareMode,
                      selectedCommit,
                      sourcePreset === 'self' ? 'self' : 'custom'
                    )
                  }
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="刷新分析"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace: 100% Canvas when unselected, Slide-out Drawer when selected */}
      <div className="flex flex-1 overflow-hidden">
        <main className="relative flex-1 overflow-hidden bg-slate-50">
          {data && activeTab === 'layered' && (
            <LayeredSkeletonView
              modules={data.skeleton.modules}
              edges={data.skeleton.edges}
              statusById={statusById}
              changedModules={data.changes.changedModules}
              selectedId={selectedModuleId}
              focusChangedOnly={focusChangedOnly}
              onSelect={(id) => setSelectedModuleId(id)}
            />
          )}

          {data && activeTab === 'graph' && (
            <div className="h-full w-full">
              <ReactFlow
                key={`${data.skeleton.repoRoot}-${data.skeleton.totalFiles}`}
                nodes={nodes}
                edges={flowEdges}
                nodeTypes={nodeTypes}
                nodesDraggable={false}
                onNodeClick={(_e, node) =>
                  setSelectedModuleId((prev) => (prev === node.id ? null : node.id))
                }
                onPaneClick={() => setSelectedModuleId(null)}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                minZoom={0.35}
                maxZoom={1.5}
              >
                <Background color="#cbd5e1" gap={20} size={1} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
          )}
        </main>

        {/* On-Demand Slide-Out Inspector Drawer (Hidden when no module is selected!) */}
        {selectedModule && (
          <aside className="w-[380px] max-w-[42vw] shrink-0 border-l border-slate-200 bg-white shadow-lg">
            <ModuleInspector
              module={selectedModule}
              status={statusById.get(selectedModule.id) || 'unchanged'}
              change={selectedChange}
              edges={data?.skeleton.edges || []}
              allModules={data?.skeleton.modules || []}
              repoRoot={data?.skeleton.repoRoot || ''}
              aiConfig={aiConfig}
              onSelectModule={(id) => setSelectedModuleId(id)}
              onTranslateSuccess={handleTranslateSuccess}
              onClose={() => setSelectedModuleId(null)}
            />
          </aside>
        )}
      </div>

      <AiSettingsModal
        open={aiModalOpen}
        config={aiConfig}
        onClose={() => setAiModalOpen(false)}
        onSave={handleSaveAiConfig}
      />
    </div>
  );
}
export default App;
