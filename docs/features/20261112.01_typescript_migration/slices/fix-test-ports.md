---
read-when: Reviewing or merging the test port repair.
---

# Record: one port picker for all tests

Done and green. Code is in two commits on `claude/test-ports`: `4e3d0ef5` and `83797325`. No product code changed.

## What changed

- `test/helpers/free_port.js` gained `freeUdpPort`. UDP had the same race: the name server binds the port later, and any program can be handed it in between.
- 34 files had a picker of their own and now use the shared one: 18 browser specs, `test/browser/support/lahe_world.js`, and 15 unit files (with `server/sites/addresses.test.ts`).
- `test/unit/free_port.test.js`: a case for `freeUdpPort`, and the case that names any other picker under `test/`. It was seen failing on the 34 files, then with one copy put back, both under the name `freePort` and under another name.
- `docs/ongoing/TESTING.md`: a short "Ports" section.

Starts that go through `onFreePort`: 15 browser files (all but the three below, `lahe_world.js` included), and in `add_command`, `helper_contract_cli` (first `add` of both cases), `helper_freshness`, `markdown_linked_docs`, `markdown_review`, `review_command` and `session_commands`.

Picker only, because the start is not one call that can be done again whole: `stable_addresses_lifetime.spec.js`, `always_on_stale_replace.spec.js`, `install_walk_3b.spec.js`, `library_serve`, `menubar_app`, `write_command`, `helper_starting`, `sites_step3`, `addresses`, `server/sites/addresses`, the `takeover` case and the recorded-but-down case in `session_commands`, and `aWorkspace` in `add_command`. `install_command` already used the shared TCP picker and changed only for UDP.

## Choices and departures

- `r14_repro_reference.js` is run by nothing, so it keeps its picker. The new case leaves it out by name.
- A `.ts` file may not import a `.js` file, so `server/sites/addresses.test.ts` loads the helper with `createRequire`, as other `.ts` tests do, and checks what it gets. No lint rule changed.
- The new case finds a picker by its name (`freePort` and kin) or its shape (listen or bind on 0, close, hand the port on). A picker written some third way would pass it.

## Left listening on 0

These servers stay open while their port is used, so nothing can take it: every `service.serve({ port: 0 })`, the fixture servers (`helpers/servers.js`, `helpers/sites_world.js`, `fixtures/app/server.js`, `fixtures/servers/stub-service.js`), and the in-test servers and squatters. `sites_dispatch` and `ipv6_twin_taken` also open and close a listener, to ask whether IPv6 or a twin port works, not to hand a port on.

## Proof

- `npm run gate:unit` before any change: 6577 tests, 6539 passed, 2 failed, 36 skipped.
- `npm run gate:unit` on the final code: 6579 tests, 6541 passed, 2 failed, 36 skipped. Lint passed. The same 2 fail in both runs, both about unreadable files (tests run as root): "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence".
- Chromium, 26 spec files (the 18 changed, and the 8 that use `lahe_world.js`): 162 passed, 0 failed, 0 skipped.
- `helper_contract_cli.test.js` ten times: 10 passed. Beside it, in loops: `add_command` 2 runs, `review_command` 8, `write_command` 3, `session_commands` 31, `helper_freshness` 15, 0 failed.
- Helper processes (`lahe.js` with `serve`): 0 before and 0 after each run.

## Not run

- Firefox and WebKit, and the rest of the browser suite.
- The launchd case in `menubar_app.test.js`: macOS only.

## Follow-ups

- `onFreePort` looks only at the port it passed. A pages port picked beside it and then taken is not tried again.
- A retried `lahe review` leaves the first try's session in the test's temp state folder. No case seen depends on the count.

## To delete at cleanup

- `test-results/` in the checkout, if present: Playwright output.
- Scratch files in the session's temp folder (conversion scripts and logs), outside the repo.
