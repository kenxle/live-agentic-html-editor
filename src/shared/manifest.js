/*
 * read-when: Adding a file under src that is not TypeScript, or changing which entry a browser file is built from.
 */

// The file manifest: one owner per file, and what the two browser files are built from.
//
// Owner: 0A-kernel, and FROZEN AT CP0. Read by scripts/build-layer.js,
// scripts/lint.js (the completeness check), and every builder who needs to know
// whether a file is theirs. A change to this file goes through the
// orchestrator.
//
// This is the plan's ownership table as code. Three jobs.
//
// 1. ONE OWNER PER FILE. Four builders work in parallel in every phase and the
//    merge is the expensive part. A file with two owners is a conflict every
//    time both touch it; a file with none is a thing nobody built. A builder
//    who needs a file they do not own asks the orchestrator rather than editing
//    it, or the change goes in a file they do own.
//
// 2. THE TWO ENTRIES. The library ships as one built file that a page loads
//    with one script line (D1), and the Library page has one of its own. Each is
//    built from one TypeScript entry, whose imports bring in the rest.
//    See scripts/build-layer.js.
//
// 3. THE FILES THAT DO NOT EXIST YET. Entries carrying `planned: true` name a
//    file a later task creates. They are here because the ownership question
//    has to have an answer BEFORE the file exists, which is the whole reason
//    two tasks stopped implicitly claiming the same work. The build script
//    skips them until they land.
//
// Bundling is development tooling, not a runtime dependency: a user clones
// the repo and adds the built file to a page. The built artifact is committed,
// which is only safe because the gate checks it is current. BUILDERS NEVER
// COMMIT dist/; the orchestrator rebuilds it once at each checkpoint.
//
// Node-only. Not part of the bundle it describes.

"use strict";

var LAYER_FILES = [
  {
    path: "src/browser/review-layer/main.ts",
    owner: "TypeScript B12",
    why: "the review layer's entry: one copy on a page, the start from the script tag, and window.LAHE. It imports the rest"
  }
];

// Files that are NOT in the bundle, listed so the ownership question has an
// answer for every file in src/.
var NON_BUNDLE_FILES = [
  { path: "src/shared/contracts.js", owner: "0A-kernel", why: "Node-side barrel re-export. Nothing is defined in it" },
  { path: "src/shared/manifest.js", owner: "0A-kernel, FROZEN at CP0", why: "Node only. This file" },

  { path: "src/server/rendering/lahe_render.lua", owner: "TypeScript SV1", why: "the pandoc filter pandoc.ts renders through; lint compiles it with luac or pandoc's own Lua" }
];

// What the Library page's file, LIBRARY_OUTPUT, is built from. The helper serves
// it through catalog.asset.
var CATALOG_PAGE = [
  {
    path: "src/browser/library-page/main.ts",
    owner: "Library 2.2",
    why: "the Library page script, which imports everything else the page needs"
  }
];

