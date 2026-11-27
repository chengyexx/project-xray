import crypto from 'node:crypto';

const translationCache = new Map();

function makeCacheKey(moduleChange, model) {
  const payload = JSON.stringify({
    moduleId: moduleChange.moduleId,
    status: moduleChange.status,
    fileChanges: moduleChange.fileChanges,
    entitiesDelta: moduleChange.entitiesDelta,
    upstream: moduleChange.upstreamModules,
    model,
  });
  return crypto.createHash('sha1').update(payload).digest('hex');
}

/**
 * Optionally refine a module's static Before/After summary using an OpenAI-compatible LLM endpoint.
 * Falls back cleanly with an explanatory error if not configured or unreachable.
 */
export async function translateModuleChange(moduleChange, config = {}) {
  const apiKey = (config.apiKey || process.env.OPENAI_API_KEY || '').trim();
  const baseUrl = (config.baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = (config.model || process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();

  if (!apiKey) {
    throw new Error('未配置 API Key（当前已自动使用本地静态引擎生成的白话对比）。');
  }

  const cacheKey = makeCacheKey(moduleChange, model);
  if (translationCache.has(cacheKey)) {
    return { ...translationCache.get(cacheKey), cached: true };
  }

  const promptPayload = {
    moduleName: moduleChange.moduleName,
    changeType: moduleChange.status,
    changedFiles: moduleChange.fileChanges,
    addedEntities: (moduleChange.entitiesDelta?.added || []).map((e) => ({ name: e.name, kind: e.kind, params: e.params })),
    modifiedEntities: (moduleChange.entitiesDelta?.modified || []).map((e) => ({
      name: e.name,
      kind: e.kind,
      beforeParams: e.beforeParams,
      afterParams: e.afterParams,
    })),
    removedEntities: (moduleChange.entitiesDelta?.removed || []).map((e) => ({ name: e.name, kind: e.kind })),
    upstreamModulesImpacted: (moduleChange.upstreamModules || []).map((u) => u.name),
    staticBefore: moduleChange.beforeSummary,
    staticAfter: moduleChange.afterSummary,
  };

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            '你是一位擅长给非技术/少看代码的开发者的“架构翻译官”。请根据提供的模块静态变化事实，输出严格 JSON：{"beforeSummary":"用1-2句大白话描述改前这个模块承担什么能力","afterSummary":"用1-2句大白话描述改后变成了什么样、多了什么新能力","impactSummary":"说明会影响哪些关联模块、用户需要注意什么","checkTip":"给小白的一条具体自测建议"}。不要出现代码行号或底层语法术语。',
        },
        {
          role: 'user',
          content: JSON.stringify(promptPayload),
        },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`AI 服务返回错误 (${resp.status}): ${errText.slice(0, 180)}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('AI 服务未返回有效内容');

  const parsed = JSON.parse(content);
  const result = {
    beforeSummary: parsed.beforeSummary || moduleChange.beforeSummary,
    afterSummary: parsed.afterSummary || moduleChange.afterSummary,
    impactSummary: parsed.impactSummary || moduleChange.impactSummary,
    checkTip: parsed.checkTip || '',
    aiEnhanced: true,
    model,
    cached: false,
  };

  translationCache.set(cacheKey, result);
  return result;
}
