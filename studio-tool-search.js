/**
 * On-demand Studio MCP tools.
 *
 * The community Studio MCP publishes about 50 tools (~13k tokens of schemas). Sending all of
 * them on every request is the largest fixed cost of the preset, so only a small core set is
 * always visible. Every other tool is admitted for one agent after that agent finds it with
 * `roblox_studio_tools`.
 *
 * Deferred tools live in an `AgentToolRegistry` (from `@deepseek-ai/dsh-tools/pipeline`) that
 * the plugin includes in `ctx.tools`. Each agent's admitted set is pushed with
 * `registry.set(agent, names)` whenever it can change. The registry decides declarations and
 * dispatch, so a hidden tool can neither be seen nor called until it is admitted.
 * @module @alexturbo/dsh-roblox-development/studio-tool-search
 */

export const SEARCH_TOOL = 'roblox_studio_tools';

/** Raw tool names that stay visible: the everyday read, edit, run and inspect loop. */
export const CORE_TOOLS = Object.freeze([
  'get_connected_instances', 'get_project_structure', 'get_instance_properties', 'search_objects', 'set_properties',
  'get_script_source', 'set_script_source', 'edit_script_lines', 'grep_scripts', 'execute_luau',
  'get_runtime_logs', 'solo_playtest', 'capture_screenshot', 'get_request_status',
]);

/** Session events whose change can alter an agent's visible set (preset scope or model route). */
export const SYNC_EVENTS = Object.freeze(['agent-preset/selected', 'model/selection']);

const MAX_MATCHES = 8;

/** First sentence of a description, for the search result. */
const summary = text => String(text ?? '').split(/(?<=\.)\s|\n/)[0].slice(0, 160);

/** Lower-case word set used for matching. */
const words = text => String(text ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 1);

/** Call `fn` at most once. */
const once = fn => {
  let done = false;
  return () => {
    if (done) return undefined;
    done = true;
    return fn();
  };
};

/**
 * Create the admission state for one MCP server.
 * @param options.serverName - MCP namespace; public names are `mcp__<serverName>__<raw>`.
 * @param options.core - raw names that are always visible.
 */