// The TypeScript migration's one-line forwarders. Each stays at an old path
// that unconverted callers still require, and holds only
// `module.exports = require("<new path>.ts")`, or, for a module the browser
// also loads, `Object.assign({}, require(...))`, an ordinary object old code may
// write to. The .ts file it points at is owned by its folder, not by this
// manifest. Removed in the finishing slice.
var FORWARDERS = [
  {
    path: "src/layer/index.js",
    owner: "TypeScript B12",
    why: "forwards to src/browser/review-layer/boot/boot.ts. Nothing loads it; the page's file is built from main.ts"
  },
  {
    path: "src/layer/editing.js",
    owner: "TypeScript B11d",
    why: "forwards to src/browser/review-layer/editing/editing.ts, for tests that are still JavaScript"
  },
  {
    path: "src/cli/index.js",
    owner: "TypeScript CLI-6",
    why: "forwards to src/cli/main.ts for the tests"
  },
  {
    path: "src/cli/commands/add.js",
    owner: "TypeScript CLI-6",
    why: "forwards to add.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/hook.js",
    owner: "TypeScript CLI-6",
    why: "forwards to hook.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/install.js",
    owner: "TypeScript CLI-6",
    why: "forwards to install.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/library.js",
    owner: "TypeScript CLI-6",
    why: "forwards to library.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/menubar.js",
    owner: "TypeScript CLI-6",
    why: "forwards to menubar.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/monitor.js",
    owner: "TypeScript CLI-6",
    why: "forwards to monitor.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/reply.js",
    owner: "TypeScript CLI-6",
    why: "forwards to reply.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/review.js",
    owner: "TypeScript CLI-6",
    why: "forwards to review.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/serve.js",
    owner: "TypeScript CLI-6",
    why: "forwards to serve.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/session.js",
    owner: "TypeScript CLI-6",
    why: "forwards to session.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/status.js",
    owner: "TypeScript CLI-6",
    why: "forwards to status.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/style.js",
    owner: "TypeScript CLI-6",
    why: "forwards to style.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/write.js",
    owner: "TypeScript CLI-6",
    why: "forwards to write.ts beside it for the tests"
  },
  {
    path: "src/cli/codex_monitor.js",
    owner: "TypeScript CLI-6",
    why: "the old path of the Codex watcher, which runs from src/cli/watch/codex-worker.ts"
  },
  {
    path: "src/cli/ask_helper.js",
    owner: "TypeScript CLI-1",
    why: "forwards to ask-server.ts and find-server.ts of src/cli/server/ for the tests"
  },
  {
    path: "src/layer/inject.js",
    owner: "TypeScript B11e",
    why: "forwards to src/browser/review-layer/boot/inject.ts, for tests that are still JavaScript"
  },
  {
    path: "src/layer/tab_active.js",
    owner: "TypeScript B7b",
    why: "forwards to rail/tabs/active.ts, for tests that are still JavaScript"
  },
  {
    path: "src/layer/tab_done.js",
    owner: "TypeScript B8b",
    why: "forwards to rail/tabs/done.ts, for tests that are still JavaScript"
  },
  {
    path: "src/layer/tab_edits.js",
    owner: "TypeScript B7b",
    why: "forwards to rail/tabs/edits.ts, for tests that are still JavaScript"
  },
  {
    path: "src/service/routes.js",
    owner: "TypeScript SV5b",
    why: "forwards to the router and route-matching modules of src/server/http/"
  },
  {
    path: "src/layer/comments.js",
    owner: "TypeScript B10b",
    why: "forwards to the comment modules of src/browser/review-layer/review/, for tests that are still JavaScript"
  },
  {
    path: "src/service/addresses.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/sites/addresses.ts for the helper"
  },
  {
    path: "src/service/static_servers.js",
    owner: "TypeScript SV2",
    why: "forwards to the static-servers and folder-pages modules of src/server/sites/"
  },
  {
    path: "src/service/self_stop.js",
    owner: "TypeScript SV2",
    why: "forwards to the state-id and self-stop modules of src/server/system/"
  },
  {
    path: "src/service/review_writer.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/store/review-writer.ts for the projection"
  },
  {
    path: "src/service/wake_feed.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/sessions/wake-feed.ts for agent_sessions, routes and the commands"
  },
  {
    path: "src/service/log.js",
    owner: "TypeScript SV2",
    why: "forwards to the helper-log and event-log modules of src/server/store/"
  },
  {
    path: "src/layer/catalog/view_model.js",
    owner: "TypeScript B13",
    why: "forwards to the src/browser/library-page/ modules that hold the Library page's rules, for tests that are still JavaScript"
  },
  {
    path: "src/layer/listeners.js",
    owner: "TypeScript B1",
    why: "forwards to src/browser/review-layer/listeners.ts, for tests that are still JavaScript"
  },
  {
    path: "src/layer/selection.js",
    owner: "TypeScript B1",
    why: "forwards to src/browser/review-layer/anchoring/selection.ts, for tests that are still JavaScript"
  },
  {
    path: "src/layer/blocks.js",
    owner: "TypeScript B1",
    why: "forwards to the two src/browser/review-layer/anchoring/block*.ts modules, for tests that are still JavaScript"
  },
  {
    path: "src/layer/pointing.js",
    owner: "TypeScript B4",
    why: "forwards to src/browser/review-layer/anchoring/pointing.ts, for tests that are still JavaScript"
  },
  {
    path: "src/layer/protect.js",
    owner: "TypeScript B5",
    why: "forwards to the four registered modules of protection/, for tests that are still JavaScript; loads replay too, which listens for a released edit"
  },
  {
    path: "src/layer/replay.js",
    owner: "TypeScript B5",
    why: "forwards to the ten registered modules of review/ that make up replay, for tests that are still JavaScript"
  },
  {
    path: "src/layer/highlight.js",
    owner: "TypeScript B4",
    why: "forwards to the eight registered modules of protection/ and rail/, for tests that are still JavaScript"
  },
  {
    path: "src/layer/sync.js",
    owner: "TypeScript B9c",
    why: "forwards to the twenty-five registered modules of review/sync/ and review/reload/"
  },
  {
    path: "src/layer/reload_parts.js",
    owner: "TypeScript B9c",
    why: "an empty stub that nothing loads; delete the file and this entry together"
  },
  {
    path: "src/layer/overlay.js",
    owner: "TypeScript B6c",
    why: "forwards to the seventeen registered modules of rail/ that make up the rail, for tests that are still JavaScript"
  },
  {
    path: "src/layer/sync_parts.js",
    owner: "TypeScript B9c",
    why: "an empty stub that nothing loads; delete the file and this entry together"
  },
  {
    path: "src/layer/rail_parts.js",
    owner: "TypeScript B6c",
    why: "empty: overlay.js was its last reader. To delete at cleanup, with this entry"
  },
  {
    path: "src/layer/zoom.js",
    owner: "TypeScript B7a",
    why: "forwards to the two registered modules of rail/, for tests that are still JavaScript"
  },
  {
    path: "src/layer/conflict_toast.js",
    owner: "TypeScript B1",
    why: "forwards to src/browser/review-layer/rail/conflict-toast.ts, for tests that are still JavaScript"
  },
  {
    path: "src/layer/anchor.js",
    owner: "TypeScript B3",
    why: "forwards to the seven registered modules of src/browser/review-layer/anchoring/, for tests that are still JavaScript"
  },
  {
    path: "src/layer/store.js",
    owner: "TypeScript B2",
    why: "forwards to src/browser/review-layer/storage/store.ts, for scripts and tests that are still JavaScript"
  },
  {
    path: "src/layer/style_switch.js",
    owner: "TypeScript B2",
    why: "forwards to the three rail/style-*.ts modules, for tests that are still JavaScript"
  },
  {
    path: "src/layer/export.js",
    owner: "3C",
    why: "forwards to src/browser/review-layer/review/export.ts, for tests that are still JavaScript"
  },
  {
    path: "src/shared/lifecycle.js",
    owner: "TypeScript C5",
    why: "forwards to src/domain/lifecycle.ts, for the service and tests"
  },
  {
    path: "src/shared/merge.js",
    owner: "TypeScript C5",
    why: "forwards to src/browser/review-layer/storage/merge.ts, for tests that are still JavaScript"
  },
  {
    path: "src/shared/regions.js",
    owner: "TypeScript C5",
    why: "forwards to src/browser/review-layer/anchoring/regions.ts, for tests that are still JavaScript"
  },
  {
    path: "src/shared/uniqueness.js",
    owner: "TypeScript C5",
    why: "forwards to src/browser/review-layer/anchoring/uniqueness.ts, for tests that are still JavaScript"
  },
  {
    path: "src/shared/review_format.js",
    owner: "TypeScript C5",
    why: "forwards to the four src/domain/review-*.ts modules, for the service, the CLI, tests that are still JavaScript"
  },
  {
    path: "src/shared/record_fixtures.js",
    owner: "TypeScript C5",
    why: "forwards to test/support/data/record-fixtures.ts, for tests that are still JavaScript. Not in the bundle"
  },
  {
    path: "src/shared/protocol.js",
    owner: "TypeScript C4",
    why: "forwards to src/contract/protocol.ts, which re-exports the seventeen protocol modules, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/shared/script_line.js",
    owner: "TypeScript S0b",
    why: "forwards to src/server/sites/script-line.ts for add, heal, page_routes and catalog_reader"
  },
  {
    path: "src/shared/elapsed.js",
    owner: "TypeScript S0c",
    why: "forwards to src/domain/elapsed.ts for reviews, store's Node branch and contracts"
  },
  {
    path: "src/shared/markers.js",
    owner: "TypeScript C1",
    why: "forwards to src/contract/markers.ts for normalize, regions, the service's Markdown render and contracts"
  },
  {
    path: "src/shared/failures.js",
    owner: "TypeScript C1",
    why: "forwards to src/contract/failures.ts for protocol, the service's review writer and contracts"
  },
  {
    path: "src/shared/style_rules.js",
    owner: "TypeScript C1",
    why: "forwards to src/contract/style-rules.ts for the service's styles and contracts"
  },
  {
    path: "src/shared/normalize.js",
    owner: "TypeScript C2",
    why: "forwards to the nine modules of src/domain/ that replace it, for the service, the CLI, record, regions, uniqueness and contracts"
  },
  {
    path: "src/shared/record.js",
    owner: "TypeScript C3",
    why: "forwards to the twenty-two modules of src/contract/ and src/domain/ that replace it, for the service, the CLI, lifecycle, merge, review_format and tests"
  },
  {
    path: "src/shared/epoch.js",
    owner: "TypeScript C1",
    why: "forwards to src/browser/review-layer/editing/write-epoch.ts for replay's Node branch and contracts"
  },
  {
    path: "src/shared/gestures.js",
    owner: "TypeScript C1",
    why: "forwards to src/domain/gestures.ts for review_format and contracts"
  },
  {
    path: "src/service/state_dir.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/store/state-dir.ts, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/service/tab_icon.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/rendering/tab-icon.ts, for page_routes, markdown, catalog_page and tests"
  },
  {
    path: "src/service/watchers.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/sessions/watchers.ts, for agent_sessions and tests"
  },
  {
    path: "src/service/name_server.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/sites/name-server.ts, for addresses and tests"
  },
  {
    path: "src/service/heal.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/sites/heal.ts, for reviews, page_routes, markdown_links and status"
  },
  {
    path: "src/service/source_stamp.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/system/source-stamp.ts, for the CLI and tests"
  },
  {
    path: "src/service/login_item.js",
    owner: "TypeScript SV1",
    why: "forwards to the six src/server/system/ modules, for the CLI, the helper and tests"
  },
  {
    path: "src/service/pandoc.js",
    owner: "TypeScript SV1",
    why: "forwards to the three pandoc modules in src/server/rendering/, for markdown.js and tests"
  },
  {
    path: "src/service/markdown_links.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/sites/home-boundary.ts and src/server/rendering/markdown-links.ts, for the service and tests"
  },
  {
    path: "src/service/styles.js",
    owner: "TypeScript SV2",
    why: "forwards to the four src/server/rendering/style*.ts modules, for the service, the CLI and tests"
  },
  {
    path: "src/service/sites.js",
    owner: "TypeScript SV3",
    why: "forwards to the site registry modules of src/server/sites/, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/service/site_index.js",
    owner: "TypeScript SV3",
    why: "forwards to src/server/sites/site-index.ts, for the service and tests"
  },
  {
    path: "src/service/markdown.js",
    owner: "TypeScript SV3",
    why: "forwards to the Markdown page modules of src/server/rendering/, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/service/summary.js",
    owner: "TypeScript SV6",
    why: "forwards to src/server/menu-bar/summary.ts, with SUMMARY_FILE and LIST_MAX, for the service and tests"
  },
  {
    path: "src/service/menubar.js",
    owner: "TypeScript SV2",
    why: "forwards to the three src/server/menu-bar/ modules, for the service, the CLI, the gate script and tests"
  },
  {
    path: "src/service/auth.js",
    owner: "TypeScript SV3",
    why: "forwards to the auth, catalog-check, site-check and proof modules of src/server/http/, for the service and tests"
  },
  {
    path: "src/service/agent_sessions.js",
    owner: "TypeScript SV3",
    why: "forwards to the five session modules of src/server/sessions/, for the service, the CLI and tests"
  },
  {
    path: "src/service/real_paths.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/store/real-paths.ts, for tests"
  },
  {
    path: "src/service/review_files.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/store/review-files.ts, for the service and tests"
  },
  {
    path: "src/service/page_routes.js",
    owner: "TypeScript SV4",
    why: "forwards to the site modules of src/server/sites/, for the service, the CLI and tests"
  },
  {
    path: "src/service/rebuild.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/sites/rebuild.ts, for the service and tests"
  },
  {
    path: "src/service/review_owners.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/store/review-owners.ts"
  },
  {
    path: "src/service/projection.js",
    owner: "TypeScript SV4",
    why: "forwards to the projection modules of src/server/store/"
  },
  {
    path: "src/service/replies.js",
    owner: "TypeScript SV4",
    why: "forwards to the reply modules of src/server/store/"
  },
  {
    path: "src/service/handled_check.js",
    owner: "TypeScript SV4",
    why: "forwards to the handled check modules of src/server/store/"
  },
  {
    path: "src/service/catalog_requests.js",
    owner: "TypeScript SV5a",
    why: "forwards to the requests and attach modules of src/server/library/"
  },
  {
    path: "src/service/catalog_store.js",
    owner: "TypeScript SV5a",
    why: "forwards to src/server/library/store.ts"
  },
  {
    path: "src/service/catalog_actions.js",
    owner: "TypeScript SV6",
    why: "forwards to src/server/library/actions.ts"
  },
  {
    path: "src/service/catalog_launch.js",
    owner: "TypeScript SV5a",
    why: "forwards to the launch and launch-handoff modules of src/server/library/"
  },
  {
    path: "src/service/catalog_page.js",
    owner: "TypeScript SV5a",
    why: "forwards to src/server/library/page.ts"
  },
  {
    path: "src/service/catalog_sites.js",
    owner: "TypeScript SV5b",
    why: "forwards to the site-plan and sites modules of src/server/library/"
  },
  {
    path: "src/service/reviews.js",
    owner: "TypeScript SV5b",
    why: "forwards to the reviews and window-table modules of src/server/store/"
  },
  {
    path: "src/service/catalog_reader.js",
    owner: "TypeScript SV6",
    why: "forwards to src/server/library/reader.ts"
  },
  {
    path: "src/service/request_door.js",
    owner: "TypeScript SV7",
    why: "forwards to src/server/http/request-door.ts for the helper"
  },
  {
    path: "src/service/index.js",
    owner: "TypeScript SV7",
    why: "forwards to src/server/main.ts for the commands, the scripts and the tests"
  }
];

