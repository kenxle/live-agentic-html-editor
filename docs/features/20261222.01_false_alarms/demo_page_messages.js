/*
read-when: Looking at the page's connection messages on a real page, or retaking their screenshots.
*/

// Run from the checkout:
//
//   node docs/features/20261222.01_false_alarms/demo_page_messages.js
//
// It starts its own helper on a free port with a temp state folder, and prints
// one address per message. The everyday helper is never touched. Enter pauses
// and resumes the helper; Ctrl-C stops everything it started.

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.LAHE_PAGES_PORT = "0";

const { startService, startStaticServer, startCspServer } = require("../../../test/helpers");
const { layerBundle } = require("../../../test/browser/support/bundles.js");
const protocol = require("../../../src/shared/protocol.js");

const REVIEWS = { working: "demo-working", address: "demo-address", token: "demo-token", blocked: "demo-blocked" };

function pageHtml(title, tag) {
  return (
    '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>' + title + "</title><style>\n" +
    ":root{color-scheme:light dark}body{font:17px/1.6 system-ui,sans-serif;max-width:34rem;margin:3rem}\n" +
    "</style></head><body>\n<h1>" + title + "</h1>\n" +
    "<p>Four easy miles on Tuesday, and rest on Wednesday. Select a sentence and comment on it.</p>\n" +
    tag + "\n</body></html>\n"
  );
}

/** @param {{layer?: string}} [options] the layer's source, to look at another build of it */
async function startDemo(options) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-demo-messages-"));
  fs.writeFileSync(path.join(root, "lahe-layer.js"), (options && options.layer) || (await layerBundle()));
  const site = await startStaticServer({ root, label: "demo" });
  const stranger = await startStaticServer({ root, label: "demo-unregistered" });
  const blocked = await startCspServer("block-connect", { root });
  const helper = await startService({
    args: ["--port", "0"],
    reviews: Object.values(REVIEWS),
    allowedOrigins: [site.origin, blocked.origin]
  });
  const page = (file, title, review, token) =>
    fs.writeFileSync(
      path.join(root, file),
      pageHtml(title, protocol.scriptTag({ src: "lahe-layer.js", review, token: token || helper.tokenFor(review), helper: helper.url }))
    );
  page("working.html", "A working page", REVIEWS.working);
  page("address.html", "An address Lahe does not know", REVIEWS.address);
  page("token.html", "A copy Lahe does not accept", REVIEWS.token, "an-old-token");
  page("blocked.html", "A page that blocks Lahe", REVIEWS.blocked);
  return {
    helper,
    urls: {
      working: site.urlFor("working.html"),
      address: stranger.urlFor("address.html"),
      token: site.urlFor("token.html"),
      blocked: blocked.urlFor("blocked.html")
    },
    stop: async () => {
      if (helper.alive()) await helper.kill9();
      await Promise.all([site, stranger, blocked].map((server) => server.close()));
    }
  };
}

async function main() {
  const demo = await startDemo();
  console.log(
    [
      "",
      "Isn't answering      " + demo.urls.working,
      "                     Press Enter here to pause Lahe. The page says nothing for 10 seconds, then shows the chip.",
      "                     Press Enter again and the chip goes by itself.",
      "Second window        Open that same address in a second tab.",
      "Address not known    " + demo.urls.address + "   (after about 5 seconds)",
      "Page not accepted    " + demo.urls.token + "   (after about 10 seconds)",
      "Page blocks Lahe     " + demo.urls.blocked + "   (at once)",
      "",
      "Ctrl-C stops the demo.",
      ""
    ].join("\n")
  );
  const quit = () => {
    try { process.kill(demo.helper.pid, "SIGKILL"); } catch (err) { /* already gone */ }
    process.exit(0);
  };
  process.on("SIGINT", quit);
  process.on("SIGTERM", quit);
  process.stdin.on("end", quit);
  let paused = false;
  process.stdin.on("data", async () => {
    paused = !paused;
    await (paused ? demo.helper.suspend() : demo.helper.resume());
    console.log(paused ? "Lahe is paused. Enter resumes it." : "Lahe is running. Enter pauses it.");
  });
}

module.exports = { startDemo };
if (require.main === module) main();
