// read-when: Changing how an agent session carries a human name (`--name`, `lahe session name`) and how the rail banner shows it, or when its tests fail.

// A LAHE agent session can carry the human's name for it.
//
// Ken runs many agents at once, and "s_9a3835ce54bc9e66" does not say which
// window to go check. Claude Code tells the agent the name after /rename, so the
// agent passes it on: `lahe review ... --name`, `lahe session takeover <id>
// --name`, and `lahe session name <id> "<name>"` when it changes. The rail's
// banner then says which agent to check.
//
// Spec: docs/features/20260916.04_unanswered_prominence/01_spec_unanswered_prominence.md,
// "Session names".

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = Object.assign({}, require("../../src/contract/agent-commands.ts"), require("../../src/contract/agent-liveness.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/contract/field-class.ts"), require("../../src/contract/run-limits.ts"), require("../../src/contract/choice.ts"), require("../../src/contract/item-check.ts"), require("../../src/domain/mint.ts"), require("../../src/domain/page-identity.ts"), require("../../src/domain/stamp-source.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"), require("../../src/domain/tool-round.ts"), require("../../src/domain/thread.ts"), require("../../src/domain/page-check.ts"), require("../../src/domain/reply-unread.ts"), require("../../src/domain/accepted-page-texts.ts"), require("../../src/domain/subject.ts"), require("../../src/domain/change-text.ts"), require("../../src/domain/revert.ts"), require("../../src/domain/run-record.ts"), require("../../src/domain/run-check.ts"), require("../../src/domain/proofread.ts"), require("../../src/domain/choice-state.ts"));
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const logModule = require("../../src/server/store/event-log.ts");
const reviewsModule = require("../../src/server/store/reviews.ts");
const routes = Object.assign({}, require("../../src/server/http/routes.ts"), require("../../src/server/http/route-match.ts"));
const sessionCommand = require("../../src/cli/commands/session.ts");
const { ACTIONS, parseSession } = require("../../src/cli/session/session-args.ts");
const { rowLine, sessionRows } = require("../../src/cli/session/session-rows.ts");

const FIELD = protocol.AGENT_LIVENESS.FIELD;

function tempState() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-session-names-"));
}

async function runSession(args) {
  const out = [];
  const err = [];
  const code = await sessionCommand.run(args, {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text)
  });
  return { code, stdout: out.join(""), stderr: err.join("") };
}

// ---------------------------------------------------------------------------
// The commands
// ---------------------------------------------------------------------------

test("`lahe session name <id> <name>` sets and clears the name", async () => {
  const dir = tempState();
  agentSessions.createStore({ dir }).create({ id: "s_cli" });

  const set = await runSession(["name", "s_cli", "lahe updates 9/16", "--state-dir", dir]);
  assert.equal(set.code, protocol.CLI_EXIT.OK, set.stderr);
  assert.match(set.stdout, /s_cli/);
  assert.equal(agentSessions.createStore({ dir }).read("s_cli").name, "lahe updates 9/16");

  const cleared = await runSession(["name", "s_cli", "", "--state-dir", dir]);
  assert.equal(cleared.code, protocol.CLI_EXIT.OK, cleared.stderr);
  assert.equal(agentSessions.createStore({ dir }).read("s_cli").name, undefined);

  const missing = await runSession(["name", "s_cli", "--state-dir", dir]);
  assert.equal(missing.code, protocol.CLI_EXIT.BAD_USAGE, "the name itself is required, even if empty");
});

test("`lahe session takeover <id> --name` parses, and --name is refused where it means nothing", () => {
  assert.deepEqual(
    (({ action, id, name }) => ({ action, id, name }))(parseSession(["takeover", "s_abc", "--name", "new window"]).args),
    { action: "takeover", id: "s_abc", name: "new window" }
  );
  assert.equal(parseSession(["takeover", "s_abc", "--name"]).state, "bad", "--name needs a value");
  assert.equal(parseSession(["close", "s_abc", "--name", "x"]).state, "bad", "close takes no name");
  assert.ok(ACTIONS.includes("name"));
  assert.match(sessionCommand.USAGE, /lahe session name|name +/);
});