var BUNDLE_OUTPUT = "dist/lahe-layer.js";
var LIBRARY_OUTPUT = "dist/lahe-library.js";
var GLOBAL_NAMESPACE = "LAHE";

function allFiles() {
  return LAYER_FILES.concat(NON_BUNDLE_FILES, CATALOG_PAGE, FORWARDERS);
}

function entryFor(path) {
  var all = allFiles();
  for (var i = 0; i < all.length; i += 1) {
    if (all[i].path === path) return all[i];
  }
  return null;
}

function ownerOf(path) {
  var entry = entryFor(path);
  return entry ? entry.owner : null;
}

// The one entry the review layer's file is built from.
function builtFiles() {
  return LAYER_FILES.filter(function (entry) {
    return entry.planned !== true;
  });
}

// Paths a later task still has to create. The gate reports them so "nobody
// built it" is visible rather than discovered at a checkpoint.
function plannedFiles() {
  return allFiles().filter(function (entry) {
    return entry.planned === true;
  });
}

// The one entry the Library page's file is built from.
function libraryFiles() {
  return CATALOG_PAGE.filter(function (entry) {
    return entry.planned !== true;
  });
}

// Paths on the Phase 4B cleanup batch. Nothing is deleted during the build.
function cutFiles() {
  return allFiles().filter(function (entry) {
    return entry.cut === true;
  });
}

module.exports = {
  LAYER_FILES: LAYER_FILES,
  NON_BUNDLE_FILES: NON_BUNDLE_FILES,
  CATALOG_PAGE: CATALOG_PAGE,
  FORWARDERS: FORWARDERS,
  BUNDLE_OUTPUT: BUNDLE_OUTPUT,
  LIBRARY_OUTPUT: LIBRARY_OUTPUT,
  GLOBAL_NAMESPACE: GLOBAL_NAMESPACE,
  allFiles: allFiles,
  entryFor: entryFor,
  ownerOf: ownerOf,
  builtFiles: builtFiles,
  libraryFiles: libraryFiles,
  plannedFiles: plannedFiles,
  cutFiles: cutFiles
};