export function createStudioToolSearch({ serverName, core = CORE_TOOLS }) {
  const prefix = `mcp__${serverName}__`;
  const coreSet = new Set(core);
  /** public name -> { raw, description } for every registered deferred tool. */
  const deferred = new Map();
  /** agent key -> admitted public names. Keys are session ids, so a resumed agent keeps its set. */
  const admitted = new Map();
  /** Attached per-agent registry; deferred registrations need one. */
  let attached;
  let syncAllQueued = false;

  const rawOf = publicName => (publicName.startsWith(prefix) ? publicName.slice(prefix.length) : publicName);
  const isDeferredName = name => typeof name === 'string' && name.startsWith(prefix) && !coreSet.has(rawOf(name));
  const keyOf = agent => agent?.id ?? agent?.session?.id ?? agent;
  const admittedFor = agent => {
    const key = keyOf(agent);
    if (key === undefined || key === null) return undefined;
    let set = admitted.get(key);
    if (set === undefined) admitted.set(key, set = new Set());
    return set;
  };

  /** Names one agent may see now: admitted and still registered. */
  const visibleNames = agent => [...(admitted.get(keyOf(agent)) ?? [])].filter(name => deferred.has(name));

  /**
   * Recompute and publish one agent's visible deferred tools to the attached registry.
   * @returns a promise that settles once the registry holds the new set.
   */
  const sync = agent => {
    const target = attached;
    if (target === undefined || agent === undefined || agent === null || typeof agent !== 'object') return Promise.resolve();
    // set() rejects names the registry no longer holds.
    const names = visibleNames(agent).filter(name => target.registry.get(name) !== undefined);
    try { target.registry.set(agent, names); }
    catch (error) { target.warn(`roblox-studio-tools: cannot update Studio tools for ${keyOf(agent)}`, error); }
    return Promise.resolve();
  };

  /** Re-sync every live agent; batched so a burst of registrations costs one pass. */
  const scheduleSyncAll = () => {
    if (attached === undefined || syncAllQueued) return;
    syncAllQueued = true;
    queueMicrotask(() => {
      syncAllQueued = false;
      const target = attached;
      if (target === undefined) return;
      let agents = [];
      try { agents = [...(target.agents() ?? [])]; } catch (error) { target.warn('roblox-studio-tools: cannot list agents', error); }
      for (const agent of agents) void sync(agent);
    });
  };

  /**
   * Re-admit Studio tools an agent declared in its last request, so a resumed Session keeps
   * the tools it loaded. Names are kept even before the MCP server registers them; sync filters.
   */
  const restore = agent => {
    let tools;
    try { tools = agent?.session?.requestHeader?.()?.tools; } catch { tools = undefined; }
    if (!Array.isArray(tools)) return;
    const set = admittedFor(agent);
    if (set === undefined) return;
    for (const tool of tools) if (isDeferredName(tool?.name)) set.add(tool.name);
  };

  /**
   * Route deferred registrations into a per-agent registry.
   * @param options.registry - an `AgentToolRegistry` the caller includes in `ctx.tools`.
   * @param options.agents - lists live agents.
   * @param options.warn - logs a recoverable failure.
   * @returns the disposer that detaches the registry; later deferred registrations are refused.
   */
  const attach = ({ registry, agents = () => [], warn = () => {} }) => {
    const target = { registry, agents, warn };
    attached = target;
    return once(() => { if (attached === target) attached = undefined; });
  };

  /**
   * Wrap the host registry's `register` so non-core tools go to the attached per-agent
   * registry and wait for admission. Core tools register with the host unchanged.
   * @param register - the host `tools.register`, already bound to the caller's scope.
   */
  const wrapRegister = register => (definition, options = {}) => {
    const name = definition?.name;
    if (typeof name !== 'string' || coreSet.has(rawOf(name))) return register(definition, options);
    const target = attached;
    if (target === undefined) throw new Error(`roblox-studio-tools: no agent tool registry is attached for ${name}`);
    const entry = { raw: rawOf(name), description: definition.description ?? '' };
    const dispose = target.registry.register(definition);
    deferred.set(name, entry);
    scheduleSyncAll();
    return once(() => {
      if (deferred.get(name) === entry) deferred.delete(name);
      const result = dispose?.();
      scheduleSyncAll();
      return result;
    });
  };

  /** Rank deferred tools for a query; exact raw-name hits first. */
  const search = query => {
    // A query that is exactly one tool name loads only that tool.
    const trimmed = String(query ?? '').trim();
    const named = deferred.has(trimmed) ? trimmed : `${prefix}${trimmed}`;
    if (deferred.has(named)) return [named];
    const wanted = words(query);
    if (wanted.length === 0) return [];
    const scored = [];
    for (const [name, entry] of deferred) {
      const nameWords = words(entry.raw);
      const descWords = new Set(words(entry.description));
      let score = 0;
      for (const word of wanted) {
        if (entry.raw === word) score += 10;
        if (nameWords.includes(word)) score += 3;
        else if (nameWords.some(part => part.startsWith(word) || word.startsWith(part))) score += 2;
        if (descWords.has(word)) score += 1;
      }
      if (score > 0) scored.push({ name, score });
    }
    return scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, MAX_MATCHES).map(item => item.name);
  };

  /** Resolve exact raw or public names to registered deferred public names. */
  const exact = names => (names ?? [])
    .map(item => String(item))
    .map(item => (deferred.has(item) ? item : `${prefix}${item}`))
    .filter(item => deferred.has(item));

  /** Loadable raw names, for the search tool's guidance. */
  const catalog = () => [...deferred.values()].map(entry => entry.raw).sort();

  /** The model-facing search tool definition; always visible to every agent. */
  const definition = {
    name: SEARCH_TOOL,
    description: `Load Roblox Studio MCP tools on demand. Only the core Studio tools (${core.join(', ')}) are always loaded; `
      + 'the other Studio tools (assets, profiling, device and network simulation, multiplayer playtests, input simulation, '
      + 'rbxm import/export, uploads, monetization, experience settings, docs) load only after this call. Try these before official Roblox_Studio equivalents. Pass a short '
      + 'query such as "asset search" or "device simulator", or exact tool names. Matched tools are usable from your next step.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Words describing the capability you need.' },
        names: { type: 'array', items: { type: 'string' }, description: 'Exact tool names to load, with or without the mcp__ prefix.' },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    // Rendered only while this tool is callable.
    guidance: {
      section: `roblox:${serverName}:tool-search`,
      order: 'MCP_SERVERS',
      text: () => {
        const names = catalog();
        return names.length === 0
          ? ''
          : `Studio tools that ${SEARCH_TOOL} can load (${serverName} server): ${names.join(', ')}.`;
      },
    },
    async execute(args, exec) {
      const set = admittedFor(exec?.agent);
      if (set === undefined) return { loaded: [], note: 'No calling agent: nothing can be loaded.' };
      const chosen = [...new Set([...exact(args?.names), ...search(args?.query)])];
      for (const name of chosen) set.add(name);
      if (chosen.length > 0) await sync(exec.agent);
      const loaded = chosen.map(name => ({ name, summary: summary(deferred.get(name)?.description) }));
      if (loaded.length > 0) return { loaded, note: 'These tools are usable from your next step.' };
      return {
        loaded: [],
        note: 'No Studio tool matched. Try other words, or pick a name from available.',
        available: catalog(),
      };
    },
  };

  return {
    wrapRegister, definition, search, admittedFor, attach, sync, restore,
    syncAll: scheduleSyncAll,
    deferredNames: () => [...deferred.keys()],
  };
}

