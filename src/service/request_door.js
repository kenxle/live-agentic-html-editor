/*
 * read-when: Changing what happens to a request before its handler runs: while the helper is starting, when many wait, or when its caller has left.
 */

// Every request the helper takes passes here before any of it is handled.
//
// WHILE THE HELPER IS STARTING it listens, but has not read its reviews and
// sites. Every answer that depends on them would be wrong ("unknown review",
// "not registered", a second window), so a request waits here until open().
// The one answer given at once is the caller's `whileStarting`.
//
// ONE REQUEST A TURN, AND NONE FOR A CALLER WHO LEFT. A command gives up after
// 4 seconds and asks again, and so does the menu bar. After a stall the requests
// of callers who left are still queued in front of the live ones, and doing
// each in full makes the next stall. Node reads a caller's goodbye on the turn
// after it reads the request, so a request waits that one turn, and is dropped
// if the goodbye was there.
//
// Node-only.

"use strict";

/** Has whoever asked closed the connection? */
function callerLeft(req, res) {
  return res.destroyed || req.aborted === true || !req.socket || req.socket.destroyed;
}

/** @param {{whileStarting: function(object, object): boolean}} options answers a request now and returns true, or returns false to have it wait */
function createDoor(options) {
  var waiting = [];
  var isOpen = false;
  var pumping = false;
  var turn = 0;
  var dropped = 0;

  function pump() {
    turn += 1;
    while (waiting.length && waiting[0].turn < turn) {
      var next = waiting.shift();
      if (callerLeft(next.req, next.res)) {
        dropped += 1;
        continue;
      }
      next.run();
      break;
    }
    if (waiting.length) setImmediate(pump);
    else pumping = false;
  }

  function start() {
    if (pumping || !isOpen || !waiting.length) return;
    pumping = true;
    setImmediate(pump);
  }

  return {
    /** Handle a request with `run`, in its turn. */
    admit: function (req, res, run) {
      if (!isOpen && options.whileStarting(req, res)) return;
      waiting.push({ req: req, res: res, run: run, turn: turn + 1 });
      start();
    },
    /** The helper is ready: everything that waited goes, in the order it came. */
    open: function () {
      isOpen = true;
      start();
    },
    isOpen: function () { return isOpen; },
    /** Requests not done because their caller had left. */
    dropped: function () { return dropped; }
  };
}

module.exports = { createDoor: createDoor };
