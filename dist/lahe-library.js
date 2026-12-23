/*
 * live-agentic-html-editor Library page
 * version 0.4.0+1fd5c436ff35
 *
 * GENERATED FILE. Do not edit. Edit the sources under src/ and run
 *   npm run build:layer
 *
 * Bundled by esbuild in the order given by src/shared/manifest.js.
 */
(() => {
  // src/browser/library-page/main.ts
  var main_exports = {};

  // src/contract/json-object.ts
  function isJsonObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  // src/contract/safe-id.ts
  var SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
  function isSafeId(value) {
    return typeof value === "string" && SAFE_ID.test(value);
  }

  // src/contract/events.ts
  var EVENT = {
    REVIEW_CREATED: "review.created",
    ORIGIN_REGISTERED: "origin.registered",
    ORIGIN_REMOVED: "origin.removed",
    PAGE_VISITED: "page.visited",
    ITEM_CREATED: "item.created",
    ITEM_CONTENT: "item.content",
    ITEM_READY: "item.ready",
    ITEM_DELETED: "item.deleted",
    ITEM_REOPENED: "item.reopened",
    ITEM_CLOSED: "item.closed",
    REPLY_SEEN: "reply.seen",
    REPLY_FOLDED: "reply.folded",
    REPLY_REJECTED: "reply.rejected",
    REVIEW_ARCHIVED: "review.archived",
    REVIEW_ADOPTED: "review.adopted"
  };
  var EVENT_TYPES = Object.values(EVENT);
  var EVENT_FIELD = {
    EVENT: "event",
    EVENT_ID: "event_id",
    TS: "ts",
    SEQ: "seq",
    REVIEW: "review",
    ITEM: "item",
    REV: "rev",
    PAGE_PATH: "page_path",
    PAGE_TITLE: "page_title",
    PAGE_SEQ: "page_seq",
    SOURCE_HINT: "source_hint",
    RECEIVED_AT: "received_at"
  };
  var IDEMPOTENCE_KEY = EVENT_FIELD.EVENT_ID;

  // src/contract/library.ts
  var CATALOG = {
    REQUEST_EXPIRY_MS: 18e5,
    LIBRARY_SEEN_MS: 12e4,
    LIBRARY_SESSION_IDLE_MS: 18e5,
    CREATED_BY_LIBRARY: "library",
    QUEUE_CAP: 5,
    REPROJECT_MAX_BYTES: 5242880,
    POLL_MS: 15e3,
    ANSWER_SHOWN_MS: 864e5,
    ANSWER_TEXT_MAX: 500,
    DEFAULT_VIEW_DAYS: 7,
    FOLD_CUTOFF: "2026-09-17T04:00:00Z",
    NOT_WORK_EVENTS: [EVENT.ORIGIN_REGISTERED, EVENT.ORIGIN_REMOVED, EVENT.PAGE_VISITED, EVENT.REVIEW_ADOPTED, EVENT.REPLY_SEEN]
  };

  // src/contract/service-contract.ts
  var API_VERSION = "v1";

  // src/contract/routes.ts
  var BASE = "/lahe/" + API_VERSION;
  var ROUTES = [
    { name: "health", method: "GET", path: "/lahe/v1/health", auth: "none", mutating: false },
    { name: "events.append", method: "POST", path: "/lahe/v1/events", auth: "review_token", mutating: true },
    { name: "library.get", method: "GET", path: "/lahe-layer.js", auth: "none", mutating: false },
    { name: "review.write", method: "POST", path: "/lahe/v1/review", auth: "review_token", mutating: true },
    { name: "review.read", method: "GET", path: "/lahe/v1/review", auth: "review_token", mutating: false },
    { name: "records.read", method: "GET", path: "/lahe/v1/records", auth: "review_token", mutating: false },
    { name: "replies.poll", method: "GET", path: "/lahe/v1/replies", auth: "review_token", mutating: false },
    { name: "window.claim", method: "POST", path: "/lahe/v1/window", auth: "review_token", mutating: true },
    { name: "window.release", method: "POST", path: "/lahe/v1/window/release", auth: "review_token", mutating: true },
    { name: "review.end", method: "POST", path: "/lahe/v1/end", auth: "review_token", mutating: true }
  ];
  var CATALOG_ROUTES = [
    {
      name: "catalog.page",
      method: "GET",
      path: "/catalog",
      auth: "catalog_token",
      mutating: false,
      checks: { sec_fetch_site: ["none", "same-origin"], top_level_navigation: true, token: false, json_body: false, origin: null }
    },
    {
      name: "catalog.asset",
      method: "GET",
      path: "/catalog/assets/",
      prefix: true,
      auth: "catalog_token",
      mutating: false,
      checks: { sec_fetch_site: ["none", "same-origin"], token: false, json_body: false, origin: null }
    },
    {
      name: "catalog.list",
      method: "GET",
      path: "/lahe/v1/catalog/list",
      auth: "catalog_token",
      mutating: false,
      checks: { sec_fetch_site: ["same-origin"], token: true, json_body: false, origin: null }
    },
    {
      name: "catalog.open",
      method: "POST",
      path: "/lahe/v1/catalog/open",
      auth: "catalog_token",
      mutating: true,
      checks: { sec_fetch_site: ["same-origin"], token: true, json_body: true, origin: "exact" }
    },
    {
      name: "catalog.star",
      method: "POST",
      path: "/lahe/v1/catalog/star",
      auth: "catalog_token",
      mutating: true,
      checks: { sec_fetch_site: ["same-origin"], token: true, json_body: true, origin: "exact" }
    },
    {
      name: "catalog.rename",
      method: "POST",
      path: "/lahe/v1/catalog/rename",
      auth: "catalog_token",
      mutating: true,
      checks: { sec_fetch_site: ["same-origin"], token: true, json_body: true, origin: "exact" }
    },
    {
      name: "catalog.request",
      method: "POST",
      path: "/lahe/v1/catalog/request",
      auth: "catalog_token",
      mutating: true,
      checks: { sec_fetch_site: ["same-origin"], token: true, json_body: true, origin: "exact" }
    }
  ];
  var SITE_ROUTES = [
    { name: "site.bind", method: "POST", path: "/lahe/v1/site/bind", auth: "cli_secret", mutating: true },
    { name: "review.retire", method: "POST", path: "/lahe/v1/review/retire", auth: "cli_secret", mutating: true }
  ];
  var SUMMARY_ROUTES = [
    { name: "summary.read", method: "GET", path: "/lahe/v1/summary", auth: "cli_proof", mutating: false },
    { name: "summary.open", method: "POST", path: "/lahe/v1/summary/open", auth: "cli_proof", mutating: true, refuse_origin: true }
  ];
  var ALL_ROUTES = [...ROUTES, ...CATALOG_ROUTES, ...SITE_ROUTES, ...SUMMARY_ROUTES];
  function route(name) {
    const found = ALL_ROUTES.find((entry) => entry.name === name);
    if (found === void 0) throw new Error("unknown route: " + name + ". Routes are listed in src/contract/routes.ts");
    return found;
  }
  var CATALOG_TOKEN_META = "lahe-catalog-token";

  // src/contract/agent-commands.ts
  var SHELL_SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;
  function shellWord(value) {
    return SHELL_SAFE.test(value) ? value : "'" + value.replace(/'/g, "'\\''") + "'";
  }
  function stateDirFlag(stateDir) {
    const dir = stateDir;
    return typeof dir !== "string" || dir === "" ? "" : " --state-dir " + shellWord(dir);
  }
  function takeoverCommand(sessionId, stateDir, requestId) {
    return "lahe session takeover " + sessionId + stateDirFlag(stateDir) + (isSafeId(requestId) ? " --request " + requestId : "");
  }

  // src/contract/agent-liveness.ts
  var INTERVAL_SECONDS = 15;
  var FRESH_INTERVALS = 3;
  var MONITOR = {
    HEARTBEAT_FILE: "monitor.json",
    ACTIVITY_FILE: "activity.json",
    DELIVERED_FILE: "delivered.json",
    INTERVAL_SECONDS,
    FRESH_INTERVALS,
    HEARTBEAT_FIELD: { PID: "pid", HANDOFF_REV: "handoff_rev", AT: "at", PRIMARY: "primary" },
    ACTIVITY_FIELD: { AT: "at" },
    HEARTBEAT_FRESH_MS: INTERVAL_SECONDS * FRESH_INTERVALS * 1e3
  };
  var RAIL_REASON = "The agent that was working on it stopped answering my comments, and I am asking you to continue it.";
  var LIBRARY_REASON = "I am handing it to you from the Lahe Library so you can continue it.";
  var STATE_DIR_QUESTION = "This review keeps its files outside Lahe's default folder, so add --state-dir with the folder the earlier agent's lahe commands used. If you cannot find it, ask me.";
  function handoffMessage(handoff) {
    const stateDir = handoff.from === "library" ? handoff.stateDir : null;
    const requestId = handoff.from === "library" ? handoff.request : null;
    const flag = stateDirFlag(stateDir);
    const sessionId = handoff.sessionId;
    const run = isSafeId(sessionId) ? ["Run this command:", "", "    " + takeoverCommand(sessionId, stateDir, requestId), ""] : ["Run `lahe session list" + flag + "` to find the session for this document, then take it over with:", "", "    lahe session takeover <session-id>" + flag, ""];
    const asksForStateDir = handoff.from === "rail" && handoff.stateDirFlagNeeded;
    const named = handoff.name === null || handoff.name === "" ? "" : ", the session named " + JSON.stringify(handoff.name);
    return [
      "Please take over my live Lahe review" + named + ". " + (handoff.from === "rail" ? RAIL_REASON : LIBRARY_REASON),
      "",
      ...run,
      ...asksForStateDir ? [STATE_DIR_QUESTION, ""] : [],
      "It prints the commands to catch up. Then work every comment that is waiting and reply to each one, and keep watching for new ones."
    ].join("\n");
  }

  // src/browser/library-page/wording.ts
  var TEXT = {
    TITLE: "Lahe Library",
    AGENT_ATTACHED: "Hand-overs go to: {agent}",
    AGENT_NONE: "No agent attached. Open still works; hand-overs give you a message to paste.",
    AGENT_STOPPED: "{agent} is attached but has stopped watching. Open still works; hand-overs give you a message to paste.",
    AGENT_NONE_DIRECT: "No agent attached. Open and Launch a new agent still work; Pick this up gives you a message to paste.",
    AGENT_STOPPED_DIRECT: "{agent} is attached but has stopped watching. Open and Launch a new agent still work; Pick this up gives you a message to paste.",
    LAUNCHING: "Opening a new Terminal window.",
    WAITING: "Waiting for {agent}.",
    ALREADY_WAITING: "Already waiting for {agent}.",
    ALREADY_HAS: "{agent} already has it. Nothing was sent.",
    DONE: "{agent}: {text}",
    REFUSED: "{agent} couldn't take it: {text}.",
    EXPIRED_PICKUP: "Not picked up.",
    EXPIRED_LAUNCH: "No new agent was launched.",
    EXPIRED_TIMEOUT: "{agent} didn't answer.",
    EXPIRED_MONITOR_DEAD: "{agent} stopped watching before it answered.",
    EXPIRED_ATTACH_CHANGED: "A different agent was attached before {agent} answered.",
    PANEL_NO_AGENT: "No agent is attached. This is the same hand-off message the chat bar already copies. Paste it into any agent:",
    PANEL_REFUSED: "This is the same hand-off message the chat bar already copies. Paste it into a new agent:",
    COPY: "Copy",
    COPIED: "Copied.",
    COPY_FAILED: "Couldn't copy. Select the message and copy it yourself.",
    CLOSE: "Close",
    COPY_HANDOFF: "Copy the hand-off message",
    POPUP_BLOCKED: "The browser blocked the new tab. Allow pop-ups for this page, then press Open again.",
    LIST_FAILED: "The Library couldn't load the list: {why}",
    OPEN: "Open",
    PICKUP: "Pick this up",
    LAUNCH: "Launch a new agent",
    HAND_TO: "Hand to agent",
    LAUNCH_NO_SESSION_LEGACY: "This review is from before sessions, so there is no session for a new agent to take over. Pick this up has the attached agent serve it.",
    PANEL_NO_SESSION: "This document has no session a new agent could take over, so there is no hand-off message. Attach an agent with lahe library, then choose Pick this up.",
    DEV_SERVER_NO_HANDOFF: "An app's dev server serves this page, so no agent can take it from here. Start the dev server and open the page yourself.",
    SEARCH_PLACEHOLDER: "Search titles, files, folders, sessions",
    ALL_PROJECTS: "All projects",
    SECTION_TOP: "Unanswered comments, and starred ({n})",
    SECTION_WEEK: "This week ({n})",
    SECTION_OLDER: "Older than a week: {reviews}",
    SECTION_OLDER_NOTE: "Search reaches all of them.",
    SHOW_MISSING: "Show {n} missing",
    MISSING_HEADING: "Missing ({n}). Neither the file nor a main-repo copy exists.",
    HIDE: "Hide",
    WATCH_LISTENING: "{agent} is listening",
    WATCH_WORKING: "{agent} is working, last active {time}",
    WATCH_AWAY: "{agent} last active {time}, not listening",
    WATCH_AWAY_NO_TIME: "{agent} is not listening",
    WATCH_NONE: "no agent listening",
    WATCH_LIBRARY_AGENT: "{agent} (the agent that opened this Library)",
    WATCH_OWN: "its own agent",
    WATCH_OWN_START: "Its own agent",
    WAITING_ONE: "1 comment is waiting.",
    WAITING_MANY: "{n} comments are waiting.",
    UNNAMED_SESSION: 'Unnamed session, started on "{name}"',
    LEGACY_SESSION: "Reviews from before sessions",
    LEGACY_PROJECT: "{project}, from before sessions",
    SESSION_OF: 'session "{name}"',
    BADGE_ENDED: "review ended",
    BADGE_SERVED: "being served now",
    BADGE_LISTENING: "agent listening: {agent}",
    BADGE_WORKING: "agent working: {agent}",
    FOLDED: "{n} reviews of this folder, shown as one",
    FOLDED_DOCUMENT: "{n} reviews of this document, shown as one",
    PAGES: "{n} pages",
    SHOW_MORE: "Show {n} more",
    SHOW_FEWER: "Show fewer",
    UNREADABLE: "Some of this review's records can't be read.",
    MISSING: "File is gone. Open unavailable.",
    LEGACY_PICKUP: "From before sessions. Pick this up has the attached agent take it into its session and serve it, with its old comments.",
    WORKTREE: "The worktree is gone. An agent will open the main repository's copy, which may differ from what you reviewed.",
    WORKTREE_READONLY: "The worktree is gone. Open shows the main repository's copy, read-only, which may differ from what you reviewed.",
    MOVED: "Moved from a worktree that is gone. Your comments came with it.",
    OPENED_RAIL_HELD: `Opened. This file's review is "{name}", so the page shows its comments. Open did not move the chat bar.`,
    OPENED_RETIRED: "Opened. This review was retired, so it answers on no page. The page shows the file's current review, if it has one.",
    BADGE_RETIRED: "review retired",
    NEEDS_AGENT: "Needs an agent to reopen. No agent is attached.",
    NO_MATCHES: "Nothing matches that search.",
    RESTARTED: "Lahe restarted, reload this page.",
    RELOAD: "Reload",
    NOT_RUNNING: "Lahe is not running. Ask an agent to open the lahe library.",
    EMPTY: "No reviews yet. Documents you review in Lahe show up here.",
    LOADING: "Loading the Library.",
    STAR: "Star",
    UNSTAR: "Remove the star",
    STAR_FAILED: "Couldn't save the star: {why}. The star goes back.",
    STAR_NOT_RUNNING: "Lahe is not running",
    RENAME: "Rename",
    RENAME_FAILED: "Couldn't save the rename: {why}. The old name goes back.",
    OPENING_HANDOFF: 'Opening "{name}" in a new tab and handing it to {agent}.',
    OPENING: 'Opening "{name}" in a new tab.',
    OPENED_WAITING: '"{name}" is open in a new tab. Waiting for {agent} to start watching it.',
    DONE_AFTER_OPEN: '"{name}" is open in a new tab, and {agent} is watching it.',
    OPENED: '"{name}" is open in a new tab.',
    OPENED_QUEUE_FULL: "Opened. No agent was asked: too many hand-overs are waiting.",
    OPENED_NO_AGENT: "Opened. No agent is attached to watch it.",
    OPENED_NOT_WRITTEN: "Opened. No agent was asked: Lahe could not write the request down.",
    QUEUE_FULL: "No agent was asked: too many hand-overs are waiting.",
    URL_REFUSED: "Lahe answered with an address that is not on this computer, so the Library did not open it.",
    UNKNOWN_ERROR: "Something went wrong.",
    CONFIRM_TITLE: "Another agent is on this session.",
    CONFIRM_BODY: '"{name}" belongs to session "{session}". Handing it to {agent} moves the whole session and stops the other agent.',
    CONFIRM_BODY_LAUNCH: '"{name}" belongs to session "{session}". A new agent takes the whole session over and stops the other agent.',
    CONFIRM_MOVES: "These reviews move with it:",
    CONFIRM_MOVE: "Move the session",
    CONFIRM_READ: "Just open it to read",
    CONFIRM_CANCEL: "Cancel",
    STARS_UNREADABLE: "Stars can't change right now: the Library's saved stars file can't be read. Lahe leaves the file as it is."
  };
  var TOKEN_MISSING = "The Library token is missing. Reload this page.";
  var LIST_UNREADABLE = "The helper sent a list the page cannot read.";
  var PAGES_LABEL = "Pages";
  function fill(template, values) {
    return template.replace(/\{(\w+)\}/g, (blank, key) => Object.hasOwn(values, key) ? String(values[key]) : blank);
  }
  function plural(count2, one, many) {
    return String(count2) + " " + (count2 === 1 ? one : many);
  }
  function withoutFinalPeriod(text2) {
    return text2.replace(/[.\s]+$/, "");
  }

  // src/browser/library-page/agents.ts
  function agentLabel(agent) {
    return agent.name === null || agent.name === "" ? agent.session : agent.name;
  }
  function liveAgent(attached) {
    if (attached === null || attached.session === "" || !attached.watching || attached.closed) return null;
    return { session: attached.session, name: agentLabel(attached) };
  }
  function headerView(library) {
    const attached = library?.attached ?? null;
    const direct = library?.launchesDirectly === true;
    const live = liveAgent(attached);
    if (live !== null) return { attached: true, text: fill(TEXT.AGENT_ATTACHED, { agent: live.name }) };
    if (attached !== null && !attached.closed && attached.session !== "") {
      const stopped = direct ? TEXT.AGENT_STOPPED_DIRECT : TEXT.AGENT_STOPPED;
      return { attached: false, text: fill(stopped, { agent: agentLabel(attached) }) };
    }
    return { attached: false, text: direct ? TEXT.AGENT_NONE_DIRECT : TEXT.AGENT_NONE };
  }
  function agentPhrase(agent, cardTitle, library, place2) {
    const attached = library.attached;
    const label = agentLabel(agent);
    if (attached !== null && attached.session !== "" && agent.session === attached.session) {
      return fill(TEXT.WATCH_LIBRARY_AGENT, { agent: label });
    }
    if (label === cardTitle) return place2 === "start" ? TEXT.WATCH_OWN_START : TEXT.WATCH_OWN;
    return label;
  }
  function watchText(session, cardTitle, library, time, place2) {
    const watching = session.watching;
    if (watching !== null) {
      const agent2 = agentPhrase(watching, cardTitle, library, place2);
      if (watching.state === "working") return fill(TEXT.WATCH_WORKING, { agent: agent2, time: time(watching.last_active) });
      return fill(TEXT.WATCH_LISTENING, { agent: agent2 });
    }
    const away = session.away;
    if (away === null) return TEXT.WATCH_NONE;
    const agent = agentPhrase(away, cardTitle, library, place2);
    if (away.last_active === null || away.last_active === "") return fill(TEXT.WATCH_AWAY_NO_TIME, { agent });
    return fill(TEXT.WATCH_AWAY, { agent, time: time(away.last_active) });
  }
  function handoffFor(session, stateDir) {
    const name = session.legacy || session.nameFromPage || session.name === "" ? null : session.name;
    return handoffMessage({
      from: "library",
      sessionId: session.legacy ? null : session.id,
      name,
      stateDir: stateDir === "" ? null : stateDir,
      request: null
    });
  }

  // src/contract/review-write.ts
  var LOOPBACK_ORIGIN_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
  var ORIGIN_PATTERN = new RegExp(
    "^(https?)://(" + LOOPBACK_ORIGIN_HOSTS.map((host) => host.replace(/[.[\]]/g, "\\$&")).join("|") + ")(?::(0|[1-9][0-9]{0,4}))?$"
  );

  // src/contract/helper-address.ts
  var DEFAULT_PORT = 7817;
  var DEFAULT_HOST = "127.0.0.1";
  var DEFAULT_HELPER_ORIGIN = "http://" + DEFAULT_HOST + ":" + String(DEFAULT_PORT);

  // src/contract/site-addresses.ts
  var PAGES = {
    PORT: 1483,
    PORT_ENV: "LAHE_PAGES_PORT",
    SUFFIX: "lahe.localhost",
    PRINTED_ENDING: "lahe.localhost",
    PRINTED_ENDING_REASON: "every browser treats .localhost names as this computer and as secure, with no setup",
    PORT_FREE_OFF_REASON: "the port-80 forward is not set up",
    LAHE_NAMES_OFF_REASON: "the .lahe option is not set up",
    LIBRARY_NAME: "library",
    MAX_LABELS: 4,
    LABEL_MAX: 63,
    NAME_MAX: 150,
    RESERVED_NAMES: ["library", "lahe", "www", "api"],
    MODE_SITES: "sites",
    CORP: "same-origin"
  };
  var SITE_LABEL = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  function isSiteLabel(value) {
    return typeof value === "string" && value.length > 0 && value.length <= PAGES.LABEL_MAX && SITE_LABEL.test(value);
  }
  function isSiteName(value) {
    if (typeof value !== "string" || value === "" || value.length > PAGES.NAME_MAX) return false;
    const labels = value.split(".");
    return labels.length <= PAGES.MAX_LABELS && labels.every((label) => isSiteLabel(label));
  }

  // src/browser/library-page/addresses.ts
  function plainHttp(value) {
    if (typeof value !== "string" || value === "") return null;
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      return null;
    }
    return parsed.protocol === "http:" && parsed.username === "" && parsed.password === "" ? parsed : null;
  }
  function isLoopbackHttpUrl(value) {
    const parsed = plainHttp(value);
    return parsed !== null && LOOPBACK_ORIGIN_HOSTS.some((host) => host === parsed.hostname);
  }
  function isLaheSiteUrl(value) {
    const host = plainHttp(value)?.hostname;
    const suffix = "." + PAGES.SUFFIX;
    return host?.endsWith(suffix) === true && isSiteName(host.slice(0, -suffix.length));
  }
  function addressLink(value) {
    if (!isLaheSiteUrl(value)) return null;
    const parsed = new URL(value);
    let path = parsed.pathname;
    try {
      path = decodeURIComponent(parsed.pathname);
    } catch {
      path = parsed.pathname;
    }
    return { href: value, text: parsed.host + path };
  }

  // src/browser/library-page/state.ts
  var DRAW_STEP = 60;
  function initialState() {
    return {
      list: { kind: "loading" },
      query: "",
      project: "",
      showMissing: false,
      shown: DRAW_STEP,
      folds: /* @__PURE__ */ new Map(),
      searchFolds: /* @__PURE__ */ new Map(),
      wholeCards: /* @__PURE__ */ new Set(),
      pagesOpen: /* @__PURE__ */ new Set(),
      menu: null,
      panel: null,
      dialog: null,
      banner: null,
      opening: /* @__PURE__ */ new Set(),
      notes: /* @__PURE__ */ new Map(),
      starPending: /* @__PURE__ */ new Set(),
      stars: /* @__PURE__ */ new Map(),
      renaming: null,
      drafts: /* @__PURE__ */ new Map(),
      names: /* @__PURE__ */ new Map(),
      renameNotes: /* @__PURE__ */ new Map()
    };
  }
  function withKey(map, key, value) {
    return new Map(map).set(key, value);
  }
  function withoutKey(map, key) {
    if (!map.has(key)) return map;
    const next = new Map(map);
    next.delete(key);
    return next;
  }
  function withMember(set, member, wanted) {
    if (set.has(member) === wanted) return set;
    const next = new Set(set);
    if (wanted) next.add(member);
    else next.delete(member);
    return next;
  }
  function errorText(message, remedy) {
    const said = [message, remedy].filter((part) => part !== null && part !== "").join(" ");
    return said === "" ? TEXT.UNKNOWN_ERROR : said;
  }
  function listStateFor(answer) {
    if (answer.ok) return { kind: "ok" };
    if (answer.reason === "no-answer") return { kind: "not-running" };
    if (answer.status === 401) return { kind: "restarted" };
    return { kind: "failed", why: errorText(answer.message, answer.remedy) };
  }
  function withFetch(state, answer) {
    const list2 = listStateFor(answer);
    const was = state.list;
    if (was.kind === list2.kind && (was.kind !== "failed" || list2.kind === "failed" && was.why === list2.why)) return state;
    return { ...state, list: list2 };
  }
  function shouldPoll(state) {
    return state.list.kind !== "restarted";
  }
  function stillKept(kept, listNumber) {
    const left = [...kept].filter(([, entry]) => entry.untilList === null || listNumber < entry.untilList);
    return left.length === kept.size ? kept : new Map(left);
  }
  function afterList(state, listNumber) {
    const stars = stillKept(state.stars, listNumber);
    const names = stillKept(state.names, listNumber);
    return stars === state.stars && names === state.names ? state : { ...state, stars, names };
  }
  function withQuery(state, query) {
    return query === state.query ? state : { ...state, query, shown: DRAW_STEP, searchFolds: /* @__PURE__ */ new Map() };
  }
  function withProject(state, project) {
    return project === state.project ? state : { ...state, project, shown: DRAW_STEP };
  }
  function withShowMissing(state, shown) {
    return shown === state.showMissing ? state : { ...state, showMissing: shown };
  }
  function withMoreDrawn(state) {
    return { ...state, shown: state.shown + DRAW_STEP };
  }
  function withExpanded(state, cardId, open) {
    const searching = state.query.trim() !== "";
    const folds = searching ? state.searchFolds : state.folds;
    if (folds.get(cardId) === open) return state;
    const next = withKey(folds, cardId, open);
    return searching ? { ...state, searchFolds: next } : { ...state, folds: next };
  }
  function withCardMore(state, cardId, whole) {
    const wholeCards = withMember(state.wholeCards, cardId, whole);
    return wholeCards === state.wholeCards ? state : { ...state, wholeCards };
  }
  function withPagesOpen(state, reviewId, open) {
    const pagesOpen = withMember(state.pagesOpen, reviewId, open);
    return pagesOpen === state.pagesOpen ? state : { ...state, pagesOpen };
  }
  function withMenu(state, reviewId) {
    return reviewId === state.menu ? state : { ...state, menu: reviewId };
  }
  function withPanel(state, reviewId, reason = "no_agent") {
    const panel = state.panel;
    if (reviewId === null) return panel === null ? state : { ...state, panel: null };
    if (panel?.review === reviewId && panel.reason === reason && panel.copied === null) return state;
    return { ...state, panel: { review: reviewId, reason, copied: null } };
  }
  function withCopied(state, reviewId, copied) {
    const panel = state.panel;
    if (panel?.review !== reviewId || panel.copied === copied) return state;
    return { ...state, panel: { ...panel, copied } };
  }
  function withDialog(state, reviewId, action = "open") {
    const dialog = state.dialog;
    if (reviewId === null) return dialog === null ? state : { ...state, dialog: null };
    if (dialog?.review === reviewId && dialog.action === action) return state;
    return { ...state, dialog: { review: reviewId, action } };
  }
  function withNote(state, reviewId, note, now) {
    const written = {
      text: note.text,
      tone: note.tone,
      at: now,
      requestId: note.requestId ?? null,
      waitsFor: note.waitsFor ?? null,
      untilAnswered: note.untilAnswered ?? false
    };
    return { ...state, notes: withKey(state.notes, reviewId, written) };
  }
  function isOpening(state, reviewId) {
    return state.opening.has(reviewId);
  }
  function targetKey(target) {
    switch (target.kind) {
      case "review":
        return "review:" + target.review;
      case "session":
        return "session:" + target.session;
    }
  }
  function sameField(a, b) {
    return targetKey(a) === targetKey(b) && (a.kind !== "session" || b.kind === "session" && a.card === b.card);
  }
  function beginEdit(state, target) {
    return state.renaming !== null && sameField(state.renaming, target) ? state : { ...state, renaming: target };
  }
  function withDraft(state, target, typed) {
    const key = targetKey(target);
    return state.drafts.get(key) === typed ? state : { ...state, drafts: withKey(state.drafts, key, typed) };
  }
  function cancelEdit(state) {
    if (state.renaming === null) return state;
    return { ...state, renaming: null, drafts: withoutKey(state.drafts, targetKey(state.renaming)) };
  }
  function forgetDraft(state, target) {
    const drafts = withoutKey(state.drafts, targetKey(target));
    return drafts === state.drafts ? state : { ...state, drafts };
  }
  function nameToSend(typed, current, original) {
    const name = typed.trim();
    if (name === "" || name === current) return null;
    return name === original ? "" : name;
  }

  // src/browser/library-page/answers.ts
  function tabFor(answer) {
    if (!answer.ok) return { tab: { kind: "close" }, result: answer };
    const url = answer.body["url"];
    if (isLoopbackHttpUrl(url) || isLaheSiteUrl(url)) return { tab: { kind: "go", url }, result: answer };
    const queued = url === null || url === void 0;
    return { tab: { kind: "close" }, result: queued ? answer : { ok: false, reason: "bad-address" } };
  }
  function nonEmpty(value) {
    return typeof value === "string" && value !== "" ? value : null;
  }
  function nameOfReview(entry, reviewId) {
    return nonEmpty(entry?.review.display_name) ?? reviewId;
  }
  function requestAgent(library, reviewId) {
    return nonEmpty(library.byReview.get(reviewId)?.review.request?.by_name) ?? liveAgent(library.attached)?.name ?? "the agent";
  }
  function clearRow(state, reviewId) {
    return {
      ...state,
      notes: withoutKey(state.notes, reviewId),
      panel: state.panel?.review === reviewId ? null : state.panel,
      dialog: state.dialog?.review === reviewId ? null : state.dialog
    };
  }
  function warn(state, reviewId, text2, now) {
    return withNote(state, reviewId, { text: text2, tone: "warn" }, now);
  }
  function alreadyWaiting(state, reviewId, agent, now) {
    return withNote(state, reviewId, { text: fill(TEXT.ALREADY_WAITING, { agent }), tone: "info", untilAnswered: true }, now);
  }
  function refused(state, library, reviewId, action, failed, now) {
    if (failed.reason === "no-answer" || failed.status === 401) return withFetch(state, failed);
    const code = (wanted) => failed.code === wanted;
    if (code("PROTO_CONFIRM_NEEDED")) return withDialog(state, reviewId, action);
    if (code("PROTO_NO_AGENT")) return withPanel(state, reviewId, "no_agent");
    if (code("PROTO_REQUEST_PENDING")) return alreadyWaiting(state, reviewId, requestAgent(library, reviewId), now);
    if (code("PROTO_QUEUE_FULL")) return warn(state, reviewId, TEXT.QUEUE_FULL, now);
    return warn(state, reviewId, errorText(failed.message, failed.remedy), now);
  }
  function beginOpen(state, library, reviewId, sent) {
    const entry = library.byReview.get(reviewId);
    const agent = liveAgent(library.attached);
    const banner = entry === void 0 || !sent.tab ? null : { kind: "opening", review: reviewId, name: nameOfReview(entry, reviewId), agent: sent.handoff && agent !== null ? agent.name : null };
    return { ...clearRow(state, reviewId), opening: withMember(state.opening, reviewId, true), banner };
  }
  function openedBanner(library, reviewId, handedTo, requestId) {
    const entry = library.byReview.get(reviewId);
    const name = nameOfReview(entry, reviewId);
    if (handedTo === null) return { kind: "opened", name };
    if (requestId !== null) return { kind: "asked", review: reviewId, name, agent: handedTo, requestId };
    const agent = liveAgent(library.attached);
    const watched = agent !== null && entry?.session.watching?.session === agent.session;
    return watched ? { kind: "watched", name, agent: handedTo } : { kind: "opened", name };
  }
  function afterOpen(state, library, reviewId, result, now) {
    const opening = state.banner?.kind === "opening" && state.banner.review === reviewId ? state.banner : null;
    let next = { ...state, banner: null, opening: withMember(state.opening, reviewId, false) };
    if (!result.ok) {
      if (result.reason === "bad-address") return warn(next, reviewId, TEXT.URL_REFUSED, now);
      return refused(next, library, reviewId, "open", result, now);
    }
    const body = result.body;
    const heldBy = body["held_by"];
    const heldName = isJsonObject(heldBy) ? heldBy["name"] : null;
    if (typeof heldName === "string") next = withNote(next, reviewId, { text: fill(TEXT.OPENED_RAIL_HELD, { name: heldName }), tone: "info" }, now);
    const held = isJsonObject(heldBy);
    if (body["retired"] === true && !held) next = withNote(next, reviewId, { text: TEXT.OPENED_RETIRED, tone: "info" }, now);
    if (body["not_asked"] === "queue_full") return warn(next, reviewId, TEXT.OPENED_QUEUE_FULL, now);
    if (body["not_asked"] === "no_agent") return warn(next, reviewId, TEXT.OPENED_NO_AGENT, now);
    if (body["not_asked"] === "not_written") return warn(next, reviewId, TEXT.OPENED_NOT_WRITTEN, now);
    const url = nonEmpty(body["url"]);
    const requestId = nonEmpty(body["request_id"]);
    if (body["not_asked"] === "request_pending" && url !== null) {
      next = alreadyWaiting(next, reviewId, requestAgent(library, reviewId), now);
      return { ...next, banner: { kind: "opened", name: nameOfReview(library.byReview.get(reviewId), reviewId) } };
    }
    if (url === null) {
      if (requestId === null) return next;
      const agent = liveAgent(library.attached)?.name ?? "the agent";
      return withNote(next, reviewId, { text: fill(TEXT.WAITING, { agent }), tone: "info", waitsFor: "pickup", requestId }, now);
    }
    return { ...next, banner: openedBanner(library, reviewId, opening?.agent ?? null, requestId) };
  }
  function popupBlocked(state, reviewId, now) {
    return warn(state, reviewId, TEXT.POPUP_BLOCKED, now);
  }
  function afterRequest(state, library, reviewId, action, answer, now) {
    const next = clearRow(state, reviewId);
    if (!answer.ok) return refused(next, library, reviewId, action, answer, now);
    const agent = liveAgent(library.attached)?.name ?? "the agent";
    const body = answer.body;
    const requestId = nonEmpty(body["request_id"]);
    if (typeof body["launched"] === "boolean") {
      const said = nonEmpty(body["text"]) ?? TEXT.LAUNCHING;
      return withNote(next, reviewId, { text: said, tone: body["launched"] ? "ok" : "warn", requestId }, now);
    }
    if (body["request_id"] === null) return withNote(next, reviewId, { text: fill(TEXT.ALREADY_HAS, { agent }), tone: "ok" }, now);
    return withNote(next, reviewId, { text: fill(TEXT.WAITING, { agent }), tone: "info", waitsFor: action, requestId }, now);
  }
  function beginStar(state, reviewId) {
    return { ...state, starPending: withMember(state.starPending, reviewId, true) };
  }
  function whyNotSaved(failed) {
    if (failed.reason === "no-answer") return TEXT.STAR_NOT_RUNNING;
    return withoutFinalPeriod(nonEmpty(failed.remedy) ?? nonEmpty(failed.message) ?? TEXT.UNKNOWN_ERROR);
  }
  function afterStar(state, reviewId, starred, answer, now, nextList) {
    const next = { ...state, starPending: withMember(state.starPending, reviewId, false) };
    if (answer.ok) {
      return { ...next, stars: withKey(next.stars, reviewId, { value: starred, untilList: nextList }), notes: withoutKey(next.notes, reviewId) };
    }
    if (answer.reason === "refused" && answer.status === 401) return withFetch(next, answer);
    return warn(next, reviewId, fill(TEXT.STAR_FAILED, { why: whyNotSaved(answer) }), now);
  }
  function cleanName(name) {
    const trimmed = name.trim();
    return trimmed === "" ? null : trimmed;
  }
  function withoutRenameNote(state, target) {
    switch (target.kind) {
      case "session": {
        const renameNotes = withoutKey(withoutKey(state.renameNotes, target.session), target.session + ":earlier");
        return { ...state, renameNotes };
      }
      case "review": {
        const prefix = TEXT.RENAME_FAILED.slice(0, TEXT.RENAME_FAILED.indexOf("{"));
        const stale = state.notes.get(target.review)?.text.startsWith(prefix) === true;
        return stale ? { ...state, notes: withoutKey(state.notes, target.review) } : state;
      }
    }
  }
  function beginRename(state, target, name) {
    const key = targetKey(target);
    const next = withoutRenameNote(state, target);
    const open = next.renaming !== null && targetKey(next.renaming) === key;
    return {
      ...next,
      renaming: open ? null : next.renaming,
      drafts: next.drafts.has(key) ? next.drafts : withKey(next.drafts, key, name),
      names: withKey(next.names, key, { value: cleanName(name), untilList: null })
    };
  }
  function afterRename(state, target, sent, answer, now, nextList) {
    const key = targetKey(target);
    const pending = state.names.get(key);
    if (pending === void 0 || pending.value !== cleanName(sent)) return state;
    if (answer.ok) {
      const value = Object.hasOwn(answer.body, "name") ? nonEmpty(answer.body["name"]) : pending.value;
      const editing = state.renaming !== null && targetKey(state.renaming) === key;
      const next = withoutRenameNote(state, target);
      return {
        ...next,
        notes: target.kind === "review" ? withoutKey(next.notes, target.review) : next.notes,
        names: withKey(next.names, key, { value, untilList: nextList }),
        drafts: editing ? next.drafts : withoutKey(next.drafts, key)
      };
    }
    const back = { ...state, names: withoutKey(state.names, key) };
    if (answer.reason === "refused" && answer.status === 401) return withFetch(back, answer);
    const said = fill(TEXT.RENAME_FAILED, { why: whyNotSaved(answer) });
    switch (target.kind) {
      case "review":
        return warn(back, target.review, said, now);
      case "session":
        return {
          ...back,
          renameNotes: withKey(back.renameNotes, target.card, said),
          folds: withKey(back.folds, target.card, true),
          searchFolds: withoutKey(back.searchFolds, target.card)
        };
    }
  }

  // src/browser/library-page/clicks.ts
  function decide(library, state, reviewId, action, choice = {}) {
    const entry = library?.byReview.get(reviewId);
    if (library === null || entry === void 0 || entry.review.openable === "missing") return { kind: "none" };
    if (isOpening(state, reviewId)) return { kind: "none" };
    const { review, session } = entry;
    const agent = liveAgent(library.attached);
    const viaAgent = review.openable === "via-agent";
    const waiting = review.request?.state === "waiting";
    const watching = session.watching;
    const watchedByOther = watching !== null && agent !== null && watching.session !== agent.session;
    const confirmed = choice.confirmed === true;
    const by = review.request?.by_name ?? "";
    const already = { kind: "already", text: fill(TEXT.ALREADY_WAITING, { agent: by === "" ? agent?.name ?? "the agent" : by }) };
    if (action === "open") {
      if (viaAgent && agent === null) return { kind: "handoff" };
      if (choice.read === true && !viaAgent) return { kind: "open", tab: true, body: { review: reviewId, handoff: false, confirmed: false } };
      if (viaAgent && waiting) return already;
      const handoff = agent !== null && !waiting;
      if (handoff && watchedByOther && !confirmed) return { kind: "confirm", action };
      return { kind: "open", tab: !viaAgent, body: { review: reviewId, handoff, confirmed } };
    }
    const launchesHere = action === "launch" && library.launchesDirectly;
    if (!launchesHere && agent === null) return { kind: "handoff" };
    if (waiting) return already;
    if ((launchesHere ? watching !== null : watchedByOther) && !confirmed) return { kind: "confirm", action };
    return { kind: "request", body: { review: reviewId, action, confirmed } };
  }

  // src/browser/library-page/copy-text.ts
  function focusAgain(target) {
    if (target === null || !("focus" in target) || typeof target.focus !== "function") return;
    try {
      Reflect.apply(target.focus, target, [{ preventScroll: true }]);
    } catch {
      return;
    }
  }
  function copyViaField(document2, text2) {
    const body = document2?.body;
    if (!document2 || !body) return false;
    const before = document2.activeElement;
    const field = document2.createElement("textarea");
    field.value = text2;
    field.setAttribute("readonly", "");
    field.setAttribute("aria-hidden", "true");
    field.setAttribute("tabindex", "-1");
    Object.assign(field.style, { position: "fixed", top: "0", left: "-9999px", opacity: "0" });
    body.appendChild(field);
    let copied = false;
    try {
      field.focus({ preventScroll: true });
      field.select();
      field.setSelectionRange(0, text2.length);
      copied = document2.execCommand("copy");
    } catch {
      copied = false;
    }
    field.remove();
    focusAgain(before);
    return copied;
  }
  function copyText(text2, place2) {
    const { clipboard, document: document2 } = place2;
    if (clipboard === void 0) return Promise.resolve(copyViaField(document2, text2));
    let written;
    try {
      written = clipboard.writeText(text2);
    } catch {
      return Promise.resolve(copyViaField(document2, text2));
    }
    return written.then(
      () => true,
      () => copyViaField(document2, text2)
    );
  }

  // src/browser/library-page/blocks.ts
  function createBlockDrawer() {
    const drawn = /* @__PURE__ */ new WeakMap();
    return {
      sync: (parent, blocks) => {
        const there = /* @__PURE__ */ new Map();
        for (const child of parent.childNodes) {
          const record = drawn.get(child);
          if (record === void 0) continue;
          const same = there.get(record.key);
          if (same === void 0) there.set(record.key, [record]);
          else same.push(record);
        }
        const wanted = blocks.map((block) => {
          const record = there.get(block.key)?.shift();
          if (record?.drawnFrom === block.drawnFrom) return { block, node: record.node };
          const node = block.draw();
          drawn.set(node, { key: block.key, drawnFrom: block.drawnFrom, node });
          return { block, node };
        });
        const kept = new Set(wanted.map((entry) => entry.node));
        for (const child of [...parent.childNodes]) {
          if (!kept.has(child)) child.remove();
        }
        let next = parent.firstChild;
        for (const { node } of wanted) {
          if (node === next) next = node.nextSibling;
          else parent.insertBefore(node, next);
        }
        for (const { block, node } of wanted) block.fill?.(node);
      }
    };
  }

  // src/browser/library-page/elements.ts
  function element(tag, attributes, children = []) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === null || value === false) continue;
      node.setAttribute(name, value === true ? "" : value);
    }
    node.append(...children.filter((child) => child !== null));
    return node;
  }
  function button(label, attributes) {
    return element("button", { type: "button", class: "lib-btn", ...attributes }, [label]);
  }
  function breakAtSlashes(path) {
    return path.split("/").flatMap((part, i, all) => i < all.length - 1 ? [part + "/", document.createElement("wbr")] : [part]);
  }

  // src/browser/library-page/draw-row.ts
  function rowDrawnFrom(row) {
    return row.name.editing === null ? JSON.stringify(row) : "editing";
  }
  function waitingMark(text2) {
    return element("span", { class: "lib-waiting" }, [element("span", { class: "lib-dot", "aria-hidden": "true" }), text2]);
  }
  function actionButton(row, action, label, state, primary) {
    return button(label, {
      "data-act": action,
      "data-review": row.id,
      "data-key": row.id + ":" + action,
      "data-primary": primary ? "true" : null,
      "aria-busy": state.busy ? "true" : null,
      title: state.reason,
      disabled: !state.enabled
    });
  }
  function nameLine(row) {
    const { name } = row;
    const label = TEXT.RENAME + ": ";
    if (name.editing !== null) {
      return element("p", { class: "lib-name lib-rename" }, [
        element("input", {
          type: "text",
          class: "lib-rename-input",
          "data-rename": row.id,
          "data-key": row.id + ":rename-input",
          "data-current": name.text,
          "data-original": name.original,
          value: name.editing.typed,
          maxlength: "80",
          "aria-label": label + name.original,
          placeholder: name.original
        })
      ]);
    }
    return element("p", { class: "lib-name-line" }, [
      element(
        "button",
        {
          type: "button",
          class: "lib-name",
          "data-act": "rename",
          "data-review": row.id,
          "data-key": row.id + ":rename",
          "aria-label": label + name.text,
          title: TEXT.RENAME
        },
        [name.text]
      )
    ]);
  }
  function facts(row) {
    const span = (text2) => text2 === null ? null : element("span", {}, [text2]);
    return element("div", { class: "lib-facts" }, [
      span(row.lastText),
      span(row.sessionText),
      row.waitingText === null ? null : waitingMark(row.waitingText),
      span(row.commentsText),
      span(row.asOfText),
      ...row.badges.map((badge) => element("span", { class: "lib-badge", "data-badge": badge.kind }, [badge.text])),
      span(row.foldedText)
    ]);
  }
  function pageList(row) {
    const toggle = row.pagesToggle;
    if (toggle === null) return [];
    const opener = element("p", { class: "lib-line" }, [
      button(toggle.text, {
        "data-act": "pages",
        "data-review": row.id,
        "data-key": row.id + ":pages",
        "data-quiet": "true",
        "data-disclosure": "true",
        "aria-expanded": toggle.expanded ? "true" : "false"
      })
    ]);
    if (row.pages.length === 0) return [opener];
    const items = row.pages.map(
      (page) => element("li", {}, [
        element("span", {}, [page.title]),
        page.title === page.path ? null : element("span", { class: "lib-path" }, [page.path])
      ])
    );
    return [opener, element("ul", { class: "lib-pages", "aria-label": PAGES_LABEL }, items)];
  }
  function handoffButton(row) {
    return button(TEXT.COPY_HANDOFF, { "data-act": "handoff", "data-review": row.id, "data-key": row.id + ":handoff", "data-quiet": "true" });
  }
  function noteLine(row) {
    const { note } = row;
    if (note === null) return null;
    return element("p", { class: "lib-note", "data-tone": note.tone, "data-busy": note.busy ? "true" : "false" }, [
      element("span", { class: "lib-mark", "aria-hidden": "true" }),
      element("span", { class: "lib-note-text" }, [note.text]),
      note.copyHandoff ? handoffButton(row) : null
    ]);
  }
  function mainColumn(row) {
    const address = row.address;
    return element("div", { class: "lib-row-main" }, [
      nameLine(row),
      row.name.renamed ? element("p", { class: "lib-original" }, [row.name.original]) : null,
      row.path === "" ? null : element("p", { class: "lib-where", title: row.pathTitle === "" ? null : row.pathTitle }, breakAtSlashes(row.path)),
      address === null ? null : element("p", { class: "lib-address" }, [
        element(
          "a",
          { href: address.href, target: "_blank", rel: "noopener noreferrer", "data-act-link": "address", "data-review": row.id },
          [address.text]
        )
      ]),
      facts(row),
      ...pageList(row),
      ...row.notices.map((notice) => element("p", { class: "lib-line", "data-tone": notice.tone }, [notice.text])),
      noteLine(row),
      row.offerHandoff ? element("p", { class: "lib-line" }, [handoffButton(row)]) : null
    ]);
  }
  function starButton(row) {
    const label = row.star.on ? TEXT.UNSTAR : TEXT.STAR;
    return element(
      "button",
      {
        type: "button",
        class: "lib-star",
        "data-act": "star",
        "data-review": row.id,
        "data-key": row.id + ":star",
        "aria-pressed": row.star.on ? "true" : "false",
        "aria-label": label,
        title: label,
        "aria-busy": row.star.pending ? "true" : null,
        disabled: row.star.pending
      },
      [row.star.on ? "\u2605" : "\u2606"]
    );
  }
  function actions(row) {
    const { open, pickup, launch, handTo } = row.buttons;
    const kids = [actionButton(row, "open", TEXT.OPEN, open, true)];
    if (handTo !== null) {
      const menuId = "lib-menu-" + row.id;
      kids.push(
        element("div", { class: "lib-menu" }, [
          button(TEXT.HAND_TO, {
            "data-act": "menu",
            "data-review": row.id,
            "data-key": row.id + ":menu",
            "aria-haspopup": "true",
            "aria-expanded": handTo.expanded ? "true" : "false",
            "aria-controls": handTo.expanded ? menuId : null,
            "aria-busy": handTo.busy ? "true" : null,
            title: handTo.reason,
            disabled: !handTo.enabled
          }),
          handTo.expanded ? element("div", { class: "lib-menu-list", id: menuId, role: "group", "aria-label": TEXT.HAND_TO }, [
            actionButton(row, "pickup", TEXT.PICKUP, pickup, false),
            actionButton(row, "launch", TEXT.LAUNCH, launch, false)
          ]) : null
        ])
      );
    }
    return element("div", { class: "lib-acts" }, kids);
  }
  function handoffPanel(row) {
    const { panel } = row;
    if (panel === null) return null;
    const message = panel.message;
    return element("div", { class: "lib-panel", role: "region", "aria-label": TEXT.COPY_HANDOFF }, [
      element("p", {}, [panel.intro]),
      message === null ? null : element("pre", {}, [message]),
      element("div", { class: "lib-panel-acts" }, [
        message === null ? null : button(TEXT.COPY, { "data-act": "copy", "data-review": row.id, "data-key": row.id + ":copy", "data-primary": "true" }),
        button(TEXT.CLOSE, { "data-act": "close-panel", "data-review": row.id, "data-key": row.id + ":close" }),
        panel.copyStatus === null ? null : element("span", { class: "lib-copy-status", role: "status" }, [panel.copyStatus])
      ])
    ]);
  }
  function drawRow(row) {
    return element("li", { "data-review": row.id }, [
      element("div", { class: "lib-row" }, [starButton(row), mainColumn(row), actions(row), handoffPanel(row)])
    ]);
  }

  // src/browser/library-page/draw-page.ts
  function setText(node, text2) {
    if (node.textContent !== text2) node.textContent = text2;
  }
  function setAttribute(node, name, value) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  function fixed(key, drawnFrom, draw) {
    return { key, drawnFrom, draw };
  }
  function rowBlock(row) {
    return fixed("row:" + row.id, rowDrawnFrom(row), () => drawRow(row));
  }
  function cardName(card) {
    const { name } = card;
    const key = "session:" + card.id;
    const label = TEXT.RENAME + ": ";
    if (name.editing !== null) {
      return element("span", { class: "lib-card-title" }, [
        element("input", {
          type: "text",
          class: "lib-rename-input",
          "data-rename": "session:" + card.session,
          "data-key": key + ":rename-input",
          "data-current": name.text,
          "data-original": name.original,
          value: name.editing.typed,
          maxlength: "80",
          "aria-label": label + name.original,
          placeholder: name.original
        })
      ]);
    }
    return element("span", { class: "lib-card-title" }, [
      card.canRename ? element(
        "button",
        {
          type: "button",
          class: "lib-card-name",
          "data-act": "rename-session",
          "data-session": card.session,
          "data-key": key + ":rename",
          "aria-label": label + name.text,
          title: TEXT.RENAME
        },
        [name.text]
      ) : element("span", {}, [name.text]),
      name.renamed ? element("span", { class: "lib-card-original" }, [name.original]) : null
    ]);
  }
  function cardHeader(card) {
    return element("summary", { "data-key": "card:" + card.id }, [
      element("span", { class: "lib-chev", "aria-hidden": "true" }),
      cardName(card),
      element("span", { class: "lib-card-meta" }, [
        ...card.projects.map((project) => element("span", { class: "lib-project" }, [project])),
        element("span", {}, [card.reviewsText]),
        card.watched ? element("span", { class: "lib-card-watch" }, [element("span", { class: "lib-badge", "data-badge": "watching" }, [card.watchText])]) : element("span", { class: "lib-card-watch" }, [card.watchText]),
        card.waitingText === null ? null : waitingMark(card.waitingText),
        element("span", {}, [card.lastText])
      ])
    ]);
  }
  function headerDrawnFrom(card) {
    if (card.name.editing !== null) return "editing";
    return JSON.stringify([card.name, card.canRename, card.projects, card.reviewsText, card.watched, card.watchText, card.waitingText, card.lastText]);
  }
  function createPageDrawer(elements2) {
    const { agent, project: projects, banner, main, dialog } = elements2;
    const blocks = createBlockDrawer();
    let bannerText = null;
    let dialogFrom = null;
    let projectNames = "";
    function rowList(rows) {
      return {
        key: "rows",
        drawnFrom: "",
        draw: () => element("ul", { class: "lib-rows" }),
        fill: (list2) => {
          blocks.sync(list2, rows.map(rowBlock));
        }
      };
    }
    function cardParts(card) {
      const parts = [fixed("header", headerDrawnFrom(card), () => cardHeader(card))];
      if (card.notes.length > 0) {
        parts.push(
          fixed(
            "notes",
            JSON.stringify(card.notes),
            () => element(
              "div",
              { class: "lib-card-notes" },
              card.notes.map((note) => element("p", { class: "lib-line", "data-tone": note.tone }, [note.text]))
            )
          )
        );
      }
      parts.push(rowList(card.rows));
      const more = card.more;
      if (more !== null) {
        parts.push(
          fixed(
            "more",
            JSON.stringify(more),
            () => element("p", { class: "lib-card-more" }, [
              button(more.text, {
                "data-act": "more",
                "data-card": card.id,
                "data-key": "more:" + card.id,
                "data-quiet": "true",
                "data-disclosure": "true",
                "aria-expanded": more.expanded ? "true" : "false"
              })
            ])
          )
        );
      }
      return parts;
    }
    function cardBlock(card) {
      return {
        key: "card:" + card.id,
        drawnFrom: "",
        draw: () => element("details", { class: "lib-card", "data-session": card.id }),
        fill: (node) => {
          if (node.hasAttribute("open") !== card.open) node.toggleAttribute("open", card.open);
          blocks.sync(node, cardParts(card));
        }
      };
    }
    function sectionBlock(section) {
      const subtitle = section.subtitle;
      return {
        key: "section:" + section.id,
        drawnFrom: "",
        draw: () => element("section", { class: "lib-section", "data-section": section.id }),
        fill: (node) => {
          blocks.sync(node, [
            fixed("heading", section.heading, () => element("h2", {}, [section.heading])),
            ...subtitle === null ? [] : [fixed("subtitle", subtitle, () => element("p", { class: "lib-section-sub" }, [subtitle]))],
            ...section.cards.map(cardBlock)
          ]);
        }
      };
    }
    function missingBlock(missing) {
      if (!missing.shown) {
        return fixed(
          "missing-toggle",
          missing.toggleText,
          () => element("p", { class: "lib-missing-toggle" }, [
            button(missing.toggleText, { "data-act": "show-missing", "data-key": "missing:toggle", "data-quiet": "true" })
          ])
        );
      }
      return {
        key: "section:missing",
        drawnFrom: "",
        draw: () => element("section", { class: "lib-section lib-missing", "data-section": "missing" }),
        fill: (node) => {
          blocks.sync(node, [
            fixed(
              "head",
              missing.heading,
              () => element("div", { class: "lib-section-head" }, [
                element("h2", {}, [missing.heading]),
                button(TEXT.HIDE, { "data-act": "hide-missing", "data-key": "missing:toggle", "data-quiet": "true" })
              ])
            ),
            rowList(missing.rows)
          ]);
        }
      };
    }
    function mainBlocks(view) {
      const list2 = [];
      const { notice, message } = view;
      if (notice !== null) list2.push(fixed("notice", notice, () => element("p", { class: "lib-notice" }, [notice])));
      if (message !== null) {
        list2.push(
          fixed(
            "message:" + message.kind,
            message.text,
            () => element(
              "p",
              {
                class: "lib-quiet",
                id: message.kind === "loading" ? "lahe-catalog-status" : null,
                "data-state": message.kind === "loading" ? null : message.kind
              },
              [message.text]
            )
          )
        );
      }
      list2.push(...view.sections.map(sectionBlock));
      if (view.missing !== null) list2.push(missingBlock(view.missing));
      if (view.unfinished) list2.push(fixed("sentinel", "", () => element("div", { "aria-hidden": "true" })));
      return list2;
    }
    function drawProjects(names, chosen) {
      const wanted = JSON.stringify(names);
      if (wanted !== projectNames) {
        projectNames = wanted;
        projects.replaceChildren(
          element("option", { value: "" }, [TEXT.ALL_PROJECTS]),
          ...names.map((name) => element("option", { value: name }, [name]))
        );
      }
      if (projects.value !== chosen) projects.value = chosen;
      if (projects.hidden !== (names.length === 0)) projects.hidden = names.length === 0;
    }
    function drawBanner(view) {
      if (view === null) {
        if (bannerText !== null) banner.replaceChildren();
        bannerText = null;
        return;
      }
      if (view.text === bannerText) return;
      bannerText = view.text;
      const kids = [element("p", {}, [view.text])];
      if (view.reload) kids.push(button(TEXT.RELOAD, { "data-act": "reload", "data-key": "banner:reload", "data-primary": "true" }));
      banner.replaceChildren(element("div", { class: "lib-banner-box", "data-tone": view.tone }, kids));
    }
    function dialogButton(view, act, label) {
      return button(label, {
        "data-act": act,
        "data-review": view.review,
        "data-action": view.action,
        "data-key": "dialog:" + act,
        "data-primary": act === "move" ? "true" : null,
        "data-quiet": act === "cancel" ? "true" : null
      });
    }
    function drawDialog(view) {
      if (view === null) {
        dialogFrom = null;
        if (dialog.open) dialog.close();
        if (dialog.firstChild !== null) dialog.replaceChildren();
        return;
      }
      const from = JSON.stringify(view);
      if (from === dialogFrom && dialog.open) return;
      dialogFrom = from;
      const move = dialogButton(view, "move", TEXT.CONFIRM_MOVE);
      const kids = [
        element("h2", { id: "lahe-catalog-confirm-title" }, [TEXT.CONFIRM_TITLE]),
        element("p", { class: "lib-dialog-status" }, [view.status]),
        element("p", { class: "lib-dialog-body" }, [view.body]),
        view.reviews.length === 0 ? null : element("ul", { class: "lib-dialog-list" }, view.reviews.map((name) => element("li", {}, [name]))),
        element("div", { class: "lib-dialog-acts" }, [
          move,
          view.canRead ? dialogButton(view, "read", TEXT.CONFIRM_READ) : null,
          dialogButton(view, "cancel", TEXT.CONFIRM_CANCEL)
        ])
      ];
      dialog.replaceChildren(...kids.filter((kid) => kid !== null));
      if (!dialog.open) dialog.showModal();
      move.focus();
    }
    return {
      draw: (view, project) => {
        setText(agent, view.agent.text);
        setAttribute(agent, "data-attached", view.agent.attached ? "true" : "false");
        setAttribute(elements2.search, "placeholder", TEXT.SEARCH_PLACEHOLDER);
        drawProjects(view.projects, project);
        drawBanner(view.banner);
        blocks.sync(main, mainBlocks(view));
        drawDialog(view.dialog);
      }
    };
  }

  // src/browser/library-page/focus.ts
  function selectionOf(node) {
    if (!(node instanceof HTMLInputElement)) return null;
    return { start: node.selectionStart, end: node.selectionEnd, direction: node.selectionDirection };
  }
  function createFocusKeeper(document2, mayFocusPage) {
    let held = null;
    let away = false;
    function give(wanted) {
      const target = document2.querySelector('[data-key="' + CSS.escape(wanted.key) + '"]');
      if (!(target instanceof HTMLElement) || target === document2.activeElement) return;
      target.focus({ preventScroll: !wanted.asked });
      if (!(target instanceof HTMLInputElement)) return;
      const selection = wanted.selection;
      if (selection === null) target.select();
      else target.setSelectionRange(selection.start, selection.end, selection.direction ?? "none");
    }
    function settle() {
      const wanted = held;
      if (wanted === null || away) return;
      held = null;
      if (mayFocusPage()) give(wanted);
    }
    const back = () => {
      if (!away) return;
      away = false;
      settle();
    };
    document2.defaultView?.addEventListener("focus", back);
    document2.addEventListener("pointerdown", back, true);
    document2.addEventListener("keydown", back, true);
    return {
      ask: (key) => {
        held = { key, asked: true, selection: null };
      },
      around: (draw) => {
        const active = document2.activeElement;
        const key = active?.getAttribute("data-key") ?? null;
        const selection = selectionOf(active);
        draw();
        if (held === null && key !== null && document2.activeElement !== active) held = { key, asked: false, selection };
        settle();
      },
      awayInTab: () => {
        away = true;
      }
    };
  }

  // src/contract/headers.ts
  var HEADER = {
    CLIENT: "x-lahe-client",
    TOKEN: "x-lahe-token",
    REQUEST_ID: "x-lahe-request-id",
    CONTENT_TYPE: "content-type",
    ORIGIN: "origin",
    HOST: "host",
    SEC_FETCH_SITE: "sec-fetch-site",
    SEC_FETCH_MODE: "sec-fetch-mode",
    SEC_FETCH_DEST: "sec-fetch-dest",
    CLI_SECRET: "x-lahe-cli-secret",
    PROOF_TS: "x-lahe-proof-ts",
    PROOF_NONCE: "x-lahe-proof-nonce",
    PROOF: "x-lahe-proof",
    PROOF_REPLY: "x-lahe-proof-reply"
  };
  var CLIENT_CATALOG = "catalog";
  var JSON_CONTENT_TYPE = "application/json";

  // src/browser/library-page/helper-client.ts
  var NO_ANSWER = { ok: false, reason: "no-answer" };
  function jsonObject(text2) {
    let value;
    try {
      value = JSON.parse(text2);
    } catch {
      return null;
    }
    return isJsonObject(value) ? value : null;
  }
  function refused2(received) {
    const error = jsonObject(received.text)?.["error"];
    const field = (name) => {
      const value = isJsonObject(error) ? error[name] : null;
      return typeof value === "string" ? value : null;
    };
    return { ok: false, reason: "refused", status: received.status, code: field("code"), message: field("message"), remedy: field("remedy") };
  }
  function createHelperClient(token, fetch) {
    const headers = { [HEADER.CLIENT]: CLIENT_CATALOG, [HEADER.TOKEN]: token };
    async function send(path, method, body) {
      const init = {
        method,
        headers: body === null ? headers : { ...headers, [HEADER.CONTENT_TYPE]: JSON_CONTENT_TYPE },
        credentials: "same-origin",
        cache: "no-store",
        ...body === null ? {} : { body: JSON.stringify(body) }
      };
      try {
        const response = await fetch(path, init);
        return { ok: response.ok, status: response.status, text: await response.text() };
      } catch {
        return null;
      }
    }
    return {
      list: async (since) => {
        const { path, method } = route("catalog.list");
        const asked = since === null ? path : path + "?since=" + encodeURIComponent(since);
        const received = await send(asked, method, null);
        if (received === null) return NO_ANSWER;
        return received.ok ? { ok: true, text: received.text } : refused2(received);
      },
      post: async (name, body) => {
        const { path, method } = route(name);
        const received = await send(path, method, body);
        if (received === null) return NO_ANSWER;
        return received.ok ? { ok: true, body: jsonObject(received.text) ?? {} } : refused2(received);
      }
    };
  }

  // src/browser/library-page/list-asker.ts
  function createListAsker(parts) {
    let asked = 0;
    let out = false;
    let stopped = false;
    let queued = [];
    let cancel = null;
    function ask(since) {
      asked += 1;
      return parts.ask(since);
    }
    async function round(since) {
      let answer = await ask(since);
      if (!answer.ok && answer.reason === "no-answer") answer = await ask(since);
      try {
        return await parts.take(answer, asked);
      } catch (error) {
        console.error(error);
        return "go-on";
      }
    }
    async function run(waiting) {
      out = true;
      let verdict = await round(parts.stamp());
      if (verdict === "again") verdict = await round(null);
      out = false;
      for (const done of waiting) done();
      const next = queued;
      queued = [];
      if (verdict === "stop") {
        stopped = true;
        for (const done of next) done();
      } else if (next.length > 0) {
        void run(next);
      } else {
        cancel = parts.later(() => {
          cancel = null;
          void run([]);
        });
      }
    }
    return {
      refresh: () => {
        if (stopped) return Promise.resolve();
        return new Promise((done) => {
          if (out) {
            queued.push(done);
            return;
          }
          cancel?.();
          cancel = null;
          void run([done]);
        });
      },
      nextNumber: () => asked + 1
    };
  }

  // src/domain/library-changes.ts
  function newestFirst(a, b) {
    const left = a ?? "";
    const right = b ?? "";
    return left === right ? 0 : left < right ? 1 : -1;
  }
  function reviewOrder(a, b) {
    return newestFirst(a.last, b.last) || (a.id < b.id ? 1 : -1);
  }
  function sessionOrder(a, b) {
    return newestFirst(a.last, b.last) || (a.id < b.id ? -1 : 1);
  }
  function changedReviews(held, change) {
    if (change.reviews.length === 0 && change.gone_reviews.length === 0) return held;
    const left = /* @__PURE__ */ new Set([...change.gone_reviews, ...change.reviews.map((review) => review.id)]);
    return [...held.filter((review) => !left.has(review.id)), ...change.reviews].sort(reviewOrder);
  }
  function changedSession(held, change) {
    return {
      id: change.id,
      name: change.name,
      name_from_page: change.name_from_page,
      custom_name: change.custom_name,
      projects: change.projects,
      watching: change.watching,
      away: change.away,
      last: change.last,
      reviews: changedReviews(held?.reviews ?? [], change)
    };
  }
  function applyChanges(held, changes) {
    const byId = new Map(held.map((session) => [session.id, session]));
    for (const id of changes.gone) byId.delete(id);
    for (const change of changes.sessions) byId.set(change.id, changedSession(byId.get(change.id), change));
    return [...byId.values()].sort(sessionOrder);
  }

  // src/browser/library-page/held-list.ts
  function hasRows(value) {
    return isJsonObject(value) && typeof value["id"] === "string" && Array.isArray(value["reviews"]) && value["reviews"].every((row) => isJsonObject(row) && typeof row["id"] === "string");
  }
  function isWhole(value) {
    return Array.isArray(value["sessions"]) && value["sessions"].every(hasRows);
  }
  function isChanges(value) {
    const sessions = value["sessions"];
    return typeof value["stamp"] === "string" && Array.isArray(value["gone"]) && Array.isArray(sessions) && sessions.every((one) => hasRows(one) && isJsonObject(one) && Array.isArray(one["gone_reviews"]));
  }
  function topOf(value) {
    return JSON.stringify([value["attached"], value["notice"], value["state_dir"], value["launch"]]);
  }
  function joinList(held, value) {
    if (!isJsonObject(value)) return { kind: "unreadable" };
    const top = topOf(value);
    if (value["since"] === void 0) {
      if (!Array.isArray(value["sessions"])) return { kind: "unreadable" };
      const stamp2 = value["stamp"];
      if (typeof stamp2 === "string" && isWhole(value)) return { kind: "new", held: { stamp: stamp2, top, value } };
      return { kind: "new", held: { stamp: null, top, value } };
    }
    if (!isChanges(value)) return { kind: "ask-whole" };
    if (held === null || held.stamp === null || held.stamp !== value.since) return { kind: "ask-whole" };
    const { attached, notice, state_dir: stateDir, launch, stamp } = value;
    if (value.sessions.length === 0 && value.gone.length === 0 && top === held.top) return { kind: "same", held: { ...held, stamp } };
    const sessions = applyChanges(held.value.sessions, value);
    return { kind: "new", held: { stamp, top, value: { attached, notice, state_dir: stateDir, launch, sessions } } };
  }

  // src/browser/library-page/library.ts
  var READ_SLICE = 500;
  var LEGACY = "legacy";
  var NOTICE = {
    UNREADABLE: 1,
    MISSING: 2,
    WORKTREE: 4,
    WORKTREE_READONLY: 8,
    MOVED: 16,
    LEGACY_PICKUP: 32,
    NEEDS_AGENT: 64,
    DEV_SERVER: 128
  };
  function text(value) {
    return typeof value === "string" ? value : null;
  }
  function count(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }
  function list(value) {
    return Array.isArray(value) ? value : [];
  }
  function texts(value) {
    return list(value).filter((entry) => typeof entry === "string");
  }
  function openableOf(value) {
    return value === "via-agent" || value === "missing" ? value : "yes";
  }
  function kindOf(value) {
    return value === "worktree" || value === "dev-server" || value === "legacy" ? value : "static";
  }
  function stateOf(value) {
    return value === "waiting" || value === "done" || value === "refused" || value === "expired" ? value : null;
  }
  function reasonOf(value) {
    return value === "attach_changed" || value === "monitor_dead" || value === "timeout" ? value : null;
  }
  function requestOf(value) {
    if (!isJsonObject(value)) return null;
    const state = stateOf(value["state"]);
    if (state === null) return null;
    return {
      id: text(value["id"]) ?? "",
      action: value["action"] === "launch" ? "launch" : "pickup",
      at: text(value["at"]) ?? "",
      state,
      by_name: text(value["by_name"]),
      text: text(value["text"]),
      answered_at: text(value["answered_at"]),
      reason: reasonOf(value["reason"])
    };
  }
  function pagesOf(value) {
    return list(value).filter(isJsonObject).map((page) => ({ title: text(page["title"]), path: text(page["path"]), source: text(page["source"]) }));
  }
  function reviewOf(id, raw) {
    return {
      id,
      title: text(raw["title"]),
      display_name: text(raw["display_name"]),
      file: text(raw["file"]),
      folder: text(raw["folder"]),
      path_hint: text(raw["path_hint"]),
      project_path: text(raw["project_path"]),
      fold_kind: raw["fold_kind"] === "document" || raw["fold_kind"] === "folder" ? raw["fold_kind"] : null,
      project: text(raw["project"]),
      last: text(raw["last"]),
      waiting: count(raw["waiting"]),
      total: count(raw["total"]),
      counts_as_of: text(raw["counts_as_of"]),
      ended: raw["ended"] === true,
      retired: raw["retired"] === true,
      served_url: text(raw["served_url"]),
      openable: openableOf(raw["openable"]),
      kind: kindOf(raw["kind"]),
      starred: raw["starred"] === true,
      custom_name: text(raw["custom_name"]),
      unreadable: raw["unreadable"] === true,
      request: requestOf(raw["request"]),
      pages: pagesOf(raw["pages"]),
      folded_from: texts(raw["folded_from"]),
      address: text(raw["address"]),
      moved: raw["moved"] === true
    };
  }
  function attachedOf(value) {
    if (!isJsonObject(value)) return null;
    return { session: text(value["session"]) ?? "", name: text(value["name"]), watching: value["watching"] === true, closed: value["closed"] === true };
  }
  function watchingOf(value) {
    if (!isJsonObject(value)) return null;
    return {
      session: text(value["session"]) ?? "",
      name: text(value["name"]),
      state: value["state"] === "working" ? "working" : "listening",
      last_active: text(value["last_active"])
    };
  }
  function awayOf(value) {
    if (!isJsonObject(value)) return null;
    return { session: text(value["session"]) ?? "", name: text(value["name"]), last_active: text(value["last_active"]) };
  }
  function noticesOf(review, hasAgent) {
    const missing = review.openable === "missing";
    const viaAgent = review.openable === "via-agent";
    let bits = 0;
    if (review.unreadable) bits |= NOTICE.UNREADABLE;
    if (missing) return bits | NOTICE.MISSING;
    if (review.kind === "worktree") bits |= viaAgent ? NOTICE.WORKTREE : NOTICE.WORKTREE_READONLY;
    if (review.moved) bits |= NOTICE.MOVED;
    if (review.kind === "legacy") bits |= NOTICE.LEGACY_PICKUP;
    if (viaAgent && !hasAgent) bits |= NOTICE.NEEDS_AGENT;
    if (review.kind === "dev-server") bits |= NOTICE.DEV_SERVER;
    return bits;
  }
  function joined(values) {
    return values.filter((value) => value !== null).join("\n").toLowerCase();
  }
  function later(best, next) {
    return best === null || best === "" || Date.parse(next ?? "") > Date.parse(best) ? next : best;
  }
  function groupOf(reviews) {
    if (reviews.length === 0) return null;
    let newest = null;
    let waiting = 0;
    let shared = -1;
    for (const entry of reviews) {
      newest = later(newest, entry.review.last);
      waiting += entry.review.waiting;
      shared &= entry.notices;
    }
    return { reviews, newest, newestMs: Date.parse(newest ?? ""), waiting, sharedNotices: shared };
  }
  function splitReviews(reviews, isStarred) {
    const needsYou = [];
    const others = [];
    const missing = [];
    for (const entry of reviews) {
      if (entry.review.openable === "missing") missing.push(entry);
      else if (entry.review.waiting > 0 || isStarred(entry.review)) needsYou.push(entry);
      else others.push(entry);
    }
    return { needsYou: groupOf(needsYou), others: groupOf(others), missing };
  }
  function cardOf(id, title, session, projects, last, reviews) {
    return {
      id,
      title,
      session,
      projects,
      last,
      searchText: joined([session.customName, session.name, title]),
      reviews,
      split: splitReviews(reviews, (review) => review.starred)
    };
  }
  function legacyCards(session, entries) {
    const byProject = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      const project = entry.review.project ?? "";
      const group = byProject.get(project);
      if (group === void 0) byProject.set(project, [entry]);
      else group.push(entry);
    }
    return [...byProject].map(([project, reviews]) => {
      const id = project === "" ? LEGACY : LEGACY + ":" + project;
      const title = project === "" ? TEXT.LEGACY_SESSION : fill(TEXT.LEGACY_PROJECT, { project });
      let last = null;
      for (const entry of reviews) {
        entry.cardId = id;
        entry.cardTitle = title;
        last = later(last, entry.review.last);
      }
      return cardOf(id, title, session, project === "" ? [] : [project], last, reviews);
    });
  }
  function sessionTitle(session, newest) {
    if (session.legacy) return TEXT.LEGACY_SESSION;
    if (session.name !== null && session.name !== "") return session.name;
    const display = newest?.review.display_name ?? "";
    return fill(TEXT.UNNAMED_SESSION, { name: display === "" ? session.id : display });
  }
  function createReadMemo() {
    return { hasAgent: false, sessions: /* @__PURE__ */ new WeakMap() };
  }
  function* readInSlices(value, reviewsPerSlice, memo = createReadMemo()) {
    if (!isJsonObject(value)) return null;
    const sessions = value["sessions"];
    if (!Array.isArray(sessions)) return null;
    const attached = attachedOf(value["attached"]);
    const hasAgent = liveAgent(attached) !== null;
    if (memo.hasAgent !== hasAgent) {
      memo.hasAgent = hasAgent;
      memo.sessions = /* @__PURE__ */ new WeakMap();
    }
    const launch = value["launch"];
    const sessionIds = /* @__PURE__ */ new Set();
    const byReview = /* @__PURE__ */ new Map();
    const projects = /* @__PURE__ */ new Set();
    const cards = [];
    let read = 0;
    for (const raw of list(sessions)) {
      if (!isJsonObject(raw)) continue;
      const id = text(raw["id"]);
      if (id === null || id === "" || sessionIds.has(id)) continue;
      sessionIds.add(id);
      const kept = memo.sessions.get(raw);
      if (kept !== void 0) {
        for (const project of kept.projects) projects.add(project);
        for (const entry of kept.entries) byReview.set(entry.review.id, entry);
        for (const card of kept.cards) cards.push(card);
        continue;
      }
      const named = texts(raw["projects"]);
      for (const project of named) projects.add(project);
      const reviewIds = [];
      const session = {
        id,
        legacy: id === LEGACY || id.startsWith(LEGACY + ":"),
        name: text(raw["name"]),
        nameFromPage: raw["name_from_page"] === true,
        customName: text(raw["custom_name"]),
        title: "",
        watching: watchingOf(raw["watching"]),
        away: awayOf(raw["away"]),
        last: text(raw["last"]),
        waiting: 0,
        reviewIds
      };
      const entries = [];
      for (const rawReview of list(raw["reviews"])) {
        if (!isJsonObject(rawReview)) continue;
        const reviewId = text(rawReview["id"]);
        if (reviewId === null || reviewId === "" || byReview.has(reviewId)) continue;
        const review = reviewOf(reviewId, rawReview);
        const entry = {
          review,
          session,
          cardId: id,
          cardTitle: "",
          lastMs: Date.parse(review.last ?? ""),
          notices: noticesOf(review, hasAgent),
          searchText: joined([review.custom_name, review.display_name, review.title, review.file, review.folder, review.path_hint, review.project])
        };
        entries.push(entry);
        byReview.set(reviewId, entry);
        reviewIds.push(reviewId);
        if (review.openable !== "missing") session.waiting += review.waiting;
        read += 1;
        if (read >= reviewsPerSlice) {
          read = 0;
          yield;
        }
      }
      session.title = sessionTitle(session, entries.at(-1));
      if (id !== LEGACY) for (const entry of entries) entry.cardTitle = session.title;
      const made = id === LEGACY ? legacyCards(session, entries) : [cardOf(id, session.title, session, named, session.last, entries)];
      for (const card of made) cards.push(card);
      memo.sessions.set(raw, { projects: named, entries, cards: made });
    }
    return {
      attached,
      starsUnreadable: value["notice"] === "PROTO_CATALOG_UNREADABLE",
      stateDir: text(value["state_dir"]),
      launchesDirectly: isJsonObject(launch) && launch["direct"] === true,
      projects: [...projects].sort(),
      cards,
      byReview
    };
  }

  // src/browser/library-page/list-reader.ts
  function createListReader(nextTask2) {
    const memo = createReadMemo();
    let held = null;
    let last = null;
    async function readLibraryOf(value) {
      const slices = readInSlices(value, READ_SLICE, memo);
      let step = slices.next();
      while (step.done !== true) {
        await nextTask2();
        step = slices.next();
      }
      return step.value;
    }
    return {
      stamp: () => held?.stamp ?? null,
      read: async (text2) => {
        if (text2 === last) return { kind: "same" };
        let value;
        try {
          value = JSON.parse(text2);
        } catch {
          return { kind: "unreadable" };
        }
        const joined2 = joinList(held, value);
        switch (joined2.kind) {
          case "unreadable":
          case "ask-whole":
            return { kind: joined2.kind };
          case "same":
            held = joined2.held;
            last = text2;
            return { kind: "same" };
          case "new": {
            const library = await readLibraryOf(joined2.held.value);
            if (library === null) return { kind: "unreadable" };
            held = joined2.held;
            last = text2;
            return { kind: "new", library };
          }
        }
      }
    };
  }

  // src/browser/library-page/row-view.ts
  var NOTICES = [
    [NOTICE.UNREADABLE, { text: TEXT.UNREADABLE, tone: "warn" }],
    [NOTICE.MISSING, { text: TEXT.MISSING, tone: "quiet" }],
    [NOTICE.WORKTREE, { text: TEXT.WORKTREE, tone: "info" }],
    [NOTICE.WORKTREE_READONLY, { text: TEXT.WORKTREE_READONLY, tone: "info" }],
    [NOTICE.MOVED, { text: TEXT.MOVED, tone: "info" }],
    [NOTICE.LEGACY_PICKUP, { text: TEXT.LEGACY_PICKUP, tone: "info" }],
    [NOTICE.NEEDS_AGENT, { text: TEXT.NEEDS_AGENT, tone: "warn" }],
    [NOTICE.DEV_SERVER, { text: TEXT.DEV_SERVER_NO_HANDOFF, tone: "quiet" }]
  ];
  function noticeTexts(bits) {
    return NOTICES.filter(([bit]) => (bits & bit) !== 0).map(([, notice]) => notice);
  }
  function orNull(value) {
    return value === "" ? null : value;
  }
  function nameView(target, original, listed, state, editing) {
    const kept = state.names.get(target);
    const given = orNull(kept === void 0 ? listed : kept.value);
    const text2 = given ?? original;
    return {
      text: text2,
      original,
      renamed: text2 !== original,
      editing: editing ? { typed: state.drafts.get(target) ?? text2 } : null
    };
  }
  function fromRequest(review, library) {
    const request = review.request;
    if (request === null) return null;
    const attached = library.attached === null ? null : orNull(agentLabel(library.attached));
    const agent = orNull(request.by_name) ?? attached ?? "the agent";
    switch (request.state) {
      case "waiting":
        return { text: fill(TEXT.WAITING, { agent }), tone: "info", busy: true, copyHandoff: false, waitsFor: request.action };
      case "done":
        return { text: fill(TEXT.DONE, { agent, text: request.text ?? "" }), tone: "ok", busy: false, copyHandoff: false, waitsFor: null };
      case "refused": {
        const live = liveAgent(library.attached);
        if (live === null || live.name !== request.by_name) return null;
        return {
          text: fill(TEXT.REFUSED, { agent, text: withoutFinalPeriod(request.text ?? "") }),
          tone: "warn",
          busy: false,
          copyHandoff: request.action === "launch",
          waitsFor: null
        };
      }
      case "expired": {
        const launch = request.action === "launch";
        const why = request.reason === "attach_changed" ? TEXT.EXPIRED_ATTACH_CHANGED : request.reason === "monitor_dead" ? TEXT.EXPIRED_MONITOR_DEAD : TEXT.EXPIRED_TIMEOUT;
        return {
          text: (launch ? TEXT.EXPIRED_LAUNCH : TEXT.EXPIRED_PICKUP) + " " + fill(why, { agent }),
          tone: "warn",
          busy: false,
          copyHandoff: launch,
          waitsFor: null
        };
      }
    }
  }
  function caughtUp(local, review) {
    const request = review.request;
    if (request === null) return false;
    if (local.requestId !== null && request.id === local.requestId) return true;
    if (local.untilAnswered && request.state !== "waiting") return true;
    const changed = Date.parse(request.answered_at ?? request.at);
    return Number.isFinite(changed) && changed > local.at;
  }
  function noteFor(review, library, state) {
    const local = state.notes.get(review.id);
    if (local === void 0 || caughtUp(local, review)) return fromRequest(review, library);
    return { text: local.text, tone: local.tone, busy: local.waitsFor !== null, copyHandoff: false, waitsFor: local.waitsFor };
  }
  function fullPath(review) {
    const folder = review.path_hint ?? "";
    const file = review.file ?? "";
    return folder !== "" && file !== "" ? folder.replace(/\/+$/, "") + "/" + file : folder;
  }
  function pagesOf2(review) {
    return review.pages.map((page) => {
      const where = orNull(page.source) ?? (page.path ?? "").replace(/^\/\.lahe-source\/[^/]+\//, "");
      return { title: orNull(page.title) ?? where, path: where };
    });
  }
  function badgesOf(entry, place2) {
    const { review, session } = entry;
    const badges = [];
    if (review.retired) badges.push({ kind: "ended", text: TEXT.BADGE_RETIRED });
    if (review.ended) badges.push({ kind: "ended", text: TEXT.BADGE_ENDED });
    if (orNull(review.served_url) !== null) badges.push({ kind: "served", text: TEXT.BADGE_SERVED });
    const watching = session.watching;
    if (watching !== null && place2.kind === "missing") {
      const badge = watching.state === "working" ? TEXT.BADGE_WORKING : TEXT.BADGE_LISTENING;
      badges.push({ kind: "watching", text: fill(badge, { agent: agentLabel(watching) }) });
    }
    return badges;
  }
  function buttonsOf(entry, agent, state, busyWith) {
    const { review, session } = entry;
    const missing = review.openable === "missing";
    const devServer = review.kind === "dev-server";
    const legacy = review.kind === "legacy";
    const handed = !missing && !devServer;
    const alreadyTheirs = agent !== null && session.watching?.session === agent.session;
    return {
      open: { enabled: !missing && !(review.openable === "via-agent" && agent === null), busy: isOpening(state, review.id), reason: null },
      pickup: { enabled: handed, busy: busyWith === "pickup", reason: null },
      launch: { enabled: handed && !legacy, busy: busyWith === "launch", reason: legacy ? TEXT.LAUNCH_NO_SESSION_LEGACY : null },
      handTo: alreadyTheirs ? null : {
        enabled: handed,
        busy: busyWith !== null,
        reason: devServer && !missing ? TEXT.DEV_SERVER_NO_HANDOFF : null,
        expanded: state.menu === review.id && handed
      }
    };
  }
  function panelOf(entry, library, state) {
    const panel = state.panel;
    if (panel?.review !== entry.review.id) return null;
    const legacy = entry.review.kind === "legacy";
    return {
      reason: panel.reason,
      intro: legacy ? TEXT.PANEL_NO_SESSION : panel.reason === "refused" ? TEXT.PANEL_REFUSED : TEXT.PANEL_NO_AGENT,
      message: legacy ? null : handoffFor(entry.session, library.stateDir),
      copyStatus: panel.copied === null ? null : panel.copied ? TEXT.COPIED : TEXT.COPY_FAILED
    };
  }
  function rowView(entry, library, state, time, place2) {
    const review = entry.review;
    const agent = liveAgent(library.attached);
    const legacy = review.kind === "legacy";
    const note = noteFor(review, library, state);
    const key = targetKey({ kind: "review", review: review.id });
    const editing = state.renaming !== null && targetKey(state.renaming) === key;
    const original = orNull(review.display_name) ?? orNull(review.title) ?? review.id;
    const pagesOpen = state.pagesOpen.has(review.id);
    const pageCount = review.pages.length > 1 ? review.pages.length : 0;
    const folded = review.fold_kind === "document" ? TEXT.FOLDED_DOCUMENT : TEXT.FOLDED;
    return {
      id: review.id,
      name: nameView(key, original, review.custom_name, state, editing),
      path: orNull(review.project_path) ?? fullPath(review),
      pathTitle: fullPath(review),
      address: addressLink(review.address),
      lastText: "last " + time(review.last),
      sessionText: place2.kind === "missing" ? fill(TEXT.SESSION_OF, { name: entry.cardTitle }) : null,
      waitingText: review.waiting > 0 ? String(review.waiting) + " waiting" : null,
      commentsText: plural(review.total, "comment", "comments"),
      asOfText: orNull(review.counts_as_of) !== null && review.counts_as_of !== review.last ? "counts as of " + time(review.counts_as_of) : null,
      badges: badgesOf(entry, place2),
      foldedText: review.folded_from.length === 0 ? null : fill(folded, { n: review.folded_from.length + 1 }),
      pagesToggle: pageCount === 0 ? null : { text: fill(TEXT.PAGES, { n: pageCount }), expanded: pagesOpen },
      pages: pageCount > 0 && pagesOpen ? pagesOf2(review) : [],
      notices: noticeTexts(place2.kind === "card" ? entry.notices & ~place2.sharedNotices : entry.notices),
      note: note === null ? null : { text: note.text, tone: note.tone, busy: note.busy, copyHandoff: note.copyHandoff && !legacy },
      offerHandoff: review.openable === "via-agent" && agent === null && !legacy,
      star: { on: state.stars.get(review.id)?.value ?? review.starred, pending: state.starPending.has(review.id) },
      buttons: buttonsOf(entry, agent, state, note?.busy === true ? note.waitsFor : null),
      panel: panelOf(entry, library, state)
    };
  }

  // src/browser/library-page/times.ts
  var formatters = /* @__PURE__ */ new Map();
  function formatterFor(timeZone) {
    const key = timeZone ?? "";
    const made = formatters.get(key);
    if (made !== void 0) return made;
    const formatter = new Intl.DateTimeFormat("en-US", {
      ...timeZone === void 0 ? {} : { timeZone },
      year: "numeric",
      month: "short",
      day: "numeric",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit"
    });
    formatters.set(key, formatter);
    return formatter;
  }
  function partsOf(formatter, ms) {
    const parts = { year: "", month: "", day: "", weekday: "", hour: "", minute: "", dayPeriod: "" };
    for (const part of formatter.formatToParts(new Date(ms))) {
      switch (part.type) {
        case "year":
          parts.year = part.value;
          break;
        case "month":
          parts.month = part.value;
          break;
        case "day":
          parts.day = part.value;
          break;
        case "weekday":
          parts.weekday = part.value;
          break;
        case "hour":
          parts.hour = part.value;
          break;
        case "minute":
          parts.minute = part.value;
          break;
        case "dayPeriod":
          parts.dayPeriod = part.value;
          break;
        case "era":
        case "fractionalSecond":
        case "literal":
        case "second":
        case "timeZoneName":
        case "unknown":
          break;
      }
    }
    return parts;
  }
  function timeFormatter(now, timeZone) {
    const formatter = formatterFor(timeZone);
    const today = partsOf(formatter, now);
    return (iso) => {
      const ms = iso === null ? Number.NaN : Date.parse(iso);
      if (!Number.isFinite(ms)) return "unknown time";
      const then = partsOf(formatter, ms);
      const clock = then.hour + ":" + then.minute + " " + then.dayPeriod;
      if (then.year === today.year && then.month === today.month && then.day === today.day) return clock;
      if (then.year === today.year) return then.weekday + " " + then.month + " " + then.day + ", " + clock;
      return then.month + " " + then.day + ", " + then.year;
    };
  }

  // src/browser/library-page/view-model.ts
  var CARD_ROWS_SHOWN = 5;
  function termsOf(query) {
    return query.toLowerCase().split(/\s+/).filter((term) => term !== "");
  }
  function searchLibrary(library, query, earlier) {
    const terms = termsOf(query);
    const narrows = earlier !== null && earlier.library === library && query.startsWith(earlier.query) && termsOf(earlier.query).length > 0;
    const from = narrows ? earlier.byCard : library.cards.map((card) => [card, card.reviews]);
    const byCard = /* @__PURE__ */ new Map();
    for (const [card, reviews] of from) {
      const left = terms.filter((term) => !card.searchText.includes(term));
      const hits = left.length === 0 ? reviews : reviews.filter((entry) => left.every((term) => entry.searchText.includes(term)));
      if (hits.length > 0) byCard.set(card, hits);
    }
    return { library, query, byCard };
  }
  function planned(id, card, section, group, at) {
    return { id, card, section, group, at, atMs: Date.parse(at ?? "") || 0 };
  }
  function place(plan, card, split, now) {
    const { needsYou, others, missing } = split;
    if (missing.length > 0) plan.missing.push(missing);
    if (needsYou !== null) plan.sections.top.push(planned(card.id, card, "top", needsYou, card.last));
    if (others === null) return;
    const week = now - others.newestMs < CATALOG.DEFAULT_VIEW_DAYS * 24 * 60 * 60 * 1e3;
    const section = week ? "week" : "older";
    if (!week) plan.olderReviews += others.reviews.length;
    const at = others.newest === null || others.newest === "" ? card.last : others.newest;
    plan.sections[section].push(planned(needsYou === null ? card.id : card.id + ":earlier", card, section, others, at));
  }
  function planCards(library, state, now, hits) {
    const plan = { sections: { top: [], week: [], older: [] }, missing: [], olderReviews: 0 };
    const keptStars = /* @__PURE__ */ new Set();
    for (const id of state.stars.keys()) {
      const entry = library.byReview.get(id);
      if (entry !== void 0) keptStars.add(entry.cardId);
    }
    const isStarred = (review) => state.stars.get(review.id)?.value ?? review.starred;
    for (const card of library.cards) {
      if (state.project !== "" && !card.projects.includes(state.project)) continue;
      const found = hits?.byCard.get(card);
      if (hits !== null && found === void 0) continue;
      const split = found !== void 0 || keptStars.has(card.id) ? splitReviews(found ?? card.reviews, isStarred) : card.split;
      place(plan, card, split, now);
    }
    for (const cards of Object.values(plan.sections)) cards.sort((a, b) => b.atMs - a.atMs);
    return plan;
  }
  function actingOn(state) {
    const ids = /* @__PURE__ */ new Set([...state.opening, ...state.notes.keys()]);
    if (state.panel !== null) ids.add(state.panel.review);
    if (state.menu !== null) ids.add(state.menu);
    return ids;
  }
  function shortened(drawing, group) {
    const extra = [];
    for (const id of actingOn(drawing.state)) {
      const entry = drawing.library.byReview.get(id);
      const at = entry === void 0 ? -1 : group.reviews.indexOf(entry);
      if (entry !== void 0 && at >= CARD_ROWS_SHOWN) extra.push([at, entry]);
    }
    extra.sort((a, b) => a[0] - b[0]);
    return group.reviews.slice(0, CARD_ROWS_SHOWN).concat(extra.map(([, entry]) => entry));
  }
  function cardRows(drawing, plan, shared) {
    const { state, searching } = drawing;
    const total = plan.group.reviews.length;
    const whole = state.wholeCards.has(plan.id);
    const long = !searching && plan.section !== "top" && total > CARD_ROWS_SHOWN;
    const wanted = long && !whole ? shortened(drawing, plan.group) : plan.group.reviews;
    const taken = wanted.slice(0, drawing.left);
    drawing.left -= taken.length;
    const rows = taken.map((entry) => rowView(entry, drawing.library, state, drawing.time, { kind: "card", sharedNotices: shared }));
    if (taken.length < wanted.length) {
      drawing.unfinished = true;
      return { rows, more: null };
    }
    const hidden = total - wanted.length;
    if (!long || !whole && hidden === 0) return { rows, more: null };
    return { rows, more: whole ? { text: TEXT.SHOW_FEWER, expanded: true } : { text: fill(TEXT.SHOW_MORE, { n: hidden }), expanded: false } };
  }
  function cardView(drawing, plan) {
    const { state, library, time } = drawing;
    const { card, group } = plan;
    const session = card.session;
    const open = drawing.searching ? state.searchFolds.get(plan.id) ?? true : state.folds.get(plan.id) ?? plan.section !== "older";
    const shared = group.reviews.length >= 2 ? group.sharedNotices : 0;
    const renameNote = state.renameNotes.get(plan.id);
    const notes = noticeTexts(shared).concat(renameNote === void 0 ? [] : [{ text: renameNote, tone: "warn" }]);
    const editing = state.renaming?.kind === "session" && state.renaming.session === session.id && state.renaming.card === plan.id;
    const key = targetKey({ kind: "session", session: session.id, card: plan.id });
    const body = open ? cardRows(drawing, plan, shared) : { rows: [], more: null };
    return {
      id: plan.id,
      session: session.legacy ? card.id : session.id,
      name: nameView(key, card.title, session.customName, state, editing),
      canRename: !session.legacy,
      projects: card.projects,
      reviewsText: plural(group.reviews.length, "review", "reviews"),
      watched: session.watching !== null,
      watchText: watchText(session, card.title, library, time, "middle"),
      waitingText: group.waiting > 0 ? String(group.waiting) + " waiting" : null,
      lastText: "last " + time(plan.at),
      open,
      notes: open ? notes : [],
      rows: body.rows,
      more: body.more
    };
  }
  function headingFor(section, plan) {
    const cards = plan.sections[section].length;
    switch (section) {
      case "top":
        return { heading: fill(TEXT.SECTION_TOP, { n: cards }), subtitle: null };
      case "week":
        return { heading: fill(TEXT.SECTION_WEEK, { n: cards }), subtitle: null };
      case "older":
        return { heading: fill(TEXT.SECTION_OLDER, { reviews: plural(plan.olderReviews, "review", "reviews") }), subtitle: TEXT.SECTION_OLDER_NOTE };
    }
  }
  function sectionViews(drawing, plan) {
    const sections = [];
    for (const id of ["top", "week", "older"]) {
      const cards = [];
      for (const card of plan.sections[id]) {
        if (drawing.left === 0) {
          drawing.unfinished = true;
          break;
        }
        drawing.left -= 1;
        cards.push(cardView(drawing, card));
      }
      if (cards.length > 0) sections.push({ id, ...headingFor(id, plan), cards });
    }
    return sections;
  }
  function missingView(drawing, groups) {
    const total = groups.reduce((sum, group) => sum + group.length, 0);
    if (total === 0) return null;
    if (drawing.left === 0) {
      drawing.unfinished = true;
      return null;
    }
    if (!drawing.state.showMissing) return { shown: false, toggleText: fill(TEXT.SHOW_MISSING, { n: total }) };
    const rows = [];
    for (const group of groups) {
      if (drawing.left === 0) break;
      const taken = group.slice(0, drawing.left);
      drawing.left -= taken.length;
      for (const entry of taken) rows.push(rowView(entry, drawing.library, drawing.state, drawing.time, { kind: "missing" }));
    }
    if (rows.length < total) drawing.unfinished = true;
    return { shown: true, heading: fill(TEXT.MISSING_HEADING, { n: total }), rows };
  }
  function bannerFor(state, library) {
    switch (state.list.kind) {
      case "restarted":
        return { tone: "error", text: TEXT.RESTARTED, reload: true };
      case "not-running":
        return { tone: "error", text: TEXT.NOT_RUNNING, reload: false };
      case "failed":
        return { tone: "error", text: fill(TEXT.LIST_FAILED, { why: state.list.why }), reload: false };
      case "loading":
      case "ok":
        break;
    }
    const banner = state.banner;
    if (banner === null) return null;
    const said = (tone, text2) => ({ tone, text: text2, reload: false });
    switch (banner.kind) {
      case "opening":
        return said(
          "progress",
          banner.agent === null ? fill(TEXT.OPENING, { name: banner.name }) : fill(TEXT.OPENING_HANDOFF, { name: banner.name, agent: banner.agent })
        );
      case "opened":
        return said("ok", fill(TEXT.OPENED, { name: banner.name }));
      case "watched":
        return said("ok", fill(TEXT.DONE_AFTER_OPEN, { name: banner.name, agent: banner.agent }));
      case "asked": {
        const request = library?.byReview.get(banner.review)?.review.request;
        if (request?.id === banner.requestId) {
          if (request.state === "done") return said("ok", fill(TEXT.DONE_AFTER_OPEN, { name: banner.name, agent: banner.agent }));
          if (request.state !== "waiting") return null;
        }
        return said("progress", fill(TEXT.OPENED_WAITING, { name: banner.name, agent: banner.agent }));
      }
    }
  }
  function dialogFor(state, library, time) {
    const asked = state.dialog;
    if (asked === null) return null;
    const entry = library.byReview.get(asked.review);
    const agent = liveAgent(library.attached);
    const direct = asked.action === "launch" && library.launchesDirectly;
    if (entry === void 0 || agent === null && !direct) return null;
    const session = entry.session;
    const displayName = (id) => {
      const name = library.byReview.get(id)?.review.display_name ?? "";
      return name === "" ? id : name;
    };
    const others = session.reviewIds.filter((id) => id !== asked.review).map(displayName);
    const said = fill(direct ? TEXT.CONFIRM_BODY_LAUNCH : TEXT.CONFIRM_BODY, {
      name: displayName(asked.review),
      session: session.title,
      agent: agent?.name ?? ""
    });
    let status = watchText(session, session.title, library, time, "start") + ".";
    if (session.waiting > 0) status += " " + (session.waiting === 1 ? TEXT.WAITING_ONE : fill(TEXT.WAITING_MANY, { n: session.waiting }));
    return {
      review: asked.review,
      action: asked.action,
      status,
      body: others.length > 0 ? said + " " + TEXT.CONFIRM_MOVES : said,
      reviews: others,
      canRead: entry.review.openable === "yes"
    };
  }
  function messageView(kind) {
    const text2 = kind === "loading" ? TEXT.LOADING : kind === "empty" ? TEXT.EMPTY : TEXT.NO_MATCHES;
    return { kind, text: text2 };
  }
  function build(library, state, now, options = {}, hits = null) {
    const view = {
      agent: headerView(library),
      projects: library?.projects ?? [],
      banner: bannerFor(state, library),
      dialog: null,
      notice: library?.starsUnreadable === true ? TEXT.STARS_UNREADABLE : null,
      message: null,
      sections: [],
      missing: null,
      unfinished: false
    };
    if (library === null) return state.list.kind === "loading" ? { ...view, message: messageView("loading") } : view;
    const time = timeFormatter(now, options.timeZone);
    const dialog = dialogFor(state, library, time);
    if (library.cards.length === 0) return { ...view, dialog, message: messageView("empty") };
    const searching = termsOf(state.query).length > 0;
    const current = hits?.library === library && hits.query === state.query;
    const found = !searching ? null : current ? hits : searchLibrary(library, state.query, null);
    const plan = planCards(library, state, now, found);
    const drawing = { library, state, time, searching, left: state.shown, unfinished: false };
    const sections = sectionViews(drawing, plan);
    const missing = missingView(drawing, plan.missing);
    const nothing = searching && plan.missing.length === 0 && Object.values(plan.sections).every((cards) => cards.length === 0);
    return { ...view, dialog, message: nothing ? messageView("no-matches") : null, sections, missing, unfinished: drawing.unfinished };
  }

  // src/browser/library-page/main.ts
  var ACTS = [
    "open",
    "pickup",
    "launch",
    "menu",
    "star",
    "rename",
    "rename-session",
    "pages",
    "more",
    "handoff",
    "copy",
    "close-panel",
    "show-missing",
    "hide-missing",
    "reload",
    "move",
    "read",
    "cancel"
  ];
  var QUARTER_HOUR_MS = 15 * 60 * 1e3;
  var NEAR_END = "0px 0px 800px 0px";
  function actOf(value) {
    return ACTS.find((act) => act === value) ?? null;
  }
  function clickActionOf(value) {
    return value === "pickup" || value === "launch" ? value : "open";
  }
  function nextTask() {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }
  function cardIdAt(node) {
    return node.closest("details")?.getAttribute("data-session") ?? "";
  }
  function targetOf(input) {
    const named = input.getAttribute("data-rename") ?? "";
    if (!named.startsWith("session:")) return { kind: "review", review: named };
    return { kind: "session", session: named.slice("session:".length), card: cardIdAt(input) };
  }
  function nameKey(target) {
    switch (target.kind) {
      case "review":
        return target.review + ":rename";
      case "session":
        return "session:" + target.card + ":rename";
    }
  }
  function renameBody(target, name) {
    switch (target.kind) {
      case "review":
        return { review: target.review, name };
      case "session":
        return { session: target.session, name };
    }
  }
  function renameField(node) {
    return node instanceof HTMLInputElement && node.hasAttribute("data-rename") ? node : null;
  }
  function pageElements() {
    const agent = document.getElementById("lahe-catalog-agent");
    const search = document.getElementById("lahe-catalog-search");
    const project = document.getElementById("lahe-catalog-project");
    const banner = document.getElementById("lahe-catalog-banner");
    const main = document.getElementById("lahe-catalog-main");
    const dialog = document.getElementById("lahe-catalog-confirm");
    if (agent === null || banner === null || main === null) return null;
    if (!(search instanceof HTMLInputElement) || !(project instanceof HTMLSelectElement) || !(dialog instanceof HTMLDialogElement)) return null;
    return { agent, search, project, banner, main, dialog };
  }
  function start(elements2, token) {
    const { search, project, banner, main, dialog } = elements2;
    const client = createHelperClient(token, (path, init) => window.fetch(path, init));
    const reader = createListReader(nextTask);
    const drawer = createPageDrawer(elements2);
    const keeper = createFocusKeeper(document, () => !dialog.open);
    const settled = /* @__PURE__ */ new WeakSet();
    let library = null;
    let state = withQuery(initialState(), search.value);
    let hits = null;
    let drawing = false;
    let drawnInQuarter = 0;
    let pointerDown = false;
    const asker = createListAsker({
      stamp: reader.stamp,
      ask: client.list,
      take,
      later: (run) => {
        const timer = window.setTimeout(run, CATALOG.POLL_MS);
        return () => {
          window.clearTimeout(timer);
        };
      }
    });
    const sentinelWatch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          sentinelWatch.disconnect();
          update(withMoreDrawn(state));
        }
      },
      { rootMargin: NEAR_END }
    );
    function currentHits() {
      if (library === null || state.query.trim() === "") return null;
      if (hits?.library !== library || hits.query !== state.query) hits = searchLibrary(library, state.query, hits);
      return hits;
    }
    function draw() {
      const now = Date.now();
      drawnInQuarter = Math.floor(now / QUARTER_HOUR_MS);
      const view = build(library, state, now, {}, currentHits());
      drawing = true;
      try {
        keeper.around(() => {
          drawer.draw(view, state.project);
        });
      } finally {
        drawing = false;
      }
      sentinelWatch.disconnect();
      const last = main.lastElementChild;
      if (view.unfinished && last !== null) sentinelWatch.observe(last);
    }
    function update(next) {
      if (next === state) return;
      state = next;
      draw();
    }
    async function take(answer, listNumber) {
      const before = state;
      let isNew = false;
      if (!answer.ok) {
        state = withFetch(state, answer);
      } else {
        const read = await reader.read(answer.text);
        if (read.kind === "ask-whole") return "again";
        if (read.kind === "unreadable") {
          state = withFetch(state, { ok: false, reason: "refused", status: 200, code: null, message: LIST_UNREADABLE, remedy: null });
        } else {
          if (read.kind === "new") {
            library = read.library;
            isNew = true;
          }
          state = afterList(withFetch(state, { ok: true }), listNumber);
        }
      }
      const newQuarter = Math.floor(Date.now() / QUARTER_HOUR_MS) !== drawnInQuarter;
      if (isNew || state !== before || newQuarter) draw();
      return shouldPoll(state) ? "go-on" : "stop";
    }
    function refresh() {
      void asker.refresh();
    }
    function open(reviewId, body, wantsTab) {
      if (library === null) return;
      let tab = null;
      if (wantsTab) {
        tab = window.open("about:blank", "_blank");
        if (tab === null) {
          update(popupBlocked(state, reviewId, Date.now()));
          return;
        }
        keeper.awayInTab();
        try {
          tab.opener = null;
        } catch (error) {
          console.warn(error);
        }
      }
      update(beginOpen(state, library, reviewId, { handoff: body.handoff, tab: wantsTab }));
      void client.post("catalog.open", body).then((answer) => {
        let result = answer;
        if (tab !== null) {
          const ordered = tabFor(answer);
          if (ordered.tab.kind === "go") tab.location.href = ordered.tab.url;
          else tab.close();
          result = ordered.result;
        }
        if (library !== null) update(afterOpen(state, library, reviewId, result, Date.now()));
        refresh();
      });
    }
    function act(reviewId, action, choice = {}) {
      const decision = decide(library, state, reviewId, action, choice);
      switch (decision.kind) {
        case "none":
          return;
        case "handoff":
          keeper.ask(reviewId + ":copy");
          update(withDialog(withPanel(state, reviewId, "no_agent"), null));
          return;
        case "already":
          update(withNote(state, reviewId, { text: decision.text, tone: "info", untilAnswered: true }, Date.now()));
          return;
        case "confirm":
          update(withDialog(state, reviewId, decision.action));
          return;
        case "request":
          update(withDialog(state, null));
          void client.post("catalog.request", decision.body).then((answer) => {
            if (library !== null) update(afterRequest(state, library, reviewId, decision.body.action, answer, Date.now()));
            refresh();
          });
          return;
        case "open":
          update(withDialog(state, null));
          open(reviewId, decision.body, decision.tab);
          return;
      }
    }
    function star(reviewId, starred) {
      update(beginStar(state, reviewId));
      void client.post("catalog.star", { review: reviewId, starred }).then((answer) => {
        update(afterStar(state, reviewId, starred, answer, Date.now(), asker.nextNumber()));
        refresh();
      });
    }
    function startRename(target) {
      const inputKey = nameKey(target) + "-input";
      keeper.ask(inputKey);
      update(beginEdit(state, target));
    }
    function closeField(target) {
      const field = state.renaming;
      const isOpen = field !== null && targetKey(field) === targetKey(target);
      update(isOpen ? cancelEdit(state) : forgetDraft(state, target));
    }
    function commit(input) {
      const target = targetOf(input);
      const name = nameToSend(input.value, input.getAttribute("data-current") ?? "", input.getAttribute("data-original") ?? "");
      if (name === null) {
        closeField(target);
        return;
      }
      update(beginRename(state, target, name));
      void client.post("catalog.rename", renameBody(target, name)).then((answer) => {
        update(afterRename(state, target, name, answer, Date.now(), asker.nextNumber()));
        refresh();
      });
    }
    function copyMessage(reviewId) {
      const entry = library?.byReview.get(reviewId);
      if (library === null || entry === void 0) return;
      const message = handoffFor(entry.session, library.stateDir);
      void copyText(message, { clipboard: navigator.clipboard, document }).then((copied) => {
        update(withCopied(state, reviewId, copied));
      });
    }
    function press(chosen, pressed) {
      const id = pressed.getAttribute("data-review") ?? "";
      const expanded = pressed.getAttribute("aria-expanded") === "true";
      switch (chosen) {
        case "open":
          act(id, "open");
          return;
        case "pickup":
        case "launch":
          update(withMenu(state, null));
          act(id, chosen);
          return;
        case "menu":
          if (!expanded) keeper.ask(id + ":pickup");
          update(withMenu(state, expanded ? null : id));
          return;
        case "star":
          star(id, pressed.getAttribute("aria-pressed") !== "true");
          return;
        case "rename":
          startRename({ kind: "review", review: id });
          return;
        case "rename-session":
          startRename({ kind: "session", session: pressed.getAttribute("data-session") ?? "", card: cardIdAt(pressed) });
          return;
        case "pages":
          update(withPagesOpen(state, id, !expanded));
          return;
        case "more":
          update(withCardMore(state, pressed.getAttribute("data-card") ?? "", !expanded));
          return;
        case "handoff":
          keeper.ask(id + ":copy");
          update(withPanel(state, id, pressed.closest(".lib-note") === null ? "no_agent" : "refused"));
          return;
        case "copy":
          copyMessage(id);
          return;
        case "close-panel":
          update(withPanel(state, null));
          return;
        case "show-missing":
          update(withShowMissing(state, true));
          return;
        case "hide-missing":
          update(withShowMissing(state, false));
          return;
        case "reload":
          window.location.reload();
          return;
        case "move":
          act(id, clickActionOf(pressed.getAttribute("data-action")), { confirmed: true });
          return;
        case "read":
          act(id, "open", { read: true });
          return;
        case "cancel":
          update(withDialog(state, null));
          return;
      }
    }
    function onClick(event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const header = target.closest("summary");
      const control = target.closest("button, input");
      if (header !== null) {
        event.preventDefault();
        const typing = event.detail === 0 && renameField(document.activeElement) !== null;
        if (control === null && !typing) {
          const card = header.parentElement;
          if (card !== null) update(withExpanded(state, cardIdAt(header), !card.hasAttribute("open")));
        }
      }
      if (!(control instanceof HTMLButtonElement) || control.disabled) return;
      const pressed = actOf(control.getAttribute("data-act"));
      if (pressed !== null) press(pressed, control);
    }
    main.addEventListener("click", onClick);
    banner.addEventListener("click", onClick);
    dialog.addEventListener("click", onClick);
    dialog.addEventListener("close", () => {
      update(withDialog(state, null));
    });
    document.addEventListener(
      "pointerdown",
      () => {
        pointerDown = true;
      },
      true
    );
    for (const ended of ["pointerup", "pointercancel"]) {
      document.addEventListener(
        ended,
        () => {
          pointerDown = false;
        },
        true
      );
    }
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || state.menu === null) return;
      keeper.ask(state.menu + ":menu");
      update(withMenu(state, null));
    });
    main.addEventListener("input", (event) => {
      const input = renameField(event.target);
      if (input !== null) state = withDraft(state, targetOf(input), input.value);
    });
    main.addEventListener("keydown", (event) => {
      const input = renameField(event.target);
      if (input === null || event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      const target = targetOf(input);
      settled.add(input);
      keeper.ask(nameKey(target));
      if (event.key === "Enter") {
        commit(input);
        return;
      }
      event.stopPropagation();
      closeField(target);
    });
    main.addEventListener("focusout", (event) => {
      const input = renameField(event.target);
      if (input === null || drawing || settled.has(input) || !input.isConnected) return;
      settled.add(input);
      const later2 = () => {
        window.setTimeout(() => {
          commit(input);
        }, 0);
      };
      if (pointerDown) document.addEventListener("pointerup", later2, { capture: true, once: true });
      else later2();
    });
    search.addEventListener("input", () => {
      update(withQuery(state, search.value));
    });
    project.addEventListener("change", () => {
      update(withProject(state, project.value));
    });
    Reflect.set(window, "__laheCatalogPollNow", () => asker.refresh());
    draw();
    refresh();
  }
  var elements = pageElements();
  if (elements !== null) {
    const token = document.querySelector('meta[name="' + CATALOG_TOKEN_META + '"]')?.getAttribute("content") ?? "";
    if (token === "") {
      const status = document.getElementById("lahe-catalog-status");
      if (status !== null) status.textContent = TOKEN_MISSING;
    } else {
      start(elements, token);
    }
  }

  // lahe-register:src/browser/library-page/main.ts
  var converted = Object.assign({}, main_exports);
  globalThis.LAHE = globalThis.LAHE || {};
})();