test("`lahe session list` prints the name after the id, quoted, and --json carries it", async () => {
  const dir = tempState();
  const store = agentSessions.createStore({ dir });
  store.create({ id: "s_list_named", name: 'lahe "updates" 9/16' });
  store.create({ id: "s_list_plain" });

  const rows = sessionRows({ dir, nowMs: Date.now() });
  const named = rows.find((row) => row.id === "s_list_named");
  const plain = rows.find((row) => row.id === "s_list_plain");
  assert.equal(named.name, 'lahe "updates" 9/16');
  assert.equal(plain.name, null);

  const line = rowLine(named, Date.now());
  assert.ok(line.startsWith('s_list_named  "lahe \\"updates\\" 9/16"  open'), line);
  assert.ok(rowLine(plain, Date.now()).startsWith("s_list_plain  open"));

  const text = await runSession(["list", "--state-dir", dir]);
  assert.match(text.stdout, /s_list_named {2}"lahe \\"updates\\" 9\/16"/);
  const json = await runSession(["list", "--json", "--state-dir", dir]);
  const parsed = json.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(parsed.find((row) => row.id === "s_list_named").name, 'lahe "updates" 9/16');
});

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// `lahe session name <id> --from-review <review>` (LAHE Library 2.1, Launch)
// ---------------------------------------------------------------------------
//
// A launched agent's session is named after the document. The CLI reads the
// review's display name itself, so a page-set title never passes through a
// shell string.

function reviewWithTitle(dir, id, sessionId, title) {
  const doc = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-from-review-doc-")), "doc.html");
  fs.writeFileSync(doc, "<p>doc</p>");
  const log = logModule.createEventLog({ dir });
  reviewsModule.createReviews({ dir, log }).create({ id, agent_session_id: sessionId, target_path: doc });
  const file = require("../../src/server/store/state-dir.ts").reviewJsonPath(dir, id);
  fs.writeFileSync(file, JSON.stringify({ review: {}, pages: [{ title, path: "/doc.html", items: [] }] }));
  const later = new Date(Date.now() + 60 * 1000);
  fs.utimesSync(file, later, later);
}

test("`lahe session name <id> --from-review <review>` names the session after the review's display name", async () => {
  const dir = tempState();
  agentSessions.createStore({ dir }).create({ id: "s_doc" });
  reviewWithTitle(dir, "r_doc", "s_doc", "Feature Brief: \"Quoted\" $(touch /tmp/nope)");
  const result = await runSession(["name", "s_doc", "--from-review", "r_doc", "--state-dir", dir]);
  assert.equal(result.code, protocol.CLI_EXIT.OK, result.stderr);
  assert.equal(agentSessions.createStore({ dir }).read("s_doc").name, "Feature Brief: \"Quoted\" $(touch /tmp/nope)");
  assert.match(result.stdout, /agent session s_doc is named "Feature Brief/);
});

test("`--from-review` refuses an unknown review, a review of another session, and a missing review id", async () => {
  const dir = tempState();
  const store = agentSessions.createStore({ dir });
  store.create({ id: "s_doc" });
  store.create({ id: "s_other" });
  reviewWithTitle(dir, "r_doc", "s_doc", "Doc");
  const unknown = await runSession(["name", "s_doc", "--from-review", "r_ghost", "--state-dir", dir]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /no review "r_ghost"/);
  const other = await runSession(["name", "s_other", "--from-review", "r_doc", "--state-dir", dir]);
  assert.equal(other.code, 1);
  assert.match(other.stderr, /review r_doc belongs to agent session s_doc, not s_other/);
  assert.equal(store.read("s_other").name, undefined);
  const bare = await runSession(["name", "s_doc", "--from-review"]);
  assert.equal(bare.code, protocol.CLI_EXIT.BAD_USAGE);
  const unsafe = await runSession(["name", "s_doc", "--from-review", "../x"]);
  assert.equal(unsafe.code, protocol.CLI_EXIT.BAD_USAGE);
});