/**
 * Provide a `tools` service whose `register` defers non-core tools; every other member
 * forwards to the host registry unchanged.
 * @param ctx - the isolated realm the MCP plugin runs in.
 * @param options.host - returns the host registry bound to the parent plugin's scope.
 * @param options.state - from {@link createStudioToolSearch}.
 */
export function deferredTools(ctx, { host, state }) {
  const register = state.wrapRegister((definition, options) => host().register(definition, options));
  ctx.provide('tools', new Proxy({}, {
    get(_target, property) {
      if (property === 'register') return register;
      const registry = host();
      const value = registry?.[property];
      return typeof value === 'function' ? value.bind(registry) : value;
    },
    has: (_target, property) => property === 'register' || property in (host() ?? {}),
  }));
}

/**
 * Include a per-agent registry for the deferred tools in `ctx.tools` and keep every agent's
 * set current: at load for existing agents, on agent creation and resume, on a blank
 * Session's preset change, and on model selection. Admission by the search tool syncs the
 * caller itself. Disposing `ctx`, or calling the returned function, detaches the registry and
 * removes the inclusion.
 * @param ctx - the plugin context that owns the registration.
 * @param options.state - from {@link createStudioToolSearch}.
 * @param options.AgentToolRegistry - the host class.
 * @returns the disposer.
 */
export function mountAgentTools(ctx, { state, AgentToolRegistry }) {
  const registry = new AgentToolRegistry();
  const warn = (message, error) => {
    try { ctx.logger?.warn?.(`${message}: %o`, error); } catch { /* logging must not fail a sync */ }
  };
  // Read without declaring an inject, so hosts without the service still load this plugin.
  const agentService = () => ctx.get?.('agents') ?? undefined;
  const agents = () => agentService()?.list?.() ?? [];
  const detach = state.attach({ registry, agents, warn });
  let exclude;
  try {
    exclude = ctx.tools.include(registry);
  } catch (error) {
    detach();
    throw error;
  }
  const restoreAndSync = agent => {
    state.restore(agent);
    return state.sync(agent);
  };
  const offCreated = ctx.on('agent/created', async payload => { if (payload?.agent) await restoreAndSync(payload.agent); });
  const offEvent = ctx.on('session/event', (session, event) => {
    if (!SYNC_EVENTS.includes(event?.type)) return;
    const agent = agentService()?.get?.(session?.id);
    if (agent === undefined) return;
    if (event.type === 'agent-preset/selected') state.restore(agent);
    void state.sync(agent);
  });
  // Agents that exist before this plugin loads receive no creation event.
  for (const agent of agents()) void restoreAndSync(agent);
  const dispose = once(() => {
    detach();
    for (const off of [offCreated, offEvent, exclude]) {
      try { if (typeof off === 'function') off(); } catch (error) { warn('roblox-studio-tools: cleanup failed', error); }
    }
  });
  if (typeof ctx.effect === 'function') ctx.effect(() => dispose, 'roblox-studio-tools.agent-registry');
  return dispose;
}
