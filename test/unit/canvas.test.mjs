// Unit tests for the visual canvas (src/core/canvas.js) and the speech filter in SentenceSplitter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-canvas-unit-'));
const require = createRequire(import.meta.url);
const canvas = require('../../src/core/canvas.js');
const { SentenceSplitter } = require('../../src/core/brain/common.js');

test('parse keeps known blocks, cleans them and drops the rest', () => {
  const c = canvas.parse(JSON.stringify({ title: 'Jobs', blocks: [
    { type: 'table', columns: ['Repo', 'Jobs'], rows: [['careertap', '18'], { Repo: 'signalyst', Jobs: 3 }] },
    { type: 'chart', kind: 'pie', labels: ['a', 'b'], data: [1, '2'] },
    { type: 'links', items: [{ title: 'ok', url: 'https://x.dev' }, { title: 'bad', url: 'javascript:alert(1)' }] },
    { type: 'image', src: 'http://insecure.example/a.png' },
    { type: 'nope' },
  ] }));
  assert.equal(c.title, 'Jobs');
  assert.deepEqual(c.blocks.map((b) => b.type), ['table', 'chart', 'links']);
  assert.deepEqual(c.blocks[0].rows[1], ['signalyst', 3]);
  assert.deepEqual(c.blocks[1].series[0].data, [1, 2]);
  assert.equal(c.blocks[2].items.length, 1);
  assert.equal(canvas.parse('not json'), null);
  assert.equal(canvas.parse('{"blocks":[]}'), null);
});

test('local image paths become file URLs; file cards get a kind', () => {
  const c = canvas.parse({ blocks: [{ type: 'image', src: '/tmp/a.png' }, { type: 'file', path: '/tmp/notes.md', preview: '# Hi' }] });
  assert.equal(c.blocks[0].images[0].src, 'file:///tmp/a.png');
  assert.equal(c.blocks[1].kind, 'MD');
  assert.equal(c.blocks[1].title, 'notes.md');
});

test('detect finds tables, code and long lists in plain text', () => {
  const text = 'Here you go.\n\n| Name | Count |\n|---|---|\n| a | 1 |\n| b | 22 |\n\n```js\nlet x = 1\n```\n\n- one\n- two\n- three\n- four\n\n- short\n- list';
  const b = canvas.detect(text);
  assert.deepEqual(b.map((x) => x.type), ['table', 'code', 'markdown']);
  assert.deepEqual(b[0].rows, [['a', 1], ['b', 22]]);
});

test('voice commands for the canvas', () => {
  assert.equal(canvas.command('close it'), 'close');
  assert.equal(canvas.command('make it bigger'), 'expand');
  assert.equal(canvas.command('smaller'), 'shrink');
  assert.equal(canvas.command('show me the weather'), null);
  assert.equal(canvas.command('make it a chart'), null);   // the brain does this one
});

test('SentenceSplitter speaks the words and sends blocks and tables to the canvas', () => {
  const said = [], drawn = [];
  const s = new SentenceSplitter((x) => said.push(x), (c) => drawn.push(c));
  const reply = 'CareerTap has 18 new jobs today. Details below.\n```jarvis-canvas\n{"title":"Jobs","blocks":[{"type":"markdown","text":"18. Done."}]}\n```\n| A | B |\n|---|---|\n| 1 | 2 |\nThat is all.';
  // Streamed in small pieces, as a brain sends it.
  for (let i = 0; i < reply.length; i += 7) s.push(reply.slice(i, i + 7));
  s.flush(true);
  assert.deepEqual(said, ['CareerTap has 18 new jobs today.', 'Details below.', 'That is all.']);
  assert.equal(drawn.length, 2);
  assert.equal(drawn[0].title, 'Jobs');
  assert.equal(drawn[1].blocks[0].type, 'table');
});

test('a pipe in the middle of a sentence is still spoken', () => {
  const said = [];
  const s = new SentenceSplitter((x) => said.push(x));
  s.push('Use a | b for that. ');
  s.flush(true);
  assert.deepEqual(said, ['Use a | b for that.']);
});

test('remember keeps the last canvases for History', () => {
  for (let i = 0; i < 65; i++) canvas.remember({ id: 'c' + i, at: i, blocks: [{ type: 'markdown', text: 'x' }] });
  const r = canvas.recent();
  assert.equal(r.length, 60);
  assert.equal(r[59].id, 'c64');
});

test('"Gemini se karo" and "use Codex" name a background brain', () => {
  const { parse, agentFor } = require('../../src/core/live-route.js');
  assert.equal(parse('Signalyst ka bug Gemini se karo').brain, 'gemini');
  assert.equal(parse('ye kaam codex ko de do').brain, 'codex');
  assert.equal(parse('use Open Code for the refactor').brain, 'opencode');
  assert.equal(parse('ask Claude Code to fix the tests').brain, 'claude-code');
  assert.equal(parse('Gemini kya hai?'), null);
  assert.equal(parse('what is the weather'), null);
  const rcfg = { agents: { gem: { profile: 'g' }, coder: { profile: 'c' } }, profiles: { g: { harness: 'gemini' }, c: { harness: 'codex' } } };
  assert.equal(agentFor('gemini', rcfg), 'gem');
  assert.equal(agentFor('codex', rcfg), 'coder');
  assert.equal(agentFor('hermes', rcfg), null);
});
