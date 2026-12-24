---
read-when: Finding where a source file moves in the TypeScript migration, or which slice converts it.
---

# Target layout: every source file, where it goes, and which slice moves it

Each row is one file under `src/` today. "Slice" names the plan slice that converts it; see [the plan](../02_plan_typescript_migration.md#slices). File names become kebab-case. A slice may split a file into several files inside the same target folder; it may not move code into another slice's folder. Exported names stay as they are during conversion, so the old callers keep working; the area's finishing slice renames them.

## The folders

| Folder | Runs in | May import | Holds |
| --- | --- | --- | --- |
| `src/contract/` | anywhere | nothing in `src/` | The wire contract: record and message types, constant tables (routes, headers, markers, failure codes, style rules) and the functions that parse untrusted wire data into those types. |
| `src/domain/` | anywhere | `contract` | Logic that the server and the browser both run and must agree on. |
| `src/server/` | Node | `contract`, `domain` | The local HTTP server, the review store, agent sessions, sites and rendering, the Library's server side, the login item and the menu bar's summary. Was `src/service/`. |
| `src/cli/` | Node | `contract`, `domain`, `server` | The `lahe` commands. |
| `src/browser/review-layer/` | browser | `contract`, `domain` | The review layer injected into a reviewed page. Was `src/layer/`. |
| `src/browser/library-page/` | browser | `contract`, `domain` | The Library page's script. Was `src/layer/catalog/` and `copy_text.js`. |

The compiler enforces the "may import" column: each folder is its own TypeScript project, and a project can only reach the projects it references. The server and CLI projects get Node's types and no DOM; the browser projects get the DOM and no Node types; `contract` and `domain` get neither.

## `src/shared/` (contract wave)

| Today | Target | Slice |
| --- | --- | --- |
| `shared/elapsed.js` | `domain/elapsed.ts` | S0c (the browser pilot) |
| `shared/markers.js` | `contract/markers.ts` | C1 |
| `shared/failures.js` | `contract/failures.ts` | C1 |
| `shared/style_rules.js` | `contract/style-rules.ts` | C1 |
| `shared/gestures.js` | `domain/gestures.ts` (vocabulary constants may go to `contract/gestures.ts`) | C1 |
| `shared/epoch.js` | `browser/review-layer/editing/write-epoch.ts` (only the browser runs it) | C1 |
| `shared/normalize.js` | `domain/normalize.ts` | C2 |
| `shared/record.js` | `contract/record.ts`, with any logic that is not shape, constant or parsing in `domain/record-rules.ts` | C3 |
| `shared/protocol.js` | `contract/protocol.ts` | C4 |
| `shared/lifecycle.js` | `domain/lifecycle.ts` | C5 |
| `shared/review_format.js` | `domain/review-format.ts` | C5 |
| `shared/merge.js` | `browser/review-layer/storage/merge.ts` (only the browser runs it) | C5 |
| `shared/regions.js` | `browser/review-layer/anchoring/regions.ts` | C5 |
| `shared/uniqueness.js` | `browser/review-layer/anchoring/uniqueness.ts` | C5 |
| `shared/record_fixtures.js` | `test/support/record-fixtures.ts`, and out of the shipped bundle | C5 |
| `shared/contracts.js` | removed; its two importers import the modules directly | C5 |
| `shared/script_line.js` | `server/sites/script-line.ts` | S0b (the Node pilot) |
| `shared/manifest.js` | shrinks as files convert; removed in F1 | F1 |

## `src/service/` to `src/server/` (server chain)

| Today | Target | Slice |
| --- | --- | --- |
| `heal.js` | `server/sites/heal.ts` | SV1 |
| `login_item.js` | `server/system/login-item.ts` | SV1 |
| `name_server.js` | `server/sites/name-server.ts` | SV1 |
| `pandoc.js` | `server/rendering/pandoc.ts` | SV1 |
| `lahe_render.lua` | `server/rendering/lahe_render.lua` (moved unchanged) | SV1 |
| `source_stamp.js` | `server/system/source-stamp.ts` | SV1 |
| `state_dir.js` | `server/store/state-dir.ts` | SV1 |
| `tab_icon.js` | `server/rendering/tab-icon.ts` | SV1 |
| `watchers.js` | `server/sessions/watchers.ts` | SV1 |
| `addresses.js` | `server/sites/addresses.ts` | SV2 |
| `log.js` | `server/store/event-log.ts` | SV2 |
| `markdown_links.js` | `server/rendering/markdown-links.ts` | SV2 |
| `menubar.js` | `server/menu-bar/app.ts` | SV2 |
| `review_writer.js` | `server/store/review-writer.ts` | SV2 |
| `self_stop.js` | `server/system/self-stop.ts` | SV2 |
| `static_servers.js` | `server/sites/static-servers.ts` | SV2 |
| `styles.js` | `server/rendering/styles.ts` | SV2 |
| `wake_feed.js` | `server/sessions/wake-feed.ts` | SV2 |
| `agent_sessions.js` | `server/sessions/`: `agent-sessions.ts`, `session-names.ts`, `monitor-files.ts`, `liveness.ts`, `command-block.ts` | SV3 |
| `auth.js` | `server/http/`: `auth.ts`, `check-parts.ts`, `catalog-check.ts`, `site-check.ts`, `proof.ts` | SV3 |
| `markdown.js` | `server/rendering/markdown.ts`, `markdown-source.ts`, `frontmatter.ts`, `marked-body.ts`, `pandoc-body.ts`, `link-html.ts`, `heading-ids.ts`, `entities.ts`, `doc-style.ts`, `artifact.ts`, `place-beside.ts` | SV3 |
| `sites.js` | `server/sites/sites.ts`, `site-entry.ts`, `site-names.ts`, `registry-files.ts`, `worktree.ts`, `cli-secret.ts` | SV3 |
| `site_index.js` | `server/sites/site-index.ts` | SV3 |
| `replies.js` | `server/store/replies.ts`, `reply-files.ts` | SV4c (import cycle, converted together) |
| `projection.js` | `server/store/review-fold.ts` (SV4a), `projection.ts`, `projector.ts`, `review-projection.ts` | SV4 |
| `page_routes.js` | `server/sites/site-registry.ts`, `page-paths.ts`, `recorded-files.ts`, `gone-worktree.ts`, `moved-page.ts`, `old-origins.ts`, `page-files.ts`, `file-review.ts`, `page-records.ts`, `named-files.ts` (SV4a), `page-routes.ts`, `own-address.ts`, `page-render.ts`, `site-render.ts`, `served-tag.ts`, `page-answers.ts`, `lahe-pages.ts` (SV4b) | SV4 |
| `real_paths.js` | `server/store/real-paths.ts` | SV4a |
| `review_files.js` | `server/store/review-files.ts` | SV4a |
| `rebuild.js` | `server/sites/rebuild.ts` | SV4 |
| `handled_check.js` | `server/store/handled-check.ts`, `page-reading.ts`, `page-verdict.ts`, `run-verdict.ts` | SV4c |
| `review_owners.js` | `server/store/review-owners.ts` | SV4c |
| `catalog_launch.js` | `server/library/launch.ts`, `launch-handoff.ts` | SV5 |
| `catalog_page.js` | `server/library/page.ts`, `page-style.ts` | SV5 |
| `catalog_requests.js` | `server/library/requests.ts`, `request-file.ts`, `attach.ts` | SV5 |
| `catalog_store.js` | `server/library/store.ts` | SV5 |
| `catalog_sites.js` | `server/library/sites.ts`, `site-plan.ts` | SV5b1 |
| `routes.js` | `server/http/`: `routes.ts`, `route-match.ts`, `route-types.ts`, `request-bodies.ts`, `review-routes.ts`, `read-routes.ts`, `write-route.ts`, `cli-routes.ts`, `library-routes.ts`, `wake-lines.ts`, `agent-answer.ts` | SV5 |
| `reviews.js` | `server/store/window-table.ts`, `window-holders.ts`, `ready-file.ts`, `server/system/stall-clock.ts` (SV5b1), `server/store/review-record.ts`, `review-reading.ts`, `review-shelf.ts`, `review-changes.ts`, `reviews.ts`, `server/sites/page-times.ts` (SV5b2) | SV5 |
| `catalog_actions.js` | `server/library/actions.ts`, `action-bodies.ts`, `action-parts.ts`, `open.ts`, `hand-over.ts`, `idle-sessions.ts`, `server/system/stop-ask.ts`, and `server/library/listed-parts.ts` (types) | SV6 |
| (new, under the old files) | `server/store/found-file.ts` | SV6-0 |
| `catalog_reader.js` | `server/library/reader.ts`, `catalog.ts`, `placed-reviews.ts`, `site-changes.ts`, `review-facts.ts`, `last-worked.ts`, `own-page.ts`, `document-checks.ts`, `projects.ts`, `old-servers.ts`, `placing.ts`, `sessions-seen.ts`, `fold-rows.ts`, `row-answer.ts`, `listed-parts.ts` | SV6 |
| (new, with the Library's list) | `domain/library-changes.ts`, `server/library/list-answers.ts`, `browser/library-page/held-list.ts` | SV6d |
| `summary.js` | `server/menu-bar/`: `summary.ts`, `kept-parts.ts`, `kept-sessions.ts`, `reply-watch.ts`, `unread.ts`, `cutoff.ts`, `sections.ts`, `menu-text.ts`; `contract/menu-summary.ts`; `server/library/listed-parts.ts` | SV6 |
| `index.js` | `server/main.ts`, `server-parts.ts`, `loading.ts`, `ready-report.ts`, `direct-start.ts`; `server/system/listeners.ts`, `pages-port.ts`, `one-server.ts`, `beat.ts`, `health-probe.ts`; `server/store/ready-reading.ts`; `server/http/layer-script.ts`, `dispatch.ts`, `bodies.ts`, `answers.ts`, `page-addresses.ts`, `server-request.ts`, `preflight.ts`, `review-requests.ts`, `command-requests.ts`, `library-requests.ts`, `signed-requests.ts` | SV7 |
| `request_door.js` | `server/http/request-door.ts` | SV7 |

## `src/layer/` to `src/browser/` (browser chain)

| Today | Target | Slice |
| --- | --- | --- |
| `listeners.js` | `browser/review-layer/listeners.ts` | B1 |
| `selection.js` | `browser/review-layer/anchoring/selection.ts` | B1 |
| `blocks.js` | `browser/review-layer/anchoring/blocks.ts` | B1 |
| `conflict_toast.js` | `browser/review-layer/rail/conflict-toast.ts` | B1 |
| `choices.js` | `browser/review-layer/review/choices.ts` | B1 |
| `export.js` | `browser/review-layer/review/export.ts` | B1 |
| `store.js` | `browser/review-layer/storage/store.ts` | B2 |
| `style_switch.js` | `browser/review-layer/rail/style-switch.ts` | B2 |
| `anchor.js` | `browser/review-layer/anchoring/`: `anchor.ts`, `mint-reference.ts`, `describe.ts`, `element-readers.ts`, `page-tree.ts`, `reading-session.ts`, `reference.ts`, `page-element.ts`, `page-reading.ts`, `page-headings.ts`, `element-markup.ts`, `signature.ts`, `identity.ts`, `candidates.ts` | B3 |
| `pointing.js` | `browser/review-layer/anchoring/`: `pointing.ts`, `likeness.ts`, `saved-identity.ts` | B4 |
| `highlight.js` | `browser/review-layer/protection/`: `highlight.ts`, `highlight-names.ts`, `surface-names.ts`, `whole-paint.ts`, `passing-marks.ts`, `typing-fence.ts`, `painted-ranges.ts`, `page-stylesheet.ts`, `surface.ts`, `page-scheme.ts`; `browser/review-layer/rail/`: `send-button.ts`, `locked-controls.ts` | B4 |
| `protect.js` | `browser/review-layer/protection/`: `protect.ts`, `page-guard.ts`, `morph-frameworks.ts`, `region-key.ts`, `caret-offset.ts`, `block-snapshot.ts`, `run-snapshot.ts` | B5a |
| `replay.js` | `browser/review-layer/review/`: `replay.ts`, `replay-context.ts`, `settling.ts`, `mutation-gate.ts`, `record-compare.ts`, `split-region.ts`, `conflicts.ts`, `conflict-answer.ts`, `apply-record.ts`, `page-check.ts`, `pass-schedule.ts`, `page-clock.ts`, `page-changes.ts`, `split-pieces.ts`, `bindings.ts`, `record-place.ts`, `lost-state.ts`, `probable-place.ts`, `page-write.ts`, `conflict-card.ts`, `card-marks.ts`, `run-view.ts`, `apply-run.ts`, `place-run.ts`, `run-conflict.ts`, `swappable-block.ts`, `leaf-index.ts`, `choice-paint.ts` | B5b |
| `overlay.js` | `browser/review-layer/rail/`: `rail.ts`, `rail-types.ts`, `rail-names.ts`, `rail-options.ts`, `rail-view.ts`, `rail-messages.ts`, `rail-status.ts`, `rail-draw.ts`, `rail-refresh.ts`, `rail-pieces.ts`, `rail-frame.ts`, `rail-size.ts`, `rail-focus.ts`, `rail-search.ts`, `rail-refusal.ts`, `rail-memory.ts`, `rail-report.ts`, `style-report.ts`, `listener-list.ts`, `card-list.ts`, `card-facts.ts`, `card-view.ts`, `card-node.ts`, `card-attach.ts`, `card-click.ts`, `press-watch.ts`, `pane-order.ts`, `card-place.ts`, `card-wait.ts`, `card-words.ts`, `choice-answer.ts`, `run-summary.ts`, `quote-more.ts`, `held-queue.ts`, `hold-button.ts`, `status-dot.ts`, `status-words.ts`, `agent-answer.ts`, `wait-banner.ts`, `overdue-notice.ts`, `tab-strip.ts`, `empty-pane.ts`, `render-note.ts`, `head-menu.ts`, `head-words.ts`, `shortcuts-panel.ts`, `pdf-tray.ts`, `style-dropdown.ts`, `pane-head.ts`, `pane-search.ts`, `failure-list.ts`, `chip-rows.ts`, `clipboard.ts`, `end-panel.ts`, `end-review-words.ts`, `refusal-panel.ts`, `toast-stack.ts`, `toast-screen.ts`, `toast-swipe.ts`, `rail-grip.ts`, `rail-width.ts`, `rail-morph.ts`, `pill.ts`, `popover.ts`, `elements.ts`, `turn.ts`, `time-words.ts`, `icons.ts`, `rail-theme.ts`, `frame-css.ts`, `head-css.ts`, `card-css.ts`, `foot-css.ts`, `toast-css.ts` | B6 |
| `zoom.js` | `browser/review-layer/rail/zoom.ts`, `zoom-rules.ts`, `zoom-picture.ts`, `zoom-css.ts`, `zoom-button.ts`, `zoom-view.ts`, `zoom-report.ts` | B7 |
| `tab_active.js` | `browser/review-layer/rail/tabs/active.ts`, with `active-types.ts`, `active-row.ts`, `choice-row.ts`, `row-parts.ts`, `filed-elsewhere.ts`, `message-box.ts`, `record-memory.ts`, `held-chip.ts`, `active-css.ts` | B7 |
| `tab_edits.js` | `browser/review-layer/rail/tabs/edits.ts`, with `edit-view.ts`, `edit-row.ts`, `edit-wash.ts`, `edit-css.ts` | B7 |
| `tab_done.js`, the rules | `browser/review-layer/rail/tabs/`: `reply-events.ts`, `reply-fold.ts`, `record-keeper.ts`, `read-marks.ts`, `visits.ts`, `reply-words.ts`, `reply-toasts.ts`, `thread-view.ts`, `proofread.ts`, `continuing.ts`, `record-memory.ts` | B8a |
| `tab_done.js`, the cards | `browser/review-layer/rail/tabs/done.ts`, with `arrivals.ts`, `done-cards.ts`, `thread-node.ts`, `question-node.ts`, `turn-time.ts`, `done-types.ts`, `done-css.ts` | B8b |
| `sync.js`, the reload | `browser/review-layer/review/reload/`: `tab-memory.ts`, `block-scan.ts`, `changed-blocks.ts`, `reading-place.ts`, `steady-page.ts`, `rail-marker.ts`, `page-version.ts`, `page-reloader.ts` | B9a |
| `sync.js`, the rest | `browser/review-layer/review/sync/`: `sync.ts`, `sync-types.ts`, `attention.ts`, `requests.ts`, `item-events.ts`, `refusals.ts`, `claim-answer.ts`, `connection-words.ts`, `post-plan.ts`, `poster.ts`, `connection-judge.ts`, `connection.ts`, `storage-status.ts`, `reply-poll.ts`, `held-records.ts`, `window-hold.ts`, `page-leaving.ts` | B9b, B9c |
| `comments.js`, the words and places | `browser/review-layer/review/`: `comment-records.ts`, `comment-session.ts`, `comment-target.ts`, `selection-region.ts`, `slide-context.ts`, `quote-text.ts`, `repaint-range.ts` | B10a |
| `comments.js`, the rest | `browser/review-layer/review/`: `comments.ts`, `comment-box.ts`, `box-nodes.ts`, `box-size.ts`, `box-fit.ts`, `box-place.ts`, `box-drag.ts`, `box-styles.ts`, `pill-styles.ts`, `note-text.ts`, `card-notes.ts`, `element-pick.ts`, `selection-pill.ts`, `pill-offer.ts`, `page-gestures.ts` | B10b |
| `editing.js`, the words and the records | `browser/review-layer/editing/`: `run-fields.ts`, `edit-record.ts`, `edit-records.ts`, `edit-session.ts`, `draft-clock.ts`, `moved-words.ts`, `size-limit.ts`, `edit-origin.ts`, `record-finder.ts`, `take-back.ts`; `storage/undone-edits.ts`; `review/taken-blocks.ts` | B11a |
| `editing.js`, writing on the page | `browser/review-layer/editing/`: `key-rules.ts`, `step-history.ts`, `open-blocks.ts`, `edit-caret.ts`, `block-reading.ts`, `block-writes.ts`, `block-types.ts`, `format-words.ts` | B11b |
| `editing.js`, the open edit | `browser/review-layer/editing/`: `editing.ts`, `editing-types.ts`, `open-edit.ts`, `open-editing.ts`, `run-edit.ts`, `cell-edit.ts`, `input-target.ts`, `page-events.ts`, `edit-gestures.ts`, `gap-press.ts`, `page-caret.ts`, `empty-page.ts`, `edit-drawing.ts`, `attempt.ts` | B11d |
| `inject.js` | `browser/review-layer/boot/inject.ts`, `route-hooks.ts`; `browser/review-layer/review/reload/owed-scan.ts` | B11 |
| `index.js`, the order and the entry | `browser/review-layer/main.ts`; `browser/review-layer/boot/`: `boot.ts`, `one-copy.ts`, `public-handle.ts`, `take-down.ts`, `build-version.ts`, `parts.ts`, `settled-page.ts`, `access-joins.ts`, `host-joins.ts`, `load-joins.ts`, `rail-joins.ts`, `replay-joins.ts`, `sync-joins.ts`, `tab-joins.ts` | B12c |
| `index.js`, the rules | `B12a.md` and `B12b.md` list their files | B12a, B12b |
| `catalog/view_model.js` | `browser/library-page/view-model.ts` | B13 |
| `copy_text.js` | `browser/library-page/copy-text.ts` | B13 |
| `catalog/page.js` | `browser/library-page/main.ts` | B13 |

## `src/cli/` (one slice)

| Today | Target | Slice |
| --- | --- | --- |
| `ask_helper.js`, the starts and stops in `commands/session.js`, `serve.js` and `add.js` | `cli/server/`: `ask-server.ts`, `find-server.ts`, `ensure-server.ts`, `stop-server.ts`, `last-close.ts`, `port-holder.ts`; `command.ts` and `clone.ts`, which move to `cli/` in CLI-6 | CLI-1 |
| the rest of `commands/status.js` and `session.js` | `cli/status/` and `cli/session/`, with the two old files calling them until CLI-6 | CLI-2 |
| `commands/install.js` | `cli/install/`: `install-parts.ts`, `run-install.ts`, `login-item-step.ts`, `address-setup.ts`, `icon.ts`, `accounts.ts`, `interruption.ts` | CLI-5 |
| `commands/reply.js` | `cli/reply/`: `reply-args.ts`, `reply-rules.ts`, `reply-batch.ts`, `write-replies.ts`, `run-reply.ts` | CLI-5 |
| `commands/hook.js` | `cli/hook/`: `transcript.ts`, `stop-decision.ts`, `run-hook.ts` | CLI-5 |
| `index.js` | `cli/main.ts` | CLI |
| `commands/monitor.js`, `codex_monitor.js` | `cli/watch/`: `watch-args.ts`, `run-watch.ts`, `watch-set.ts`, `watch-loop.ts`, `watched-reviews.ts`, `told-items.ts`, `wake-line.ts`, `codex-start.ts`, `codex-worker.ts`, `codex-queue.ts`, `codex-registry.ts`; `server/sessions/monitor-holder.ts`, `handed-over.ts` | CLI-3 |
| `commands/add.js` | `cli/add/`: `add-options.ts`, `target.ts`, `pick-review.ts`, `record-review.ts`, `layer-copy.ts`, `remove-line.ts`, `add-page.ts`, `add-text.ts`; `cli/reviews/review-index.ts`; `cli/server/ask-ours.ts` | CLI-4 |
| `commands/review.js`, `write.js` | `cli/review/`: `review-options.ts`, `open-review.ts`, `others-review.ts`, `site-plan.ts`, `bind-site.ts`, `retire.ts`, `notes-path.ts`, `review-text.ts` | CLI-4 |
| `commands/library.js` | `cli/library/`: `library-args.ts`, `library-address.ts`, `open-library.ts`, `serve-request.ts`, `answer-request.ts` | CLI-4 |
| `commands/serve.js`, `style.js`, `menubar.js`, what is left of them | `cli/serve/`: `run-serve.ts`, `restart.ts`, `foreground.ts`; `cli/style/run-style.ts`; `cli/menubar/run-menubar.ts` | CLI-6 |
| `commands/*.js` (13 files) | `cli/commands/<name>.ts` | CLI |

## Outside `src/`

| Today | Target | Slice |
| --- | --- | --- |
| `bin/lahe.js` | stays JavaScript: a short Node version check, then loads `src/cli/main.ts` | S0a, pointed at the new entry in CLI |
| `scripts/*.js` | `scripts/*.ts` | T3 |
| `test/unit/*.test.js` | `test/unit/**/*.test.ts` | T1 |
| `test/browser/**`, `test/helpers/**`, `test/support/**`, `playwright.config.js` | `.ts` | T2 |
