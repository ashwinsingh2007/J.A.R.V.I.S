// The tool loop: ask the model, run the tools it asks for, give it the results, repeat until it answers.
// Every tool call passes the guard (hooks) and, unless the tool is on the auto-approve list, the person's
// approval. A refused call is reported back to the model as refused; it is never run.

const { ev } = require('../core/events');

/**
 * @param {object} o
 * @param {(messages, tools, signal) => Promise<{text, toolCalls, usage}>} o.chat
 * @param {Array} o.messages   the conversation so far; this turn's messages are appended to it
 * @param {Array<{name, description, inputSchema, run, autoApprove?}>} o.tools
 * @param {(e) => void} o.emit  pushes Reactor events
 * @param {(call) => Promise<boolean>} o.approve
 * @param {(call) => Promise<{allow: boolean, reason?: string}>} [o.guard]
 * @param {number} [o.maxSteps=12]
 * @param {AbortSignal} [o.signal]
 * @returns {Promise<{ text, steps, stoppedEarly }>}
 */
async function runTurn(o) {
  const maxSteps = o.maxSteps || 12;
  const byName = new Map((o.tools || []).map((t) => [t.name, t]));
  const defs = (o.tools || []).map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
  let text = '';
  for (let step = 1; step <= maxSteps; step++) {
    if (o.signal && o.signal.aborted) return { text, steps: step - 1, stoppedEarly: true };
    const r = await o.chat(o.messages, defs, o.signal);
    if (r.usage) o.emit(ev('usage', { inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, cost: null }));
    if (r.text) { text += (text ? '\n' : '') + r.text; o.emit(ev('text.delta', { text: r.text })); }
    if (!r.toolCalls || !r.toolCalls.length) { o.messages.push({ role: 'assistant', content: r.text || '' }); return { text, steps: step, stoppedEarly: false }; }
    o.messages.push({ role: 'assistant', content: r.text || null, tool_calls: r.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) });
    for (let k = 0; k < r.toolCalls.length; k++) {
      const call = r.toolCalls[k];
      // Cancelled part-way: every call still gets a result, so the history stays valid for the next turn.
      if (o.signal && o.signal.aborted) { for (const c of r.toolCalls.slice(k)) o.messages.push({ role: 'tool', tool_call_id: c.id, content: 'Cancelled before it ran.' }); return { text, steps: step, stoppedEarly: true }; }
      const tool = byName.get(call.name);
      o.emit(ev('tool.started', { id: call.id, name: call.name, title: tool ? tool.title || call.name : call.name, kind: 'other', input: call.args }));
      let result;
      if (!tool) result = { ok: false, text: `There is no tool called ${call.name}.` };
      else {
        const verdict = o.guard ? await o.guard({ ...call, tool }) : { allow: true };
        if (!verdict.allow) result = { ok: false, text: `Blocked by a rule: ${verdict.reason || 'not allowed'}.` };
        else if (!tool.autoApprove && !(await o.approve({ ...call, tool }))) result = { ok: false, text: 'The person said no to this. Do not try it again; explain what you would have done instead.' };
        else {
          try { result = await tool.run(call.args || {}, o.signal); }
          catch (e) { result = { ok: false, text: `The tool failed: ${e.message}` }; }
        }
      }
      o.emit(ev('tool.finished', { id: call.id, ok: !!result.ok, output: String(result.text || '').slice(0, 2000) }));
      o.messages.push({ role: 'tool', tool_call_id: call.id, content: String(result.text ?? '') });
    }
    if (o.signal && o.signal.aborted) return { text, steps: step, stoppedEarly: true };
  }
  const note = `I stopped after ${maxSteps} steps without finishing.`;
  o.emit(ev('text.delta', { text: (text ? '\n' : '') + note }));
  return { text: text ? `${text}\n${note}` : note, steps: maxSteps, stoppedEarly: true };
}

module.exports = { runTurn };
