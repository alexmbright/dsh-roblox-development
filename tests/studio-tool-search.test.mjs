import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import {
  createStudioToolSearch, deferredTools, mountAgentTools, CORE_TOOLS, SEARCH_TOOL,
} from '../studio-tool-search.js';

const output = { schema: { type: 'object' }, render: () => [] };
const tool = (raw, description = `Use to ${raw.replace(/_/g, ' ')}.`) => ({
  name: `mcp__robloxstudio__${raw}`, description, parameters: { type: 'object' }, output, execute: () => ({ raw }),
});
const RAW = ['get_project_structure', 'search_assets', 'get_asset_thumbnail', 'capture_micro_profiler', 'set_device_simulator', 'upload_asset'];
const describeRaw = raw => (raw === 'search_assets' ? 'Use to find public Creator Store assets by type or keyword.' : undefined);
const studioNames = list => list.map(definition => definition.name).filter(name => name.startsWith('mcp__robloxstudio__')).sort();
const settle = () => new Promise(resolve => setImmediate(resolve));

// ---------------------------------------------------------------------------------------------
// Per-agent registry. DSH_TOOLS_PIPELINE may name the host's
// `@deepseek-ai/dsh-tools/lib/pipeline.js` to run against the real AgentToolRegistry.
// ---------------------------------------------------------------------------------------------

