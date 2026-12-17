// One chat() call for the model APIs the built-in loop supports. Messages and tools use the OpenAI chat shape
// everywhere; the Anthropic Messages API is converted to and from it here.
//
// providers: openai, openrouter, gemini (Google's OpenAI-compatible endpoint), ollama (local), anthropic,
//            and "openai-compatible" with any baseUrl.

const BASES = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  ollama: 'http://127.0.0.1:11434/v1',
  anthropic: 'https://api.anthropic.com/v1',
};
const PROVIDERS = Object.freeze([...Object.keys(BASES), 'openai-compatible']);

class ModelError extends Error { constructor(m, { status = 0, retryable = false } = {}) { super(m); this.status = status; this.retryable = retryable; } }

/**
 * @param {{ provider, model, key, baseUrl, messages, tools, signal, maxTokens }} o
 *   messages: [{ role: 'system'|'user'|'assistant'|'tool', content, tool_calls?, tool_call_id? }]
 *   tools:    [{ name, description, inputSchema }]
 * @returns {Promise<{ text, toolCalls: [{ id, name, args }], usage: { inputTokens, outputTokens } }>}
 */
async function chat(o) {
  if (!PROVIDERS.includes(o.provider)) throw new ModelError(`unknown provider "${o.provider}"; use one of ${PROVIDERS.join(', ')}`);
  if (!o.model) throw new ModelError(`no model chosen for ${o.provider}`);
  return o.provider === 'anthropic' ? anthropic(o) : openai(o);
}

async function post(url, headers, body, signal, label) {
  let res;
  try { res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new ModelError(`${label} isn't reachable (${e.cause?.code || e.message})`, { retryable: true }); }
  const text = await res.text();
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? ' Check the API key.' : res.status === 429 ? ' Rate limited; try again shortly.' : '';
    throw new ModelError(`${label} answered ${res.status}.${hint} ${text.slice(0, 200)}`.trim(), { status: res.status, retryable: res.status === 429 || res.status >= 500 });
  }
  try { return JSON.parse(text); } catch { throw new ModelError(`${label} sent something that isn't JSON`); }
}

async function openai(o) {
  const base = (o.baseUrl || BASES[o.provider] || '').replace(/\/$/, '');
  if (!base) throw new ModelError('openai-compatible needs a baseUrl');
  const body = { model: o.model, messages: o.messages };
  if (o.tools && o.tools.length) body.tools = o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.inputSchema || { type: 'object', properties: {} } } }));
  if (o.maxTokens) body.max_tokens = o.maxTokens;
  const headers = o.key ? { authorization: `Bearer ${o.key}` } : {};
  const r = await post(`${base}/chat/completions`, headers, body, o.signal, label(o));
  const m = (r.choices && r.choices[0] && r.choices[0].message) || {};
  const toolCalls = (m.tool_calls || []).map((c) => ({ id: c.id, name: c.function.name, args: parseArgs(c.function.arguments) }));
  return { text: typeof m.content === 'string' ? m.content : '', toolCalls, usage: { inputTokens: r.usage?.prompt_tokens || 0, outputTokens: r.usage?.completion_tokens || 0 } };
}

async function anthropic(o) {
  const base = (o.baseUrl || BASES.anthropic).replace(/\/$/, '');
  const system = o.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const messages = [];
  for (const m of o.messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') { pushMerged(messages, 'user', { type: 'tool_result', tool_use_id: m.tool_call_id, content: String(m.content ?? '') }); continue; }
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length) {
      const blocks = m.content ? [{ type: 'text', text: m.content }] : [];
      for (const c of m.tool_calls) blocks.push({ type: 'tool_use', id: c.id, name: c.function.name, input: parseArgs(c.function.arguments) });
      messages.push({ role: 'assistant', content: blocks });
      continue;
    }
    pushMerged(messages, m.role, { type: 'text', text: String(m.content ?? '') });
  }
  const body = { model: o.model, max_tokens: o.maxTokens || 4096, messages };
  if (system) body.system = system;
  if (o.tools && o.tools.length) body.tools = o.tools.map((t) => ({ name: t.name, description: t.description || '', input_schema: t.inputSchema || { type: 'object', properties: {} } }));
  const r = await post(`${base}/messages`, { 'x-api-key': o.key || '', 'anthropic-version': '2023-06-01' }, body, o.signal, 'Anthropic');
  const text = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const toolCalls = (r.content || []).filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input || {} }));
  return { text, toolCalls, usage: { inputTokens: r.usage?.input_tokens || 0, outputTokens: r.usage?.output_tokens || 0 } };
}

// Anthropic wants user/assistant turns to alternate, so consecutive same-role blocks are merged.
function pushMerged(list, role, block) {
  const last = list[list.length - 1];
  if (last && last.role === role && Array.isArray(last.content)) last.content.push(block);
  else list.push({ role, content: [block] });
}
function parseArgs(a) { if (a && typeof a === 'object') return a; try { return JSON.parse(a || '{}'); } catch { return {}; } }
function label(o) { return { openai: 'OpenAI', openrouter: 'OpenRouter', gemini: 'Gemini', ollama: 'Ollama' }[o.provider] || o.baseUrl || o.provider; }

module.exports = { chat, PROVIDERS, BASES, ModelError };