/** Stand-in with the AgentToolRegistry contract: unscoped view lists all; set() rejects unknown names. */
class FakeAgentToolRegistry {
  #tools = new Map();
  #added = new WeakMap();
  register(definition) {
    if (this.#tools.has(definition.name)) throw new Error(`tool "${definition.name}" is already registered`);
    this.#tools.set(definition.name, definition);
    return () => { if (this.#tools.get(definition.name) === definition) this.#tools.delete(definition.name); };
  }
  get(name, scope) {
    if (scope !== undefined && this.#added.get(scope)?.has(name) !== true) return undefined;
    return this.#tools.get(name);
  }
  getAll(scope) {
    const all = [...this.#tools.values()];
    if (scope === undefined) return all;
    const names = this.#added.get(scope);
    return names === undefined ? [] : all.filter(entry => names.has(entry.name));
  }
  set(agent, names) {
    const unknown = names.filter(name => !this.#tools.has(name));
    if (unknown.length > 0) throw new Error(`cannot add unregistered tools ${unknown.join(', ')}`);
    this.#added.set(agent, new Set(names));
  }
}

const realPipeline = process.env.DSH_TOOLS_PIPELINE
  ? await import(pathToFileURL(process.env.DSH_TOOLS_PIPELINE).href)
  : undefined;
const AgentToolRegistry = realPipeline?.AgentToolRegistry ?? FakeAgentToolRegistry;

/** Minimal host: ctx.tools with register/include/getAll(agent), agents, events and effects. */
function fakeHost({ agents = [] } = {}) {
  const own = new Map();
  const includes = new Set();
  const listeners = new Map();
  const effects = [];
  const live = new Map(agents.map(agent => [agent.id, agent]));
  const ctx = {
    tools: {
      register(definition) { own.set(definition.name, definition); return () => own.delete(definition.name); },
      include(registry) { includes.add(registry); return () => includes.delete(registry); },
      getAll(scope) { return [...own.values(), ...[...includes].flatMap(registry => registry.getAll(scope))]; },
      get(name, scope) { return own.get(name) ?? [...includes].map(registry => registry.get(name, scope)).find(Boolean); },
    },
    get: name => (name === 'agents' ? { list: () => [...live.values()], get: id => live.get(id) } : undefined),
    on(name, listener) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(listener);
      return () => listeners.get(name).delete(listener);
    },
    effect(fn) { effects.push(fn()); },
    logger: { warn() {} },
  };
  const emit = async (name, ...args) => { for (const listener of listeners.get(name) ?? []) await listener(...args); };
  return {
    ctx, includes, listeners, live,
    emit,
    create: async agent => { live.set(agent.id, agent); await emit('agent/created', { agent }); },
    dispose: () => { for (const dispose of effects.splice(0)) dispose(); },
  };
}

/** Mount the plugin the way open-cloud-mcp.js does, then let the MCP register its tools. */
function mount(options = {}) {
  const host = fakeHost(options);
  const state = createStudioToolSearch({ serverName: 'robloxstudio' });
  mountAgentTools(host.ctx, { state, AgentToolRegistry });
  let provided;
  deferredTools({ provide: (_name, value) => { provided = value; } }, { host: () => host.ctx.tools, state });
  host.ctx.tools.register(state.definition);
  const disposers = Object.fromEntries(RAW.map(raw => [raw, provided.register(tool(raw, describeRaw(raw)))]));
  return { host, state, provided, disposers, getAll: agent => host.ctx.tools.getAll(agent) };
}

test(`a fresh agent sees the search tool and core tools, no deferred Studio tools (${realPipeline ? 'real' : 'stand-in'} AgentToolRegistry)`, async () => {
  const { host, getAll } = mount();
  const lead = { id: 'lead' };
  await host.create(lead);
  const names = getAll(lead).map(definition => definition.name);
  assert.ok(names.includes(SEARCH_TOOL), 'search tool is visible');
  assert.deepEqual(studioNames(getAll(lead)), ['mcp__robloxstudio__get_project_structure'], 'only core Studio tools');
  assert.ok(CORE_TOOLS.includes('get_project_structure'));
  assert.equal(host.includes.size, 1, 'one registry is included in ctx.tools');
  assert.ok(studioNames(getAll(undefined)).includes('mcp__robloxstudio__upload_asset'), 'unscoped view still lists every tool');
});

test('a search admits only the matched tool, only for the calling agent', async () => {
  const { host, state, getAll } = mount();
  const lead = { id: 'lead' };
  const worker = { id: 'worker' };
  await host.create(lead);
  await host.create(worker);
  const result = await state.definition.execute({ query: 'upload_asset' }, { agent: lead });
  assert.deepEqual(result.loaded.map(item => item.name), ['mcp__robloxstudio__upload_asset'], 'an exact name loads only that tool');
  assert.ok(studioNames(getAll(lead)).includes('mcp__robloxstudio__upload_asset'));
  assert.equal(studioNames(getAll(lead)).includes('mcp__robloxstudio__capture_micro_profiler'), false);
  assert.deepEqual(studioNames(getAll(worker)), ['mcp__robloxstudio__get_project_structure'], 'other agents unchanged');
  assert.equal(host.ctx.tools.get('mcp__robloxstudio__upload_asset', lead).execute().raw, 'upload_asset', 'the admitted definition executes');
  assert.equal(host.ctx.tools.get('mcp__robloxstudio__upload_asset', worker), undefined);
});

test('agents present at load, resumed agents and preset changes are synced', async () => {
  const existing = { id: 'existing', session: { requestHeader: () => ({ tools: [{ name: 'mcp__robloxstudio__search_assets' }, { name: 'bash' }] }) } };
  const { host, getAll } = mount({ agents: [existing] });
  await settle();
  assert.ok(studioNames(getAll(existing)).includes('mcp__robloxstudio__search_assets'), 'restored from the last request at load');

  const resumed = { id: 'resumed', session: { requestHeader: () => ({ tools: [{ name: 'mcp__robloxstudio__set_device_simulator' }] }) } };
  await host.create(resumed);
  assert.ok(studioNames(getAll(resumed)).includes('mcp__robloxstudio__set_device_simulator'), 'restored on resume');

  const moved = { id: 'moved', session: { requestHeader: () => ({ tools: [{ name: 'mcp__robloxstudio__upload_asset' }] }) } };
  host.live.set(moved.id, moved);
  assert.deepEqual(getAll(moved).filter(definition => definition.name === 'mcp__robloxstudio__upload_asset'), []);
  await host.emit('session/event', { id: 'moved' }, { type: 'agent-preset/selected' });
  await settle();
  assert.ok(studioNames(getAll(moved)).includes('mcp__robloxstudio__upload_asset'), 'synced on agent-preset/selected');
});

test('an MCP restart keeps admission; disposal removes the registry and listeners', async () => {
  const { host, state, provided, disposers, getAll } = mount();
  const lead = { id: 'lead' };
  await host.create(lead);
  await state.definition.execute({ names: ['upload_asset'] }, { agent: lead });
  disposers.upload_asset();
  await settle();
  assert.equal(studioNames(getAll(lead)).includes('mcp__robloxstudio__upload_asset'), false, 'gone while unregistered');
  provided.register(tool('upload_asset'));
  await settle();
  assert.ok(studioNames(getAll(lead)).includes('mcp__robloxstudio__upload_asset'), 'back after the server re-registers it');

  host.dispose();
  assert.equal(host.includes.size, 0, 'registry inclusion removed');
  assert.equal([...host.listeners.values()].reduce((sum, set) => sum + set.size, 0), 0, 'listeners removed');
  assert.deepEqual(studioNames(getAll(lead)), ['mcp__robloxstudio__get_project_structure'], 'only the host-registered core tool remains');
  await state.definition.execute({ names: ['search_assets'] }, { agent: lead });
  assert.deepEqual(studioNames(getAll(lead)), ['mcp__robloxstudio__get_project_structure'], 'a detached state publishes nothing');
});

test('a multi-word search admits matching tools for the calling agent only', async () => {
  const { host, state, getAll } = mount();
  const lead = { id: 'lead' };
  const worker = { id: 'worker' };
  await host.create(lead);
  await host.create(worker);
  const result = await state.definition.execute({ query: 'asset search' }, { agent: lead });
  assert.equal(state.definition.name, SEARCH_TOOL);
  assert.equal(result.loaded[0].name, 'mcp__robloxstudio__search_assets');
  assert.match(result.loaded[0].summary, /Creator Store/);
  assert.ok(studioNames(getAll(lead)).includes('mcp__robloxstudio__search_assets'));
  assert.equal(studioNames(getAll(worker)).includes('mcp__robloxstudio__search_assets'), false, 'another agent stays unchanged');
  assert.equal(studioNames(getAll(lead)).includes('mcp__robloxstudio__capture_micro_profiler'), false, 'unmatched tools stay hidden');
});

test('exact names load with or without the mcp prefix; unknown queries list what exists', async () => {
  const { host, state, getAll } = mount();
  const lead = { id: 'lead' };
  await host.create(lead);
  await state.definition.execute({ names: ['set_device_simulator', 'mcp__robloxstudio__capture_micro_profiler', 'nope'] }, { agent: lead });
  assert.ok(studioNames(getAll(lead)).includes('mcp__robloxstudio__set_device_simulator'));
  assert.ok(studioNames(getAll(lead)).includes('mcp__robloxstudio__capture_micro_profiler'));
  const none = await state.definition.execute({ query: 'zzzz' }, { agent: lead });
  assert.deepEqual(none.loaded, []);
  assert.ok(none.available.includes('search_assets'));
  assert.ok(!none.available.includes('get_project_structure'), 'core tools are not listed as loadable');
});

test('an unregistered tool leaves the search results and the guidance catalog', async () => {
  const { state, disposers } = mount();
  assert.match(state.definition.guidance.text(), /search_assets/);
  disposers.search_assets();
  assert.ok(!state.deferredNames().includes('mcp__robloxstudio__search_assets'));
  assert.doesNotMatch(state.definition.guidance.text(), /search_assets/);
  assert.deepEqual((await state.definition.execute({ query: 'creator store' }, { agent: { id: 'lead' } })).loaded, []);
});

test('the provided tools service defers non-core tools and forwards every other member', () => {
  const calls = [];
  const host = { register(definition) { calls.push([this === host, definition.name]); return () => {}; }, schemas() { return this === host; } };
  const state = createStudioToolSearch({ serverName: 'robloxstudio' });
  const registry = new AgentToolRegistry();
  state.attach({ registry });
  let provided;
  deferredTools({ provide: (name, value) => { assert.equal(name, 'tools'); provided = value; } },
    { host: () => host, state });
  provided.register(tool('search_assets'));
  provided.register(tool('get_project_structure'));
  assert.deepEqual(calls, [[true, 'mcp__robloxstudio__get_project_structure']], 'only the core tool reaches the host');
  assert.ok(registry.get('mcp__robloxstudio__search_assets'), 'the deferred tool went to the per-agent registry');
  assert.equal(provided.schemas(), true, 'other members keep the host as this');
});

test('a deferred registration without an attached registry is refused', () => {
  const state = createStudioToolSearch({ serverName: 'robloxstudio' });
  const register = state.wrapRegister(() => () => {});
  assert.doesNotThrow(() => register(tool('get_project_structure')), 'core tools still register');
  assert.throws(() => register(tool('upload_asset')), /no agent tool registry is attached/);
});
