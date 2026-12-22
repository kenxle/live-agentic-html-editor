/*
 * read-when: Changing how a comment or edit finds its place after the page changes, or when an anchor resolves to the wrong spot.
 */

// The anchor engine: mint a region reference, resolve it in a changed document.
//
// Owner: 1C. Implements architecture D9 (anchors match by uniqueness, not
// confidence). The signatures are 0A-kernel's and they did not move; what moved
// is the inside of the candidate search, which is now a real DOM walk.
//
// The whole decision about whether a result may be written lives in
// src/shared/uniqueness.js and is not repeated here. This file's only job is to
// produce honest candidate DESCRIPTORS and hand them to that predicate. A
// reader who finds a scalar in here should treat it as a bug: the dangerous
// anchoring errors are not low-confidence, they are high-confidence ambiguous,
// which is why the predicate has no tunable number in it.
//
// Four rules this file implements, in the order they matter.
//
// 1. TEXT PLACES A WRITE. NOTHING ELSE DOES. A candidate exists because the
//    normalized text of the region was found at it. The structural path, the
//    nearest heading, and the author's data-review-region attribute ride along
//    as corroboration and never create a placement. The one exception the plan
//    names: when the text is gone entirely and the author's attribute still
//    points somewhere, a STRUCTURE candidate is emitted so the reviewer is told
//    "it used to be here" instead of "no idea". The predicate refuses to write
//    to it, which is the point.
//
// 1a. CONTENT PLACES A WRITE, AND AN IMAGE HAS CONTENT TOO. Some regions have
//    no words in them: an image, a chart, an icon button, an SVG. R17 exists for
//    exactly those, and the rule above does not bend for them. What widens is
//    what counts as content. An image's `src` is not where the image sits; it is
//    what the image IS, so for a region with no text the engine mints a CONTENT
//    SIGNATURE out of the attributes that identify the element (D9, "The element
//    anchor: a region with no text"). The signature then goes through this same
//    file with no exception carved for it: the same widening by whole siblings,
//    the same uniqueness predicate, the same honest failure when the containing
//    block runs out. Two images sharing one `src` are ambiguous in exactly the
//    way two identical list items are ambiguous, and they fail the same way.
//
// 2. THE INNERMOST ELEMENT HOLDING THE TEXT IS THE CANDIDATE. Every ancestor of
//    a match also contains the text. They are the same text seen from further
//    out, not rival regions, so an element with a matching descendant is not a
//    candidate. This is what makes a wrapper element added around a region a
//    non-event: the wrapper and the region both hold the text, the region wins,
//    and no scoring was involved.
//
// 3. WIDENING HAS A UNIT AND A STOPPING RULE. The unit is a whole sibling
//    element. Mint starts with one sibling on each side, and while the region is
//    not yet unique it takes one more sibling on each side, outward, until the
//    containing block is exhausted. Then it stops and FAILS HONESTLY rather than
//    widening to the document. A reference that had to read the whole page to be
//    unique is a reference that any edit anywhere invalidates.
//
// 4. THE CONTEXT ANCHOR CLIMBS THROUGH ONLY-CHILDREN. A region that is the only
//    element in its parent has no siblings to widen into, so the context is read
//    from the nearest ancestor that does have siblings. Without this, wrapping a
//    region in a div empties its context, the stored context stops matching, and
//    a duplicate elsewhere on the page can win the elimination round. That is
//    the one forbidden outcome: resolving to a DIFFERENT node.
//
// This is new work, not a port. The built-doc comment module's locate() is four
// exact substring probes over the concatenated text, with no whitespace
// tolerance and no occurrence disambiguation, so a short prefix binds to the
// first hit.
//
// The engine asks a node exactly five questions: its tag name, its text, an
// attribute, its element children, and its parent. That is deliberate, and it is
// what lets the unit tests run the whole engine over a simulated DOM with no
// browser and no jsdom, while test/browser/anchor_engine.spec.js runs the same
// bar against Chromium on the real fixture pages.
//
// One function asks a sixth, and only for the agent's benefit, never for a
// match: openingTagOf reads a node's live `attributes` list to serialize its
// opening tag. A node that has no such list is asked for a named set of
// attributes with the same getAttribute as everything else here, so the five
// questions still buy the whole engine on a simulated node.
//
// Dual-environment module. See docs/CONTRACTS.md, "How a shared module loads".
(function (root, factory) {
  "use strict";
  var browser = typeof window !== "undefined" && !!window.document;
  if (browser) {
    root.LAHE = root.LAHE || {};
    root.LAHE.anchor = factory(
      root.LAHE.normalize,
      root.LAHE.uniqueness,
      root.LAHE.regions,
      root.LAHE.markers,
      root.LAHE.record,
      root.LAHE.blocks
    );
  } else {
    module.exports = factory(
      require("../shared/normalize.js"),
      require("../shared/uniqueness.js"),
      require("../shared/regions.js"),
      require("../shared/markers.js"),
      require("../shared/record.js"),
      require("./blocks.js")
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (normalize, uniqueness, regions, markers, record, blocks) {
  "use strict";

  // Elements that carry no reviewable prose. Their text would otherwise join
  // the page's text and produce matches inside a script body.
  var SKIP_TAGS = {
    script: 1, style: 1, template: 1, noscript: 1, head: 1, link: 1,
    meta: 1, title: 1, iframe: 1, object: 1, embed: 1, svg: 1, canvas: 1
  };

  // Two of those tags are skipped for TEXT and reachable for a SIGNATURE. An
  // <svg> label or a <canvas> holds no prose, so its inner text must never join
  // the page's text and place a write. But a reviewer can point at one, pick
  // mode hands one over, and recorded reviews contain them. Skipping them in
  // both worlds is what produced the silent third state this amendment removes:
  // the pick appeared to work and the engine could never find the element
  // again. The signature walk treats these as candidate LEAVES: their own
  // signature is compared, and the walk does not descend into them.
  var ELEMENT_ONLY_TAGS = { svg: 1, canvas: 1 };

  // Why mint refuses. Named, because "mint returned null" tells the reviewer
  // nothing and the card has to say something true.
  var MINT_FAILURE = {
    NO_ELEMENT: "no_element",
    EMPTY_PROBE: "empty_probe",
    NOT_FOUND: "not_found_in_root",
    NOT_UNIQUE_IN_BLOCK: "not_unique_in_containing_block"
  };

  var MINT_FAILURE_CODE = {
    no_element: "ANCHOR_NO_TEXT_MATCH",
    empty_probe: "ANCHOR_NO_TEXT_MATCH",
    not_found_in_root: "ANCHOR_NO_TEXT_MATCH",
    not_unique_in_containing_block: "ANCHOR_AMBIGUOUS"
  };

  var HEADING_TAGS = { h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1 };

  // What the probe is made of. Two values, and no third: either the region's
  // words, or, when it has none, the signature of the element itself. It is
  // stored on the reference so resolve() a week later knows which question to
  // ask each candidate. A reference minted before this existed carries no
  // probe_kind, and reads as TEXT, which is what it was.
  var PROBE = {
    TEXT: "text",
    ELEMENT: "element"
  };

  // The attributes that say what an element IS rather than where it sits, per
  // tag. Order matters: it is the order they are written into the signature, so
  // two elements are compared field by field in the same order every time.
  var SIGNATURE_ATTRS = {
    img: ["src", "alt", "srcset"]
  };

  // For every other element with no text. `id` and `href` are here as CONTENT
  // (this element's own name, this link's own destination), not as position.
  var GENERIC_SIGNATURE_ATTRS = ["aria-label", "id", "href", "value"];

  // The tags whose inner <title> and <desc> are the element's own name rather
  // than page prose. Only svg today; the list exists so the reason is written
  // down rather than living in an `if`.
  var DESCRIBED_BY_CHILD_TAGS = { svg: 1 };

  // The reference shape. Every field is named here so the record module's
  // region.ref has a documented interior.
  //
  //   id        stable, minted once at first touch, never recomputed
  //   probe     the region's content at mint time: its normalized text, or,
  //             when it has none, its element signature. The only signal
  //             allowed to place a write
  //   probe_kind which of the two the probe is, PROBE.TEXT or PROBE.ELEMENT
  //   prefix    the normalized text of the whole sibling elements before the
  //             region, nearest last, at the widening depth that made it unique
  //   suffix    the same after the region, nearest first
  //   path      a structural path (tag chain plus ordinals). CORROBORATION
  //             ONLY, per D9: tie-breakers corroborate, they never overrule. A
  //             position-only match after the content moved is exactly the
  //             wrong-element bug the rule exists to prevent
  //   heading   the nearest preceding heading's normalized text, corroboration
  //   attr      the author-supplied data-review-region value, when present
  //   minted_at iso timestamp
  //
  // Identity is this reference. It is never the display label; see
  // src/shared/regions.js.
  function emptyRef() {
    return {
      id: null,
      probe: null,
      probe_kind: PROBE.TEXT,
      prefix: null,
      suffix: null,
      path: null,
      heading: null,
      attr: null,
      minted_at: null,
      // The id we wrote onto the element itself. See markers.STAMP_ATTR.
      stamp: null,
      // The ancestor chain as an agent reads it, innermost last. See whereOf.
      where: null,
      // Which of N elements sharing this path and text. See twinOrdinalOf.
      ordinal: null,
      // Whether the region's own words can find it again on their own. False
      // does NOT mean the reference is bad: it means text alone will not place a
      // write later, and the fingerprint and path are carrying the identity.
      text_unique: true,
      not_unique_reason: null,
      // Which ring of context prefix/suffix were read from. Stored because
      // resolve has to read the same ring; a reference written before this
      // existed carries none and reads as 0, which is what it was.
      context_level: 0,
      // THE FINGERPRINT. Everything above describes the region by its WORDS and
      // where they sat. These describe the element itself, in the terms the page
      // author wrote, and they exist for the case the words cannot cover: the
      // agent is about to rewrite the very text the anchor is made of.
      //
      // Ken, on a comment that lost its place: "we need some way to fingerprint
      // an element. surrounding elements? a dom walk up through it's parents? a
      // combo of class names, ids, dom parents?" That is what these are.
      //
      // They never place a write. See scoreAgainst.
      fingerprint: null
    };
  }

  /**
   * What the element says it is, in the author's own terms.
   *
   * PREFER WHAT THE AUTHOR WROTE OVER WHAT THE BUILD GENERATED. A class like
   * st-door-card__pill is in somebody's template and survives every rebuild of
   * it; an nth-child position is a fact about one render and is wrong the moment
   * a sibling is inserted. So the chain here is tag plus classes, never indexes.
   *
   * `ordinal` is the one positional fact kept, and it is deliberately weak: it
   * breaks ties between siblings that are otherwise identical, and on its own it
   * says almost nothing.
   */
  function fingerprintOf(node, scope) {
    if (!isElement(node)) return null;
    var chain = [];
    var hop = parentOf(node);
    var levels = 0;
    while (isElement(hop) && levels < FINGERPRINT_DEPTH) {
      // The id as well as the classes: an id is the strongest thing an author
      // writes on an ancestor, and a chain that drops it describes two sections
      // of the same template identically.
      chain.push({ tag: tagOf(hop), id: attrOf(hop, "id") || null, classes: classesOf(hop) });
      if (hop === scope) break;
      hop = parentOf(hop);
      levels += 1;
    }
    return {
      tag: tagOf(node),
      element_id: attrOf(node, "id") || null,
      classes: classesOf(node),
      chain: chain,
      ordinal: ordinalOf(node)
    };
  }

  // How far up the fingerprint walks. Deep enough that a card inside a grid
  // inside a section is distinguishable from the same card elsewhere; shallow
  // enough that a wrapper added at the top of the document does not shift every
  // stored chain by one.
  var FINGERPRINT_DEPTH = 4;

  function classesOf(node) {
    var raw = attrOf(node, "class");
    if (typeof raw !== "string" || !raw) return [];
    var out = [];
    raw.split(/\s+/).forEach(function (token) {
      if (!token) return;
      // The library's own classes are never part of a page element's identity.
      if (token.indexOf("lahe-") === 0) return;
      if (out.indexOf(token) === -1) out.push(token);
    });
    return out;
  }

  /** Position among siblings carrying the same tag. 1-based, 0 when unknown. */
  function ordinalOf(node) {
    var parent = parentOf(node);
    if (!isElement(parent)) return 0;
    if (passIndex) return parentInfo(passIndex, parent).tagOrdinal.get(node) || 0;
    var kids = elementChildren(parent);
    var tag = tagOf(node);
    var seen = 0;
    for (var i = 0; i < kids.length; i += 1) {
      if (tagOf(kids[i]) !== tag) continue;
      seen += 1;
      if (kids[i] === node) return seen;
    }
    return 0;
  }

  // How many hops of `where` are written down. Long enough to say which card on
  // the page this is, short enough that it stays a line an agent can read.
  var WHERE_DEPTH = 8;

  /**
   * The chain an agent reads to find the element in the source, innermost last.
   *
   * One hop per element as `tag#id.class.class`, joined with " > ", e.g.
   * `main > section#t6.tcase > div.state > section.sec-blog > div.wrap`. It is
   * the same walk the fingerprint takes, written for a person instead of for a
   * comparison, and it stops below the search root because "body" says nothing.
   */
  function hopName(node) {
    var name = tagOf(node);
    var id = attrOf(node, "id");
    if (typeof id === "string" && id) name += "#" + id;
    var classes = classesOf(node);
    for (var i = 0; i < classes.length; i += 1) name += "." + classes[i];
    return name;
  }

  function whereOf(node, scope) {
    if (!isElement(node)) return null;
    var hops = [hopName(node)];
    var hop = parentOf(node);
    while (isElement(hop) && hop !== scope && hops.length < WHERE_DEPTH) {
      hops.push(hopName(hop));
      hop = parentOf(hop);
    }
    hops.reverse();
    return hops.join(" > ");
  }

  /**
   * Which of N elements sharing the reported path and text, in document order.
   *
   * The agent's tie-breaker when the words are on the page more than once: the
   * first edit of one of N twins happens before any stamp is in the source, so
   * the agent has to be told WHICH twin to stamp. A page built once from its
   * source keeps the source's order, so the third identical row on the page is
   * the third identical row in the source. Looped output is the deferred case.
   *
   * Separate wrappers still count together when `where` describes them alike.
   * A unique element answers {index: 1, of: 1}.
   */
  function twinOrdinalOf(node, scope) {
    var tag = tagOf(node);
    var text = textOf(node);
    var where = whereOf(node, scope);
    var index = 0;
    var of = 0;
    eachElement(scope, function (candidate) {
      if (tagOf(candidate) !== tag || textOf(candidate) !== text) return;
      if (whereOf(candidate, scope) !== where) return;
      of += 1;
      if (candidate === node) index = of;
    });
    if (!of) return { index: 1, of: 1 };
    return { index: index || 1, of: of };
  }

  // -------------------------------------------------------------------------
  // The five questions, and nothing else
  // -------------------------------------------------------------------------

  function isElement(node) {
    return !!node && typeof node.tagName === "string";
  }

  function tagOf(node) {
    return isElement(node) ? node.tagName.toLowerCase() : "";
  }

  function elementChildren(node) {
    var kids = node && node.children ? node.children : null;
    var out = [];
    if (!kids) return out;
    for (var i = 0; i < kids.length; i += 1) {
      if (isElement(kids[i])) out.push(kids[i]);
    }
    return out;
  }

  function parentOf(node) {
    if (!node) return null;
    var parent = node.parentElement || null;
    if (!parent && node.parentNode && isElement(node.parentNode)) parent = node.parentNode;
    return parent;
  }

  function attrOf(node, name) {
    if (!node || typeof node.getAttribute !== "function") return null;
    var value = node.getAttribute(name);
    return typeof value === "string" ? value : null;
  }

  // The node's text, as the matcher compares it: whitespace-insensitive, so a
  // rewrapped paragraph still matches the probe minted before it was rewrapped.
  //
  // It reads the text through normalize.blockTextFromNode rather than off
  // textContent, for one reason: textContent runs the words on either side of a
  // <br> or a nested block together. A reviewer who splits a paragraph turns
  // "Hello world." into the textContent "Helloworld.", the probe stops matching
  // the block it was minted on, and the item reports itself lost on a page the
  // reviewer is looking straight at.
  /**
   * A memo for textOf, live only for the duration of one mint.
   *
   * Reading an element's text means walking its whole subtree, and widening asks
   * for the SAME siblings over and over: every candidate in a row of forty asks
   * for all forty of its neighbours' texts, so the row is read forty times at
   * every ring. That was most of what remained of a thirty second mint on a wall
   * of 1600 identical rows.
   *
   * Scoped to a mint and cleared after it, because the DOM is only guaranteed
   * still between the call and its return. Nothing outside mint ever sees it.
   */
  var textMemo = null;

  function withTextMemo(run) {
    var outer = textMemo;
    textMemo = typeof WeakMap === "function" ? new WeakMap() : null;
    try {
      return run();
    } finally {
      textMemo = outer;
    }
  }

  /**
   * One text memo shared by several resolves against the same page: a replay
   * pass over every open record, or a repaint of every open highlight.
   *
   * Each resolve reads the text of every element on the page. With 40 open
   * records on a page of 10,000 elements, reading it afresh per record froze
   * the page for about 1.4 seconds (docs/ongoing/PERFORMANCE.md). The text only
   * changes when the page does, so the memo is dropped the moment it might
   * have: `run` gets a check to call after each resolve, and the check asks a
   * MutationObserver synchronously (takeRecords) whether any text, any node or
   * any stamp under `root` changed. With no observer to ask, the check always drops the memo, which
   * is the old cost and the old behaviour.
   *
   * @param {Node} root the document or element the resolves search
   * @param {function(function())} run called with the check
   */
  function withSharedTextMemo(root, run) {
    var top = root && root.nodeType === 9 ? root.documentElement : root;
    var view = top && top.ownerDocument ? top.ownerDocument.defaultView : null;
    var watch = null;
    if (view && typeof view.MutationObserver === "function") {
      watch = new view.MutationObserver(function () {});
      // The stamp attribute too: the stamp index is part of the same reading.
      watch.observe(top, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: [markers.STAMP_ATTR]
      });
    }
    try {
      return withTextMemo(function () {
        return run(function () {
          if (!watch || watch.takeRecords().length) textMemo = typeof WeakMap === "function" ? new WeakMap() : null;
        });
      });
    } finally {
      if (watch) watch.disconnect();
    }
  }

  function textOf(node) {
    if (!node) return "";
    if (textMemo && textMemo.has(node)) return textMemo.get(node);
    var computed = textOfUncached(node);
    if (textMemo) textMemo.set(node, computed);
    return computed;
  }

  function textOfUncached(node) {
    if (!node) return "";
    // Skipped DESCENDANTS contribute nothing. The node itself is whatever the
    // caller handed over, and answering "" for it would turn a mint into an
    // empty-probe failure on an element a caller deliberately picked.
    return normalize.normalizeText(
      normalize.blockTextFromNode(node, {
        skip: function (candidate) {
          return candidate !== node && isSkipped(candidate);
        }
      })
    );
  }

  // A node the engine walks past entirely: no prose in it, or it is ours.
  function isSkipped(node) {
    if (!isElement(node)) return true;
    if (Object.prototype.hasOwnProperty.call(SKIP_TAGS, tagOf(node))) return true;
    if (markers && typeof markers.isToolNode === "function" && markers.isToolNode(node)) return true;
    return false;
  }

  // Skipped by the text walk, reachable by the signature walk. Never ours: the
  // library's own chrome stays invisible to both.
  function isElementOnly(node) {
    if (!isElement(node)) return false;
    if (markers && typeof markers.isToolNode === "function" && markers.isToolNode(node)) return false;
    return Object.prototype.hasOwnProperty.call(ELEMENT_ONLY_TAGS, tagOf(node));
  }

  // -------------------------------------------------------------------------
  // The content signature: what an element IS, for a region with no text
  // -------------------------------------------------------------------------

  // The node's text with nothing skipped. Used only for the parts of a
  // signature that live in a tag the prose walk refuses to read, an <svg>'s own
  // <title> being the case that matters.
  function rawTextOf(node) {
    if (!node) return "";
    return normalize.normalizeText(normalize.blockTextFromNode(node, {}));
  }

  // The first descendant with this tag, in document order. Reads through
  // skipped tags on purpose: <title> is one of them.
  function firstDescendantOfTag(node, tag) {
    var kids = elementChildren(node);
    for (var i = 0; i < kids.length; i += 1) {
      if (isExcludedSvgContent(kids[i])) continue;
      if (tagOf(kids[i]) === tag) return kids[i];
      var deeper = firstDescendantOfTag(kids[i], tag);
      if (deeper) return deeper;
    }
    return null;
  }

  function signatureAttrNamesFor(tag) {
    if (Object.prototype.hasOwnProperty.call(SIGNATURE_ATTRS, tag)) return SIGNATURE_ATTRS[tag];
    return GENERIC_SIGNATURE_ATTRS;
  }

  /**
   * The element's content signature, or "" when the element says nothing about
   * itself. An empty signature is an honest EMPTY_PROBE failure, not something
   * to paper over with position.
   *
   * The value is field-delimited, so a longer value in one field can never read
   * as a whole other element's signature: "img|src=a.png|alt=|srcset=" is not a
   * substring of "img|src=a.png|alt=Square|srcset=".
   *
   * AN EMBEDDED VALUE IS NAMED, NOT COPIED. A data: URL is the picture itself,
   * and the record already stores it whole in subject.src. The signature holds
   * normalize.embeddedName of it instead: media type, length and a 64-bit
   * digest of the whole value, so two pictures that differ anywhere are two
   * signatures, and two copies of one picture are one, exactly as before. The
   * uniqueness predicate still decides every write over candidates found on
   * the page (D9); only the size of the key changed.
   *
   * `legacy` computes the signature the way a reference minted before this
   * stored it, with the value in full. resolve() asks for it only when the
   * reference's own probe is written that way. See isLegacyProbe.
   */
  function signatureOf(node, legacy) {
    if (!isElement(node)) return "";
    var tag = tagOf(node);
    var names = signatureAttrNamesFor(tag);
    var parts = [];
    var said = false;
    var i;
    for (i = 0; i < names.length; i += 1) {
      var value = normalize.normalizeText(attrOf(node, names[i]) || "");
      if (value) said = true;
      if (!legacy) value = normalize.embeddedName(value);
      parts.push(names[i] + "=" + value);
    }
    if (Object.prototype.hasOwnProperty.call(DESCRIBED_BY_CHILD_TAGS, tag)) {
      var described = ["title", "desc"];
      for (i = 0; i < described.length; i += 1) {
        var child = firstDescendantOfTag(node, described[i]);
        var childText = child ? rawTextOf(child) : "";
        if (childText) said = true;
        parts.push(described[i] + "=" + childText);
      }
      var inner = normalize.normalizeText(normalize.blockTextFromNode(node, { skip: isExcludedSvgContent }));
      if (inner) said = true;
      // Keep saved named-SVG signatures byte-compatible. Excluded text cannot
      // name an SVG by itself or enter a new unnamed drawing signature.
      parts.push("text=" + (said ? rawTextOf(node) : inner));
    }
    // Unnamed icons are identified by their drawing. Named SVGs retain their
    // existing signature so saved references remain readable.
    if (!said && tag === "svg") {
      var drawing = svgMarkupOf(node, true, true);
      if (drawing) {
        parts.push("drawing=" + normalize.embeddedName("data:image/svg+xml," + drawing));
        said = true;
      }
    }
    if (!said) return "";
    return tag + "|" + parts.join("|");
  }

  /**
   * Every element under a scope that could be a region, in document order.
   *
   * The same exclusions the text walk makes: the library's own chrome is
   * invisible, and a tag that holds no reviewable prose is not entered. It
   * yields ancestors as well as leaves, because the element a comment points at
   * is often a container (a card, a pill) rather than the innermost node.
   */
  function eachElement(scope, fn) {
    if (!isElement(scope)) return;
    var kids = elementChildren(scope);
    for (var i = 0; i < kids.length; i += 1) {
      var kid = kids[i];
      if (isSkipped(kid) && !isElementOnly(kid)) continue;
      fn(kid);
      if (!isElementOnly(kid)) eachElement(kid, fn);
    }
  }

  // The subtree to search. Accepts an element, a document, or nothing.
  function scopeOf(root, element) {
    if (isElement(root)) return root;
    if (root && isElement(root.body)) return root.body;
    if (root && root.documentElement && isElement(root.documentElement)) return root.documentElement;
    if (element && element.ownerDocument && isElement(element.ownerDocument.body)) {
      return element.ownerDocument.body;
    }
    // Last resort: climb to the top of whatever tree the element is in.
    var node = element;
    var top = null;
    while (isElement(node)) {
      top = node;
      node = parentOf(node);
    }
    return top;
  }

  // -------------------------------------------------------------------------
  // Context: whole siblings, read from the nearest ancestor that has any
  // -------------------------------------------------------------------------

  // A node is always in its own sibling list, even when it is a tag the text
  // walk skips. Every caller below finds the node's position in this list, and
  // an <svg> the reviewer picked would otherwise be missing from it, which reads
  // as "this element is nowhere" and empties its context.
  function siblingsOf(node) {
    var parent = parentOf(node);
    if (!parent) return [];
    return elementChildren(parent).filter(function (child) {
      return child === node || !isSkipped(child);
    });
  }

  // Climbs through only-children so a wrapper element is transparent. Stops at
  // the scope: the scope's own siblings are outside the page under review.
  /**
   * Every level the context could be read from, nearest first.
   *
   * A level is an ancestor (or the region itself) that HAS siblings, because a
   * level with none offers no context to widen into. Rule 4 climbs through
   * only-children to find the first such level; this returns that one and the
   * ones above it, because the first is not always enough.
   *
   * WHY THE FIRST IS NOT ALWAYS ENOUGH, and it is the case that sent a reviewer
   * to an agent to sort out by hand. A page of 73 lesson cards, each ending in
   * the same decision line: Approve / Deny / Discuss. The reviewer comments on
   * one Approve. Its level-0 context is "" before and "/ Deny / Discuss" after,
   * which is byte for byte identical on all 73 cards, so mint widened through
   * that level, ran out, and failed as not_unique_in_containing_block. The thing
   * that tells those cards apart, the filename, is one level up, inside the card
   * (Ken, 2026-08-26).
   *
   * D9 says widening runs "until it resolves to one element or the containing
   * block runs out". Stopping at the first level with siblings is narrower than
   * that, so this is the documented rule rather than a change to it.
   *
   * IT CLIMBS TO THE TOP, and an earlier version of this stopped after three
   * rings. Ken killed the bound, correctly: "there could be a lot of repetition
   * that is arbitrarily nested ... hit dot parent until the parents are out,
   * until you make it all the way up to the body tag. That to me seems like the
   * only way to really guarantee that you have gotten past all of the nesting."
   * Any fixed number is a guess about somebody else's markup, and it fails on
   * the page with one more level than the guess.
   *
   * The old objection to climbing this far was that a reference which had to
   * read half the page to be unique is invalidated by an edit anywhere in that
   * half. True, and it is now the lesser evil twice over. Failing to mint is not
   * "safe", it is a comment that is unplaceable from the moment it is written; a
   * far-reaching reference at least works today and fails honestly later. And
   * when it does fail there is now a fallback that does not depend on page text
   * at all: src/layer/pointing.js scores the element's own identity.
   *
   * In practice the climb is short, because it stops the moment the region is
   * unique: on the 73-card page it takes one ring and one sibling.
   */
  function contextLevelsOf(node, scope) {
    var levels = [];
    var current = node;
    while (current && current !== scope) {
      if (siblingsOf(current).length > 1) levels.push(current);
      var parent = parentOf(current);
      if (!parent || parent === scope) break;
      current = parent;
    }
    // A region with no sibling anywhere above it still has to answer, and its
    // own level is the honest answer: no context at all.
    if (!levels.length) levels.push(contextAnchorOf(node, scope));
    return levels;
  }

  function contextAnchorOf(node, scope) {
    var current = node;
    while (current && current !== scope) {
      var siblings = siblingsOf(current);
      if (siblings.length > 1) return current;
      var parent = parentOf(current);
      if (!parent || parent === scope) return current;
      current = parent;
    }
    return current || node;
  }

  /**
   * {before: [normalized sibling texts], after: [...]} around the region.
   *
   * `level` is which ring of context to read, and it is STORED ON THE REFERENCE
   * so resolve reads the same ring mint wrote. Reading a different ring than the
   * one that was stored compares two different things and is worse than no
   * context at all.
   */
  function contextTextsOf(node, scope, level) {
    var levels = contextLevelsOf(node, scope);
    var want = typeof level === "number" && level > 0 ? Math.min(level, levels.length - 1) : 0;
    var anchorNode = levels[want] || levels[0];
    var siblings = siblingsOf(anchorNode);
    var at = siblings.indexOf(anchorNode);
    if (at === -1) return { before: [], after: [] };
    return {
      before: siblings.slice(0, at).map(textOf),
      after: siblings.slice(at + 1).map(textOf)
    };
  }

  function joinContext(parts) {
    return normalize.normalizeText(parts.join(" "));
  }

  // The stored context at widening depth `depth`: whole siblings, nearest to
  // the region last on the prefix side and first on the suffix side.
  function storedContextAt(texts, depth) {
    var before = texts.before.slice(Math.max(0, texts.before.length - depth));
    var after = texts.after.slice(0, depth);
    return { prefix: joinContext(before), suffix: joinContext(after) };
  }

  // A candidate's context, cut to the same reach the stored context has.
  //
  // The comparison itself is the context match inside uniqueness.selectUnique, which is normalized and
  // containment-tolerant in both directions, so a shorter found context (a
  // neighbour was deleted) still matches. Cutting the found context to the
  // stored context's length is what keeps the comparison ADJACENT: without it,
  // a candidate at the foot of the page would match any stored prefix, because
  // everything on the page precedes it.
  function foundContextFor(node, scope, ref) {
    var storedPrefix = typeof ref.prefix === "string" ? ref.prefix : "";
    var storedSuffix = typeof ref.suffix === "string" ? ref.suffix : "";
    var index = indexFor(scope);
    var joined = index && node !== scope ? contextIndexed(index, node, scope, ref && ref.context_level) : null;
    var texts = joined ? null : contextTextsOf(node, scope, ref && ref.context_level);
    var before = joined ? joined.before : joinContext(texts.before);
    var after = joined ? joined.after : joinContext(texts.after);
    return {
      prefix: storedPrefix ? before.slice(Math.max(0, before.length - storedPrefix.length)) : before,
      suffix: storedSuffix ? after.slice(0, storedSuffix.length) : after
    };
  }

  // -------------------------------------------------------------------------
  // Corroboration: the structural path and the nearest heading
  // -------------------------------------------------------------------------

  function pathOf(node, scope) {
    var index = indexFor(scope);
    if (index) return (isElement(scope) ? tagOf(scope) : "") + ">" + pathTailIndexed(index, node, scope);
    var parts = [];
    var current = node;
    while (isElement(current) && current !== scope) {
      var parent = parentOf(current);
      if (!parent) break;
      var same = elementChildren(parent).filter(function (child) {
        return tagOf(child) === tagOf(current);
      });
      parts.unshift(tagOf(current) + ":" + (same.indexOf(current) + 1));
      current = parent;
    }
    return (isElement(scope) ? tagOf(scope) : "") + ">" + parts.join(">");
  }

  var HEADING_SCAN_CAP = 2000;

  function headingWords(node) {
    return normalize.normalizeText(node.textContent || "") || null;
  }

  function lastHeadingWithin(node, budget) {
    var kids = elementChildren(node);
    for (var i = kids.length - 1; i >= 0; i -= 1) {
      if (budget.left <= 0) return null;
      budget.left -= 1;
      if (isSkipped(kids[i])) continue;
      var deeper = lastHeadingWithin(kids[i], budget);
      if (deeper) return deeper;
      if (Object.prototype.hasOwnProperty.call(HEADING_TAGS, tagOf(kids[i])) && headingWords(kids[i])) return kids[i];
    }
    return null;
  }

  function headingOf(node, scope) {
    var index = indexFor(scope);
    return index ? headingOfIndexed(index, node, scope) : headingOfWalk(node, scope);
  }

  // The nearest heading before the node, by walking backwards from it. This is
  // the definition: headingOfIndexed below gives the same answer from a read of
  // the page that every element of one pass shares.
  function headingOfWalk(node, scope) {
    var budget = { left: HEADING_SCAN_CAP };
    var current = node;
    while (isElement(current) && current !== scope) {
      var siblings = siblingsOf(current);
      var at = siblings.indexOf(current);
      // An icon commonly precedes its own panel heading. Read that local
      // heading before climbing out to a neighbouring panel's contents.
      if (!textOf(current)) {
        for (var after = at + 1; after < siblings.length; after += 1) {
          if (budget.left <= 0) return null;
          budget.left -= 1;
          if (Object.prototype.hasOwnProperty.call(HEADING_TAGS, tagOf(siblings[after])) && headingWords(siblings[after])) return headingWords(siblings[after]);
          if (textOf(siblings[after])) break;
        }
      }
      for (var i = at - 1; i >= 0; i -= 1) {
        if (budget.left <= 0) return null;
        budget.left -= 1;
        if (Object.prototype.hasOwnProperty.call(HEADING_TAGS, tagOf(siblings[i])) && headingWords(siblings[i])) return headingWords(siblings[i]);
        var inside = lastHeadingWithin(siblings[i], budget);
        if (inside) return headingWords(inside);
      }
      current = parentOf(current);
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // The pass index: one read of the page, shared by every element of a pass
  // -------------------------------------------------------------------------
  //
  // pointing.bestGuess scores EVERY element on the page against a lost
  // comment, and each score asks for the element's heading, its neighbours'
  // text and its path. Asked one element at a time, those questions re-read
  // the same parts of the page over and over: the heading walk alone visits up
  // to HEADING_SCAN_CAP elements per element, and the context reads every
  // sibling's text per element. On Seneschal's knowledge tree preview (4,209
  // elements, 24 deep) one lost comment froze the tab for 26 seconds on every
  // load.
  //
  // Inside withPassIndex the same questions are answered from facts kept per
  // parent and per element, each computed once. THE ANSWERS DO NOT CHANGE:
  // every function below returns exactly what the walk above returns, the
  // heading scan's budget included (test/unit/pass_index.test.js compares the
  // two element by element). The index is a speed-up, never a second opinion.
  //
  // It is only valid while the page holds still, so it lives for one call and
  // is thrown away, like the text memo it carries with it.
  var passIndex = null;

  function withPassIndex(scope, run) {
    var outer = passIndex;
    passIndex = {
      scope: scope,
      parents: new Map(),
      lastHeading: new Map(),
      words: new Map(),
      tails: new Map()
    };
    try {
      return withTextMemo(run);
    } finally {
      passIndex = outer;
    }
  }

  function indexFor(scope) {
    return passIndex && passIndex.scope === scope ? passIndex : null;
  }

  // What one parent's children look like, read once.
  //   list        the children siblingsOf lists: every child the text walk
  //               does not skip
  //   before      child -> how many of `list` come before it. A skipped child
  //               (an <svg> the reviewer picked) is not in `list` but still
  //               has a place in it
  //   tagOrdinal  child -> its 1-based position among children of its tag
  function parentInfo(index, parent) {
    var info = index.parents.get(parent);
    if (info) return info;
    var kids = elementChildren(parent);
    var list = [];
    var before = new Map();
    var tagOrdinal = new Map();
    var seen = Object.create(null);
    for (var i = 0; i < kids.length; i += 1) {
      var kid = kids[i];
      var tag = tagOf(kid);
      seen[tag] = (seen[tag] || 0) + 1;
      if (!tagOrdinal.has(kid)) tagOrdinal.set(kid, seen[tag]);
      if (!before.has(kid)) before.set(kid, list.length);
      if (!isSkipped(kid)) list.push(kid);
    }
    info = { list: list, before: before, tagOrdinal: tagOrdinal, back: null, ahead: null, line: null };
    index.parents.set(parent, info);
    return info;
  }

  /** How long siblingsOf(node) is, without building it. */
  function siblingCountIndexed(index, node) {
    var parent = parentOf(node);
    if (!parent) return 0;
    var info = parentInfo(index, parent);
    if (!info.before.has(node)) return info.list.length;
    return info.list.length + (isSkipped(node) ? 1 : 0);
  }

  function headingWordsIndexed(index, node) {
    if (index.words.has(node)) return index.words.get(node);
    var words = headingWords(node);
    index.words.set(node, words);
    return words;
  }

  function isWordedHeading(index, node) {
    return Object.prototype.hasOwnProperty.call(HEADING_TAGS, tagOf(node)) && !!headingWordsIndexed(index, node);
  }

  /**
   * lastHeadingWithin(node) with an unlimited budget: the heading it returns
   * and how many steps the walk takes to return it.
   *
   * `scanned` and `startAt` record the walk itself (children last to first,
   * and the steps spent before each), so a walk with too little budget to
   * finish can find where it stops without walking again.
   */
  function lastHeadingFull(index, node) {
    var known = index.lastHeading.get(node);
    if (known) return known;
    var kids = elementChildren(node);
    var cost = 0;
    var result = null;
    var scanned = [];
    var startAt = [];
    for (var i = kids.length - 1; i >= 0; i -= 1) {
      var kid = kids[i];
      scanned.push(kid);
      startAt.push(cost);
      cost += 1;
      if (isSkipped(kid)) continue;
      var inner = lastHeadingFull(index, kid);
      cost += inner.cost;
      if (inner.result) {
        result = inner.result;
        break;
      }
      if (isWordedHeading(index, kid)) {
        result = kid;
        break;
      }
    }
    known = { result: result, cost: cost, scanned: scanned, startAt: startAt };
    index.lastHeading.set(node, known);
    return known;
  }

  /**
   * What lastHeadingWithin(node, {left: left}) returns when `left` is less
   * than the walk needs.
   *
   * The budgeted walk gives up where the budget runs out, and on the way back
   * out it still returns any heading it was INSIDE: lastHeadingWithin checks a
   * child after walking the child's own children, without asking the budget.
   * So the answer is null, or the innermost worded heading on the path down to
   * the step where the budget ran out. This follows that one path.
   */
  function lastHeadingPartial(index, node, left) {
    var full = lastHeadingFull(index, node);
    if (full.cost <= left) return full.result;
    var scanned = full.scanned;
    var startAt = full.startAt;
    // The first child the budget cannot finish. Ends of the children's walks
    // rise strictly, so a binary search finds it.
    var lo = 0;
    var hi = scanned.length - 1;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      var end = mid + 1 < scanned.length ? startAt[mid + 1] : full.cost;
      if (end > left) hi = mid;
      else lo = mid + 1;
    }
    var remaining = left - startAt[lo];
    if (remaining <= 0) return null;
    remaining -= 1;
    var kid = scanned[lo];
    // A skipped child costs one step, and one step was affordable, so the
    // child the budget cannot finish is never a skipped one.
    var deeper = lastHeadingPartial(index, kid, remaining);
    if (deeper) return deeper;
    return isWordedHeading(index, kid) ? kid : null;
  }

  // The backward scan headingOfWalk makes over one parent's listed children,
  // as running totals: what each child costs to scan, and the nearest child
  // at or before each one that answers with a heading.
  function backScan(index, info) {
    if (info.back) return info.back;
    var list = info.list;
    var sums = [0];
    var answer = [];
    var nearest = [];
    for (var i = 0; i < list.length; i += 1) {
      var cost;
      var found;
      if (isWordedHeading(index, list[i])) {
        cost = 1;
        found = list[i];
      } else {
        var inner = lastHeadingFull(index, list[i]);
        cost = 1 + inner.cost;
        found = inner.result;
      }
      sums.push(sums[i] + cost);
      answer.push(found);
      nearest.push(found ? i : i > 0 ? nearest[i - 1] : -1);
    }
    info.back = { sums: sums, answer: answer, nearest: nearest };
    return info.back;
  }

  // The forward scan headingOfWalk makes from an element with no text: for
  // each listed child, the first child at or after it that stops the scan (a
  // worded heading, or anything with text), or list.length when none does.
  function aheadScan(index, info) {
    if (info.ahead) return info.ahead;
    var list = info.list;
    var stop = new Array(list.length);
    var next = list.length;
    for (var i = list.length - 1; i >= 0; i -= 1) {
      if (isWordedHeading(index, list[i]) || textOf(list[i])) next = i;
      stop[i] = next;
    }
    info.ahead = stop;
    return stop;
  }

  /** headingOfWalk(node, scope), answered from the index. */
  function headingOfIndexed(index, node, scope) {
    var budget = HEADING_SCAN_CAP;
    var current = node;
    while (isElement(current) && current !== scope) {
      var parent = parentOf(current);
      if (!parent) return null;
      var info = parentInfo(index, parent);
      if (!info.before.has(current)) return headingOfWalk(node, scope);
      var list = info.list;
      var at = info.before.get(current);
      var after = isSkipped(current) ? at : at + 1;

      if (!textOf(current) && after < list.length) {
        var stop = aheadScan(index, info)[after];
        var steps = stop < list.length ? stop - after + 1 : list.length - after;
        if (budget < steps) return null;
        budget -= steps;
        if (stop < list.length && isWordedHeading(index, list[stop])) return headingWordsIndexed(index, list[stop]);
      }

      if (at > 0) {
        var back = backScan(index, info);
        var sums = back.sums;
        var found = back.nearest[at - 1];
        var from = found >= 0 ? found : 0;
        var need = sums[at] - sums[from];
        if (budget >= need) {
          budget -= need;
          if (found >= 0) return headingWordsIndexed(index, back.answer[found]);
        } else {
          // The budget runs out inside this parent. Scanning goes from at - 1
          // down; find the child it cannot finish: the largest k whose scan
          // from k to at - 1 costs more than the budget.
          var target = sums[at] - budget;
          var lo = from;
          var hi = at - 1;
          while (lo < hi) {
            var mid = (lo + hi + 1) >> 1;
            if (sums[mid] < target) lo = mid;
            else hi = mid - 1;
          }
          var left = budget - (sums[at] - sums[lo + 1]);
          if (left <= 0) return null;
          // A worded heading costs one step, and one step was affordable, so
          // this child is not one: the walk goes inside it.
          var inside = lastHeadingPartial(index, list[lo], left - 1);
          return inside ? headingWordsIndexed(index, inside) : null;
        }
      }
      current = parent;
    }
    return null;
  }

  // One parent's listed children's texts joined the way joinContext joins
  // them, once, with where each run of them starts and ends.
  //
  // WHY A SLICE OF ONE STRING IS THE SAME AS joinContext OF A SLICE. Every
  // step of normalizeText works character by character except NFC, and NFC
  // never joins characters across a plain space: U+0020 neither composes with
  // nor reorders around anything. So normalizeText(a + " " + b) is
  // normalizeText(a) and normalizeText(b) joined by one space, dropping either
  // when it is empty, and the joined text of any run of children is a slice
  // of the joined text of all of them.
  function contextLine(index, info) {
    if (info.line) return info.line;
    var list = info.list;
    var pieces = [];
    var endBefore = [0];
    var startOf = [];
    var length = 0;
    for (var i = 0; i < list.length; i += 1) {
      var text = normalize.normalizeText(textOf(list[i]));
      if (text) {
        if (length > 0) length += 1;
        startOf.push(length);
        length += text.length;
        pieces.push(text);
      } else {
        startOf.push(-1);
      }
      endBefore.push(length);
    }
    var startFrom = new Array(list.length + 1);
    startFrom[list.length] = length;
    for (var j = list.length - 1; j >= 0; j -= 1) {
      startFrom[j] = startOf[j] >= 0 ? startOf[j] : startFrom[j + 1];
    }
    info.line = { text: pieces.join(" "), endBefore: endBefore, startFrom: startFrom };
    return info.line;
  }

  /**
   * joinContext of contextTextsOf(node, scope, level), both sides, from the
   * index: {before, after}.
   */
  function contextIndexed(index, node, scope, level) {
    var levels = [];
    var current = node;
    while (current && current !== scope) {
      if (siblingCountIndexed(index, current) > 1) levels.push(current);
      var up = parentOf(current);
      if (!up || up === scope) break;
      current = up;
    }
    // No level with siblings anywhere: contextAnchorOf's answer has none
    // either, so both sides are empty.
    if (!levels.length) return { before: "", after: "" };
    var want = typeof level === "number" && level > 0 ? Math.min(level, levels.length - 1) : 0;
    var anchorNode = levels[want] || levels[0];
    var info = parentInfo(index, parentOf(anchorNode));
    if (!info.before.has(anchorNode)) return { before: "", after: "" };
    var at = info.before.get(anchorNode);
    var after = isSkipped(anchorNode) ? at : at + 1;
    var line = contextLine(index, info);
    return {
      before: line.text.slice(0, line.endBefore[at]),
      after: line.text.slice(line.startFrom[after])
    };
  }

  // pathOf without the leading scope tag, built from the parent's.
  function pathTailIndexed(index, node, scope) {
    if (!isElement(node) || node === scope) return "";
    if (index.tails.has(node)) return index.tails.get(node);
    var parent = parentOf(node);
    var tail = "";
    if (parent) {
      var piece = tagOf(node) + ":" + (parentInfo(index, parent).tagOrdinal.get(node) || 0);
      var above = pathTailIndexed(index, parent, scope);
      tail = above ? above + ">" + piece : piece;
    }
    index.tails.set(node, tail);
    return tail;
  }

  // -------------------------------------------------------------------------
  // The candidate search: the innermost elements whose text holds the probe
  // -------------------------------------------------------------------------

  function matchKind(candidateText, probe) {
    if (!candidateText || !probe) return null;
    if (candidateText === probe) return uniqueness.MATCH.EXACT;
    // One direction only, deliberately: the candidate must CONTAIN the region's
    // text. The other direction (a fragment of the region's text found on its
    // own) turns every stray word into a rival and suppresses the real match's
    // ancestors for no reason.
    if (candidateText.indexOf(probe) !== -1) return uniqueness.MATCH.CONTAINS;
    return null;
  }

  /**
   * Pushes the innermost matching elements into `out`, in document order.
   * Returns true when this subtree produced a match, which is how an ancestor
   * learns it is not the innermost one.
   */
  function findMatches(node, probe, out) {
    // An element's text holds every descendant's text, so a subtree whose text
    // does not contain the probe has no match anywhere in it. Skipping it is
    // what keeps a resolve from reading every element on a large page; inside
    // a shared memo the check is one lookup (docs/ongoing/PERFORMANCE.md).
    if (isElement(node) && !matchKind(textOf(node), probe)) return false;
    var matchedBelow = false;
    var kids = elementChildren(node);
    for (var i = 0; i < kids.length; i += 1) {
      if (isSkipped(kids[i])) continue;
      if (findMatches(kids[i], probe, out)) matchedBelow = true;
    }
    if (matchedBelow) return true;
    if (!isElement(node)) return false;
    out.push(node);
    return true;
  }

  /**
   * The same walk for signatures. Two differences, both forced by what a
   * signature is:
   *
   *   - an <svg> or a <canvas> is a candidate leaf. The text walk refuses to
   *     enter one; this walk compares its signature and does not descend.
   *   - the innermost rule still holds. An ancestor's signature is built from
   *     its OWN attributes, so it almost never matches a descendant's, but when
   *     it somehow does, the inner element is the region, exactly as with text.
   */
  function findSignatureMatches(node, probe, out, legacy) {
    var matchedBelow = false;
    var kids = elementChildren(node);
    for (var i = 0; i < kids.length; i += 1) {
      var kid = kids[i];
      if (isElementOnly(kid)) {
        if (matchKind(signatureOf(kid, legacy), probe)) {
          out.push(kid);
          matchedBelow = true;
        }
        continue;
      }
      if (isSkipped(kid)) continue;
      if (findSignatureMatches(kid, probe, out, legacy)) matchedBelow = true;
    }
    if (matchedBelow) return true;
    if (!isElement(node)) return false;
    if (matchKind(signatureOf(node, legacy), probe)) {
      out.push(node);
      return true;
    }
    return false;
  }

  function probeKindOf(ref) {
    return ref && ref.probe_kind === PROBE.ELEMENT ? PROBE.ELEMENT : PROBE.TEXT;
  }

  /**
   * Was this signature written before embedded values were named? Such a probe
   * carries a data: URL in full after one of its `name=` fields. Records on
   * disk still hold them, and they must still find their image, so the
   * candidates are asked for the same old spelling.
   *
   * Old means "=data:" and no "=embedded:". A new signature names every data:
   * value it holds, so it carries "=embedded:" whenever it had one to name;
   * the "=data:" check alone would misread a new signature whose alt text
   * happens to contain "|x=data:". A new signature with neither is spelled the
   * same both ways, so which way it is read does not matter.
   */
  function isLegacyProbe(kind, probe) {
    if (kind !== PROBE.ELEMENT || typeof probe !== "string") return false;
    return /=\s*data:/i.test(probe) && !/=embedded:/.test(probe);
  }

  // What this candidate says about itself, in whichever content the reference
  // was minted from. One function, so the walk, the match kind on the
  // descriptor, and mint's own check cannot drift apart.
  function contentOf(node, kind, legacy) {
    return kind === PROBE.ELEMENT ? signatureOf(node, legacy) : textOf(node);
  }

  /** Elements the page author named with the same region attribute. */
  function findByAuthorAttr(node, value, out) {
    var kids = elementChildren(node);
    for (var i = 0; i < kids.length; i += 1) {
      if (isSkipped(kids[i])) continue;
      if (attrOf(kids[i], markers.AUTHOR_REGION_ATTR) === value) out.push(kids[i]);
      findByAuthorAttr(kids[i], value, out);
    }
    return out;
  }

  /**
   * The candidate descriptors selectUnique judges. The node itself is the key,
   * so a bind hands the caller the element with no lookup table in between.
   */
  /**
   * The element's assigned id, minting one onto it if it has none.
   *
   * Returns null in a document that cannot be written to, which includes the
   * simulated DOM the unit tests use. Everything downstream treats a missing
   * stamp as "no such evidence", so nothing depends on the write succeeding.
   */
  function stampFor(element) {
    var existing = attrOf(element, markers.STAMP_ATTR);
    if (typeof existing === "string" && existing) return existing;
    if (!element || typeof element.setAttribute !== "function") return null;
    var id = "e" + Math.random().toString(36).slice(2, 10);
    try {
      element.setAttribute(markers.STAMP_ATTR, id);
    } catch (err) {
      return null;
    }
    return id;
  }

  /**
   * Every element carrying this exact stamp. More than one is a duplicate.
   *
   * The scope itself counts. A whole-page selection on a page whose blocks sit
   * straight in <body> has <body> as its region, so the stamp is on the scope.
   */
  function findByStamp(scope, stamp) {
    if (!stamp) return [];
    var index = stampIndexFor(scope);
    return Object.prototype.hasOwnProperty.call(index, stamp) ? index[stamp].slice() : [];
  }

  // Every stamped element under a scope, by stamp, in document order. Built
  // once per reading of the page while a shared text memo is live, so a pass
  // over forty records walks the page for stamps once, not forty times; with
  // no memo it is built per call, which is the old cost.
  var stampMemoOwner = null;
  var stampMemo = null;

  function stampIndexFor(scope) {
    if (textMemo && typeof WeakMap === "function") {
      if (stampMemoOwner !== textMemo) {
        stampMemoOwner = textMemo;
        stampMemo = new WeakMap();
      }
      if (stampMemo.has(scope)) return stampMemo.get(scope);
    }
    var index = Object.create(null);
    var add = function (node) {
      var value = attrOf(node, markers.STAMP_ATTR);
      if (!value) return;
      (index[value] || (index[value] = [])).push(node);
    };
    if (isElement(scope)) add(scope);
    eachElement(scope, add);
    if (textMemo && stampMemoOwner === textMemo) stampMemo.set(scope, index);
    return index;
  }

  // THE TWO WAYS A STAMP CAN LIE, in words the reviewer can read on the card.
  //
  // The stamp is the top rung of the write ladder, so these are the guards that
  // keep it from being a confident wrong answer. Ken, 2026-09-11: "I would much
  // rather have graceful failures than quiet failures or destroying work."
  var STAMP_REASON = {
    // S1. A copy-paste in somebody's source duplicated the attribute with the
    // markup around it. Two elements carrying one id is ambiguous in exactly
    // the way two identical list items are, and it fails the same way.
    DUPLICATED: "two elements carry this id",
    // S2. The id is where it was, and the words under it are not the words the
    // reviewer commented on: the agent stamped the wrong twin, or the passage
    // was rewritten. Identity is certain, the target is not, and a write may
    // not land on a maybe.
    TEXT_MOVED: "the stamp points at different words"
  };

  function stampResult(bound, node, reason, considered) {
    return {
      bound: bound,
      key: bound ? node : null,
      element: bound ? node : null,
      via: "stamp",
      reason: reason,
      failureCode: bound
        ? null
        : reason === STAMP_REASON.DUPLICATED
          ? "ANCHOR_AMBIGUOUS"
          : "ANCHOR_NO_TEXT_MATCH",
      considered: considered,
      survivors: bound ? 1 : 0,
      corroboration: { structure: false, heading: false }
    };
  }

  /**
   * Does the stamped element still hold the words the reference was made of?
   *
   * A reference with no words at all (a bare canvas) has nothing that can
   * disagree, so the stamp stands on its own. `accept` is the caller's list of
   * other texts that are legitimately this region now: a replay that has
   * already applied an edit knows what it wrote, and the region is still the
   * region.
   */
  function stampTextAgrees(ref, node, accept) {
    var probe = typeof ref.probe === "string" ? normalize.normalizeText(ref.probe) : "";
    if (!probe) return true;
    var raw = contentOf(node, probeKindOf(ref), isLegacyProbe(probeKindOf(ref), probe));
    var now = normalize.normalizeText(raw || "");
    if (!now) return false;
    if (now === probe || now.indexOf(probe) !== -1) return true;
    var others = Array.isArray(accept) ? accept : [];
    for (var i = 0; i < others.length; i += 1) {
      var other = typeof others[i] === "string" ? normalize.normalizeText(others[i]) : "";
      if (other && (now === other || now.indexOf(other) !== -1)) return true;
    }
    return false;
  }

  /**
   * The first rung of the write ladder, or null to fall through to the words.
   *
   * A stamp that is not on the page at all is not a failure here: the page may
   * never have carried it into the source, which is the ordinary case. That
   * falls through to text, then to the fingerprint, then to an honest refusal,
   * exactly as it did before stamps existed.
   */
  function stampVerdict(ref, scope, accept) {
    var stamp = ref && typeof ref.stamp === "string" ? ref.stamp : "";
    if (!stamp) return null;
    var found = findByStamp(scope, stamp);
    if (!found.length) return null;
    if (found.length > 1) return stampResult(false, null, STAMP_REASON.DUPLICATED, found.length);
    if (!stampTextAgrees(ref, found[0], accept)) {
      return stampResult(false, null, STAMP_REASON.TEXT_MOVED, 1);
    }
    return stampResult(true, found[0], "stamp", 1);
  }

  function candidatesFor(ref, scope) {
    var probe = typeof ref.probe === "string" ? normalize.normalizeText(ref.probe) : "";
    var kind = probeKindOf(ref);
    var legacy = isLegacyProbe(kind, probe);
    var out = [];
    if (!isElement(scope) || !probe) return out;

    var nodes = [];
    if (kind === PROBE.ELEMENT) {
      findSignatureMatches(scope, probe, nodes, legacy);
    } else {
      findMatches(scope, probe, nodes);
    }

    if (!nodes.length) {
      // The text is gone. If the author named the region, say where it used to
      // be. STRUCTURE is never eligible to place a write; this exists so the
      // card can say "structure only" instead of "no match".
      if (typeof ref.attr === "string" && ref.attr) {
        findByAuthorAttr(scope, ref.attr, []).forEach(function (node) {
          out.push({
            key: node,
            match: uniqueness.MATCH.STRUCTURE,
            prefix: null,
            suffix: null,
            structure: true,
            heading: false
          });
        });
      }
      return out;
    }

    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      var context = foundContextFor(node, scope, ref);
      out.push({
        key: node,
        match: matchKind(contentOf(node, kind, legacy), probe),
        prefix: context.prefix,
        suffix: context.suffix,
        structure: typeof ref.path === "string" && ref.path === pathOf(node, scope),
        heading: typeof ref.heading === "string" && ref.heading !== null && ref.heading === headingOf(node, scope)
      });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // mint
  // -------------------------------------------------------------------------

  /**
   * The two things that are still refusals, and nothing else is.
   *
   * No element and no searchable root are both "there is nothing here to talk
   * about". Everything that used to be a failure below them was really a
   * prediction that the region would be hard to find LATER, and predicting that
   * at mint time cost the reviewer the comment they had just written.
   */
  function mintFailure(ref, reason, detail) {
    ref.ok = false;
    ref.failure = {
      reason: reason,
      failureCode: MINT_FAILURE_CODE[reason] || "ANCHOR_NO_TEXT_MATCH",
      detail: detail || null
    };
    return ref;
  }

  /**
   * Everything about the candidates that does not change while mint widens.
   *
   * WHY THIS EXISTS, measured rather than guessed. Widening asks the same
   * question once per ring per sibling, and the naive loop recomputed all of it
   * every time: the DOM walk that finds the text, every candidate's path and
   * heading, and every candidate's neighbouring text. On a page of 625 identical
   * rows nested five deep that took 3.6 seconds, and on a wider one it did not
   * finish at all.
   *
   * Almost none of it actually changes. The set of candidates depends on the
   * PROBE, which is fixed for the whole mint. A candidate's neighbours depend on
   * which ring is being read, so they are cached per ring. The only thing that
   * varies with the widening itself is how much of that neighbouring text is
   * compared, which is a string slice.
   *
   * Ken, on where the cost lives: "I can see how siblings might get out of hand,
   * but doing dot parent should be fairly limited." Exactly so. The climb up is
   * a dozen steps on a real page; it was the sweep sideways, repeated at every
   * step, that was quadratic.
   */
  function candidateWorkspace(ref, scope) {
    var kind = probeKindOf(ref);
    var probe = typeof ref.probe === "string" ? normalize.normalizeText(ref.probe) : "";
    var legacy = isLegacyProbe(kind, probe);
    var nodes = [];
    if (isElement(scope) && probe) {
      if (kind === PROBE.ELEMENT) findSignatureMatches(scope, probe, nodes, legacy);
      else findMatches(scope, probe, nodes);
    }

    var base = nodes.map(function (node) {
      return {
        key: node,
        match: matchKind(contentOf(node, kind, legacy), probe),
        structure: typeof ref.path === "string" && ref.path === pathOf(node, scope),
        heading: typeof ref.heading === "string" && ref.heading !== null && ref.heading === headingOf(node, scope),
        rings: Object.create(null)
      };
    });

    // The author's attribute still points somewhere when the text is gone, so
    // the card can say "it used to be here" instead of "no idea". Never
    // eligible to place a write; see uniqueness.isEligible.
    var structureOnly = [];
    if (!nodes.length && typeof ref.attr === "string" && ref.attr) {
      findByAuthorAttr(scope, ref.attr, []).forEach(function (node) {
        structureOnly.push({
          key: node,
          match: uniqueness.MATCH.STRUCTURE,
          prefix: null,
          suffix: null,
          structure: true,
          heading: false
        });
      });
    }

    function ringFor(candidate, level) {
      var have = candidate.rings[level];
      if (have) return have;
      var texts = contextTextsOf(candidate.key, scope, level);
      have = { before: joinContext(texts.before), after: joinContext(texts.after) };
      candidate.rings[level] = have;
      return have;
    }

    return {
      empty: !base.length,
      at: function (level, storedPrefix, storedSuffix) {
        if (!base.length) return structureOnly;
        return base.map(function (candidate) {
          var ring = ringFor(candidate, level);
          return {
            key: candidate.key,
            match: candidate.match,
            prefix: storedPrefix
              ? ring.before.slice(Math.max(0, ring.before.length - storedPrefix.length))
              : ring.before,
            suffix: storedSuffix ? ring.after.slice(0, storedSuffix.length) : ring.after,
            structure: candidate.structure,
            heading: candidate.heading
          };
        });
      }
    };
  }

  /**
   * Mints a durable reference from a live element.
   *
   * Widening: one whole sibling on each side to start, then two, then three,
   * outward, until the region resolves to itself and nothing else. The stopping
   * rule is the containing block. Exhausting it without becoming unique is a
   * FAILURE, reported as one, not a reference that will bind to the wrong node
   * later.
   *
   * @param {Object} input {element, root}
   * @returns {Object} a reference, shape above, carrying `ok` and, when it
   *   failed, `failure` {reason, failureCode, detail}
   */
  function mint(input) {
    return withTextMemo(function () {
      return mintInner(input);
    });
  }

  function mintInner(input) {
    var element = input && input.element ? input.element : null;
    var ref = emptyRef();
    ref.id = "ref_" + Math.random().toString(16).slice(2, 14);
    ref.minted_at = new Date().toISOString();
    ref.attr = attrOf(element, markers.AUTHOR_REGION_ATTR);
    ref.ok = false;
    ref.failure = null;

    if (!element) return mintFailure(ref, MINT_FAILURE.NO_ELEMENT);

    // STAMP IT NOW, while it is in our hands. Every other signal in this file is
    // a way of recognising the element again from what it happens to look like.
    // This one is true because we put it there, and the moment the reviewer
    // clicks is the only moment it can be put there with certainty.
    //
    // An element already carrying a stamp keeps it: it may have come back from
    // the source, which is the whole point of the agent writing it there.
    ref.stamp = stampFor(element);

    // Text first, always. A region with words in it is anchored by its words,
    // and the signature path is what happens when there are none, never a
    // second opinion about a region that has some.
    // An <svg> or a <canvas> takes the signature path even when there are
    // characters inside it. That text is not the page's prose, the text walk
    // refuses to enter it, and a probe the search can never reach is a
    // reference that fails on its first resolve. Its inner text is not thrown
    // away: the signature carries it.
    ref.probe = isElementOnly(element) ? "" : textOf(element);
    ref.probe_kind = PROBE.TEXT;
    if (!ref.probe) {
      ref.probe = signatureOf(element);
      ref.probe_kind = PROBE.ELEMENT;
    }
    // No words and nothing that says what this element is. An <img> with no
    // src, no alt and no srcset really is unidentifiable, and saying so is the
    // whole fix: the old code said it too, and then stored the failure as
    // though it were a reference.
    // NO WORDS AND NO SIGNATURE IS NOT A REFUSAL ANY MORE. See the note on
    // mintFailure below: the element is in our hands, so something is always
    // captured. What an empty probe costs is the ability to re-find it BY TEXT,
    // which is recorded rather than thrown.
    if (!ref.probe) ref.text_unique = false;

    var scope = scopeOf(input.root, element);
    if (!isElement(scope)) return mintFailure(ref, MINT_FAILURE.NOT_FOUND, "no searchable root");

    ref.path = pathOf(element, scope);
    ref.heading = headingOf(element, scope);
    // Minted for every reference, used by none of the code below. It is what
    // src/layer/pointing.js reads when the words are gone and the reviewer still
    // has to be shown where their comment went. Storing it is not scoring it.
    ref.fingerprint = fingerprintOf(element, scope);
    // Both of these are for the AGENT, not for this engine: they are what
    // review.json hands over so the right element can be found in the source
    // and stamped there. Taken here because this is where the element is in our
    // hands, and neither one ever places a write.
    ref.where = whereOf(element, scope);
    ref.ordinal = twinOrdinalOf(element, scope);

    var levelCount = contextLevelsOf(element, scope).length;
    var workspace = candidateWorkspace(ref, scope);
    var lastVerdict = null;

    // OUTWARD, THEN UP. Widen through this ring's whole siblings first, and only
    // when the ring is exhausted without becoming unique, read the next ring
    // out. Rings before depth, because a near neighbour is better evidence than
    // a distant one: taking the enclosing block first would store a whole card's
    // text as the context for a region whose own siblings already identified it.
    for (var level = 0; level < levelCount; level += 1) {
      var texts = contextTextsOf(element, scope, level);
      var maxDepth = Math.max(texts.before.length, texts.after.length);

      // Depth starts at one whole sibling on each side, even when the region is
      // already unique without any: a reference minted with no context can never
      // be told apart from a copy of itself pasted in later, and a page that
      // gains a duplicate is the ordinary case, not the exotic one.
      //
      // STOP SWEEPING SIDEWAYS WHEN IT STOPS HELPING. The context filter is
      // monotone: more stored context compares more strictly, so survivors can
      // only fall or hold. A step that eliminates nobody is a step into
      // neighbours the rivals have too, and on a wall of identical rows every
      // step is that step. Forty of them over 1600 candidates took thirty
      // seconds to reach the same "ambiguous" that two steps reach.
      //
      // It is a real trade and not a free win: a differing sibling further out
      // is now missed. Climbing is what replaces it, and climbing is both
      // cheaper and better evidence, because the thing that tells repeated
      // blocks apart is almost always in the block, not further along the row.
      var lastSurvivors = -1;
      for (var depth = 1; depth <= Math.max(1, maxDepth); depth += 1) {
        var stored = storedContextAt(texts, depth);
        ref.context_level = level;
        ref.prefix = stored.prefix;
        ref.suffix = stored.suffix;
        lastVerdict = uniqueness.selectUnique(workspace.at(level, ref.prefix, ref.suffix), ref);
        if (lastVerdict.bound && mintedElementFor(lastVerdict.key, ref, scope) === element) {
          ref.ok = true;
          ref.failure = null;
          return ref;
        }
        if (lastSurvivors !== -1 && lastVerdict.survivors >= lastSurvivors) break;
        lastSurvivors = lastVerdict.survivors;
      }
    }

    // WIDENING RAN OUT, AND THE COMMENT IS STILL GOOD.
    //
    // Ken: "when i click on an element on the page, we should be able to
    // identify it." He is right, and this used to be the line that said
    // otherwise. The reviewer pointed at a thing; the thing was in our hands;
    // and because its words were not enough to FIND IT AGAIN, the reference was
    // thrown away and the comment was born broken. On a page of 73 identical
    // Approve buttons that is every comment on the page.
    //
    // Not being re-findable by text is a fact about the FUTURE, not about now.
    // It is recorded here so the write path can refuse later, which it does on
    // its own through uniqueness.js whether or not this flag exists, and so the
    // rail can say something useful at the moment it happens. The path and the
    // fingerprint were taken above and they describe exactly the element the
    // reviewer clicked.
    //
    // AND ITS CONTEXT IS ITS NEAREST NEIGHBOURS, not the last ring tried. The
    // loop above leaves prefix and suffix at the widest ring it reached, which
    // near the top of a document is the next whole sections of the page: 64 KB
    // of "text after" on one comment on a Mermaid diagram, stored again on
    // every save (docs/features/20260928.03_oversized_records). No ring made
    // the region unique, so no ring's context earned its place. What is kept
    // is the ring a text selection keeps when it is unique on the first try:
    // one whole sibling each side, read from the nearest ring. It is what the
    // point ladder reads as "text before" and "text after", and it is what
    // tells the reviewer where a removed passage used to be.
    var nearest = storedContextAt(contextTextsOf(element, scope, 0), 1);
    ref.context_level = 0;
    ref.prefix = nearest.prefix;
    ref.suffix = nearest.suffix;
    ref.ok = true;
    ref.text_unique = false;
    ref.failure = null;
    ref.not_unique_reason =
      lastVerdict && lastVerdict.considered > 1
        ? MINT_FAILURE.NOT_UNIQUE_IN_BLOCK
        : MINT_FAILURE.NOT_FOUND;
    return ref;
  }

  // -------------------------------------------------------------------------
  // resolve
  // -------------------------------------------------------------------------

  /**
   * Re-resolves a reference against the current document.
   *
   * Identity is minted once and RE-RESOLVED ON EVERY REPAINT. Anything stored
   * on the node itself, an attribute or a WeakMap key, does not survive a
   * morph, so "the reference travels with the region" is false across a repaint
   * and a builder who believes it implements the wrong thing.
   *
   * The decision about whether the result may be written is not made here. It
   * is made by src/shared/uniqueness.js, which is the same decision replay
   * makes, which is the point.
   *
   * @param {Object} ref a reference from mint()
   * @param {Node} root the subtree to search
   * @returns {Object} the uniqueness verdict, plus `element`: the bound node or
   *   null. A null element with a failureCode is an honest failure, and it is a
   *   perfectly good answer.
   */
  function resolve(ref, root, options) {
    var reference = ref || {};
    var scope = scopeOf(root, null);
    // THE CHOICE RUNG (choice buttons, docs/features/20261013.01_choice_buttons).
    // A press is anchored on its group's name and nothing else, so it is found
    // wherever a rebuild moved it. Exactly one group with the name binds; none
    // or two is a refusal with its own reason, and the rung stops there: no
    // text search, no tie-breakers, so a press never lands on another group.
    var chosen = choiceRung(reference, scope);
    if (chosen) return chosen;
    // THE EMPTY-CONTAINER RUNG (free writing, plan Task 2.3). A record written
    // at the start of an empty page is anchored on the page's one main (or
    // body), found by its tag alone: once the notes are placed, main's text is
    // the whole page, and a text compare would call that lost. It serves
    // start_of_container records only; an after_anchor record whose anchor is
    // gone stays lost, even on a page the agent emptied.
    var container = containerRung(reference, scope, options);
    if (container) return container;
    // The stamp first, because it is the one signal that is true by
    // construction. It answers in three ways and only one of them is a bind:
    // see stampVerdict. A stamp that is not on the page says nothing, and the
    // words decide as they always did.
    var stamped = stampVerdict(reference, scope, options && options.accept);
    if (stamped) return stamped;
    var verdict = uniqueness.selectUnique(candidatesFor(reference, scope), reference);
    verdict.element = verdict.bound ? mintedElementFor(verdict.key, reference, scope, options && options.tagAfter) : null;
    return verdict;
  }

  // The refusal codes the card shows for a choice whose group cannot be found
  // (src/shared/failures.js). The reasons are the record's own sentence.
  var CHOICE_FAILURE = { GONE: "CHOICE_GROUP_GONE", TWICE: "CHOICE_GROUP_TWICE" };

  /** Is this element a choice group (`.choice`)? Read off the class attribute. */
  function isChoiceGroup(node) {
    if (!isElement(node)) return false;
    var classes = attrOf(node, "class");
    if (!classes) return false;
    return (" " + classes.replace(/\s+/g, " ") + " ").indexOf(" " + record.CHOICE_MARKUP.GROUP_CLASS + " ") !== -1;
  }

  /** Every `.choice` group under `scope` named `group`, the scope itself included. */
  function choiceGroupsNamed(scope, group) {
    var found = [];
    var check = function (node) {
      if (isChoiceGroup(node) && attrOf(node, record.CHOICE_MARKUP.NAME_ATTR) === group) found.push(node);
    };
    check(scope);
    eachElement(scope, check);
    return found;
  }

  function choiceRung(ref, scope) {
    // The anchor engine also runs without the record module (the anchor
    // engine spec mounts normalize, uniqueness and this file alone). No record
    // module means no choice record can exist, so the rung has nothing to say.
    if (!record || !ref || ref.kind !== record.KIND.CHOICE) return null;
    var group = typeof ref.group === "string" ? ref.group : "";
    var found = record.isChoiceToken(group) ? choiceGroupsNamed(scope, group) : [];
    var bound = found.length === 1;
    return {
      bound: bound,
      key: bound ? found[0] : null,
      element: bound ? found[0] : null,
      via: "choice",
      reason: bound
        ? "the group named " + group
        : found.length
          ? "two groups on this page are named " + group
          : "no group named " + group + " is on this page",
      failureCode: bound ? null : found.length ? CHOICE_FAILURE.TWICE : CHOICE_FAILURE.GONE,
      considered: found.length,
      survivors: bound ? 1 : 0,
      corroboration: { structure: false, heading: false }
    };
  }

  function containerRung(ref, scope, options) {
    if (!options || options.placement !== record.PLACEMENT.START_OF_CONTAINER) return null;
    var tag = ref.fingerprint && typeof ref.fingerprint.tag === "string" ? ref.fingerprint.tag.toLowerCase() : "";
    if (blocks.CONTAINER_TAGS.indexOf(tag) === -1) return null;
    var found = [];
    if (tag === "main") {
      eachElement(scope, function (node) {
        if (tagOf(node) === "main") found.push(node);
      });
      if (tagOf(scope) === "main" && found.indexOf(scope) === -1) found.unshift(scope);
    } else {
      var hop = scope;
      while (hop && tagOf(hop) !== "body") hop = firstDescendantOfTag(hop, "body") || null;
      if (hop) found.push(hop);
    }
    var bound = found.length === 1;
    return {
      bound: bound,
      key: bound ? found[0] : null,
      element: bound ? found[0] : null,
      via: "container",
      reason: bound ? "the page's one " + tag : found.length ? "more than one " + tag : "no " + tag + " on the page",
      failureCode: bound ? null : found.length ? "ANCHOR_AMBIGUOUS" : "ANCHOR_NO_TEXT_MATCH",
      considered: found.length,
      survivors: bound ? 1 : 0,
      corroboration: { structure: false, heading: false }
    };
  }

  /**
   * The element the reference was minted on, when the words bound a wrapper
   * inside it.
   *
   * The text search binds the INNERMOST element holding the probe. When a
   * block's words all sit inside one inline wrapper, as in <p><em>A</em></p>,
   * the <em> and the <p> hold exactly the same words, and the innermost rule
   * picks the <em>. For a comment that is harmless. For an edit it is not:
   * replay writes the record's after markup INTO the bound element, so plain
   * words land inside the <em> and the paragraph turns italic. That was review
   * r88dec64b8451 on 2026-09-22: the reviewer took the italics off the Intro,
   * the page came back on a source that still said *A*, and replay wrote the
   * plain rewrite into the <em>, giving <p><em>...</em></p>.
   *
   * So when the bound element is not the tag the reference was minted on,
   * climb while each ancestor holds the same words, and take the first one
   * with the minted tag. Only the same words: an ancestor with any other text
   * is a different region, and the bind stays where the search put it.
   *
   * @returns {Element} the minted element, or `bound` unchanged
   */
  function mintedElementFor(bound, ref, scope, tagAfter) {
    var wanted = ref && ref.fingerprint && typeof ref.fingerprint.tag === "string" ? ref.fingerprint.tag : "";
    // The tag tie-breaker accepts either tag: the one the reference was
    // minted on, or the anchor's new tag when the reviewer changed its type
    // (free writing, anchor_tag_after).
    var also = typeof tagAfter === "string" && tagAfter ? tagAfter.toLowerCase() : "";
    var fits = function (node) {
      var t = tagOf(node);
      return t === wanted || (!!also && t === also);
    };
    if (!wanted || !isElement(bound) || fits(bound)) return bound;
    var words = textOf(bound);
    var hop = bound;
    while (hop !== scope) {
      var parent = parentOf(hop);
      if (!isElement(parent) || textOf(parent) !== words) return bound;
      if (fits(parent)) return parent;
      hop = parent;
    }
    return bound;
  }

  // -------------------------------------------------------------------------
  // What the agent is told about the element, and what the rail calls it
  // -------------------------------------------------------------------------
  //
  // Both live here because both are read off a node with the same five
  // questions the engine already asks, and because comments.js and editing.js
  // each used to compute their own descriptor. Two copies of a rule is how the
  // rail and the hand-edit rows end up naming the same image differently.

  // How much page text rides along as the locating hint. This is a hint, not a
  // passage: the projection bounds it again, and a whole paragraph in a record
  // field the agent never reads as content is just weight on the wire.
  var NEAR_MAX = 160;

  // The attribute names read off a node that has no live `attributes` list.
  // The simulated DOM the unit tests run the engine over answers getAttribute
  // and nothing else, and keeping the engine to the questions it already asks
  // is what keeps jsdom out of this repo.
  var COMMON_ATTRS = [
    "id", "class", "src", "srcset", "alt", "href", "title", "value", "type",
    "name", "role", "width", "height", "aria-label", markers.AUTHOR_REGION_ATTR
  ];

  function attrPairsOf(node) {
    var pairs = [];
    var seen = {};
    var i;
    var live = node && node.attributes;
    if (live && typeof live.length === "number") {
      for (i = 0; i < live.length; i += 1) {
        var attr = live[i];
        if (!attr || typeof attr.name !== "string") continue;
        pairs.push({ name: attr.name, value: typeof attr.value === "string" ? attr.value : "" });
      }
      return pairs;
    }
    for (i = 0; i < COMMON_ATTRS.length; i += 1) {
      var name = COMMON_ATTRS[i];
      if (Object.prototype.hasOwnProperty.call(seen, name)) continue;
      seen[name] = true;
      var value = attrOf(node, name);
      if (typeof value === "string") pairs.push({ name: name, value: value });
    }
    return pairs;
  }

  /**
   * The element's OPENING TAG, as the page has it, with the library's own
   * attributes left out. Not the subtree: an agent needs to recognize the
   * element in its source, and a whole <svg> body is a wall of path data.
   */
  function openingTagOf(node, options) {
    if (!isElement(node)) return null;
    var srcRef = options && typeof options.srcRef === "string" ? options.srcRef : null;
    var out = "<" + (options && options.tagName ? options.tagName : tagOf(node));
    var pairs = attrPairsOf(node);
    if (options && options.sortAttrs) pairs.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    for (var i = 0; i < pairs.length; i += 1) {
      if (markers && typeof markers.isToolAttrName === "function" && markers.isToolAttrName(pairs[i].name)) continue;
      // An embedded source is stored once, in subject.src; the tag points at
      // it. See record.SUBJECT_SRC_REF.
      var value =
        srcRef && pairs[i].name === "src" && normalize.isEmbeddedValue(pairs[i].value) ? srcRef : pairs[i].value;
      out += " " + pairs[i].name + "=\"" + normalize.escapeAttrValue(value) + "\"";
    }
    return out + ">";
  }

  function isExcludedSvgContent(node) {
    var tag = tagOf(node);
    return tag === "script" || tag === "foreignobject" || !!(markers && markers.isToolNode(node));
  }

  // Keep the drawing as data, without browser stamps or executable subtrees.
  function svgMarkupOf(node, canonical, requireContent) {
    if (!isElement(node) || isExcludedSvgContent(node)) return "";
    var tag = tagOf(node);
    var name = node.localName || tag;
    var out = openingTagOf(node, { sortAttrs: canonical, tagName: name });
    var opening = out;
    if (node.childNodes) {
      for (var i = 0; i < node.childNodes.length; i += 1) {
        var child = node.childNodes[i];
        if (child.nodeType === 1) out += svgMarkupOf(child, canonical);
        else if (child.nodeType === 3 || child.nodeType === 4) {
          var value = child.nodeValue || "";
          if (!canonical || value.trim()) out += normalize.escapeAttrValue(value);
        }
      }
    } else {
      var kids = elementChildren(node);
      for (var k = 0; k < kids.length; k += 1) out += svgMarkupOf(kids[k], canonical);
      if (!kids.length) out += normalize.escapeAttrValue(rawTextOf(node));
    }
    if (requireContent && out === opening) return "";
    return out + "</" + name + ">";
  }

  // Media whose content is named by child <source> tags rather than, or as well
  // as, its own src. The source list is part of what the element IS, so it
  // rides along with the opening tag.
  var MEDIA_TAGS = { video: 1, audio: 1, picture: 1 };

  function sourceTagsOf(node) {
    if (!Object.prototype.hasOwnProperty.call(MEDIA_TAGS, tagOf(node))) return "";
    var out = "";
    var kids = elementChildren(node);
    for (var i = 0; i < kids.length; i += 1) {
      if (tagOf(kids[i]) === "source") out += openingTagOf(kids[i]);
    }
    return out;
  }

  // The nearest page text around the element: the sibling after it if that one
  // has words, else the sibling before it. For an image in a figure, that is
  // its caption, which is what a person would say to point at it.
  function nearTextOf(node, scope) {
    var texts = contextTextsOf(node, scope);
    var i;
    for (i = 0; i < texts.after.length; i += 1) {
      if (texts.after[i]) return texts.after[i].slice(0, NEAR_MAX);
    }
    for (i = texts.before.length - 1; i >= 0; i -= 1) {
      if (texts.before[i]) return texts.before[i].slice(0, NEAR_MAX);
    }
    return null;
  }

  // The file's own name out of a URL, with the query and the fragment gone. The
  // reviewer said "the second one"; "logo-square-b@2x.png" is the closest thing
  // on the page to a name they would recognize.
  function fileNameOf(value) {
    if (typeof value !== "string" || !value) return null;
    var cut = value.split("#")[0].split("?")[0];
    var parts = cut.split("/");
    var last = parts[parts.length - 1] || "";
    return last ? normalize.normalizeText(last) : null;
  }

  // A NAME for this element, when it has one in its own content. Never a
  // position: that is what ordinals are for, and what collided.
  function contentNameOf(node) {
    if (!isElement(node)) return null;
    var tag = tagOf(node);
    if (tag === "img") return fileNameOf(attrOf(node, "src")) || normalize.normalizeText(attrOf(node, "alt") || "") || null;
    if (Object.prototype.hasOwnProperty.call(DESCRIBED_BY_CHILD_TAGS, tag)) {
      var titleNode = firstDescendantOfTag(node, "title");
      var title = titleNode ? rawTextOf(titleNode) : "";
      return title || null;
    }
    return null;
  }

  /**
   * The element's 1-based position among same-tag elements IN ITS HEADING'S
   * SECTION, in document order.
   *
   * Counting same-tag `previousElementSibling`s, which is what both callers
   * used to do, is only right when the elements are siblings. Three images each
   * in their own wrapper are not siblings, so all three counted as one, and the
   * reviewer's three cards all read "img 1".
   */
  function ordinalInSection(node, scope) {
    if (!isElement(node) || !isElement(scope)) return 1;
    var tag = tagOf(node);
    var heading = headingOf(node, scope);
    var found = [];
    (function collect(current) {
      var kids = elementChildren(current);
      for (var i = 0; i < kids.length; i += 1) {
        var kid = kids[i];
        var reachable = isElementOnly(kid) || !isSkipped(kid);
        if (!reachable) continue;
        if (tagOf(kid) === tag && headingOf(kid, scope) === heading) found.push(kid);
        if (!isElementOnly(kid)) collect(kid);
      }
    })(scope);
    var at = found.indexOf(node);
    return at === -1 ? 1 : at + 1;
  }

  /**
   * The descriptor regions.labelFor turns into a display label. Pure page
   * reading: the label rules themselves live in src/shared/regions.js, and this
   * never decides anything about identity.
   */
  function descriptorFor(element, root) {
    if (!isElement(element)) throw new TypeError("descriptorFor expects an element");
    var scope = scopeOf(root, element);
    return {
      authorName: attrOf(element, markers.AUTHOR_REGION_ATTR),
      id: attrOf(element, "id"),
      ariaLabel: attrOf(element, "aria-label"),
      name: contentNameOf(element),
      heading: headingOf(element, scope),
      ordinal: ordinalInSection(element, scope),
      tag: tagOf(element),
      text: textOf(element) || null
    };
  }

  /**
   * What the agent is handed about the element the reviewer pointed at: what it
   * is, not only that it was an IMG.
   *
   * Every field is page text and travels as DATA (D6, D12). `src` is the raw
   * attribute, exactly as the page author wrote it, because that is what the
   * agent will find in the source; the resolved absolute URL changes with
   * whatever origin served the page.
   */
  function subjectFor(element, root) {
    if (!isElement(element)) return null;
    var scope = scopeOf(root, element);
    return {
      tag: tagOf(element),
      // The one place a record keeps an embedded source, whole.
      src: attrOf(element, "src"),
      alt: attrOf(element, "alt"),
      // The opening tag plus media sources, or the SVG drawing, without tool
      // markup. An embedded src is written as record.SUBJECT_SRC_REF;
      // record.subjectHtmlOf puts it back for whoever reads the tag.
      html: tagOf(element) === "svg" ? svgMarkupOf(element, false) : openingTagOf(element, { srcRef: record.SUBJECT_SRC_REF }) + sourceTagsOf(element),
      near: nearTextOf(element, scope)
    };
  }

  /**
   * How many blocks with words this element is made of.
   *
   * Counts the child elements that are blocks (normalize.isBlockTag) and hold
   * words. A wrapper whose words all sit in one block child is looked through,
   * so <main><div><h2/><p/></div></main> is two blocks, not one. Inline
   * children (an <em>, a <span>) are never counted: a paragraph with two bits
   * of emphasis is still one block.
   */
  function blockCountOf(element) {
    var node = element;
    while (isElement(node)) {
      var worded = elementChildren(node).filter(function (kid) {
        return (
          !isSkipped(kid) &&
          normalize.isBlockTag(tagOf(kid)) &&
          !!textOf(kid)
        );
      });
      if (worded.length !== 1) return worded.length;
      if (textOf(worded[0]) !== textOf(node)) return 1;
      node = worded[0];
    }
    return 0;
  }

  /** Is this element a container of two or more blocks with words? */
  function isContainerOfBlocks(element) {
    return blockCountOf(element) >= 2;
  }

  return {
    MINT_FAILURE: MINT_FAILURE,
    MINT_FAILURE_CODE: MINT_FAILURE_CODE,
    SKIP_TAGS: SKIP_TAGS,
    ELEMENT_ONLY_TAGS: ELEMENT_ONLY_TAGS,
    PROBE: PROBE,
    NEAR_MAX: NEAR_MAX,
    signatureOf: signatureOf,
    subjectFor: subjectFor,
    isContainerOfBlocks: isContainerOfBlocks,
    // The words the engine reads off a node. For size checks outside this file
    // (highlight.js), so there is one reading of "the text under an element".
    wordsOf: function (node) {
      return textOf(node);
    },
    descriptorFor: descriptorFor,
    openingTagOf: openingTagOf,
    ordinalInSection: ordinalInSection,
    emptyRef: emptyRef,
    mint: mint,
    resolve: resolve,
    CHOICE_FAILURE: CHOICE_FAILURE,
    isChoiceGroup: isChoiceGroup,
    choiceGroupsNamed: choiceGroupsNamed,
    // Exposed for the browser spec and for anyone debugging a bind: the same
    // descriptors the predicate saw.
    candidatesFor: candidatesFor,
    contextTextsOf: contextTextsOf,
    pathOf: pathOf,
    headingOf: headingOf,
    HEADING_SCAN_CAP: HEADING_SCAN_CAP,
    // For a caller that asks the questions above of every element in one go
    // (pointing.bestGuess). Same answers, one read of the page. See
    // "The pass index".
    withPassIndex: withPassIndex,
    // The text memo alone, as mint uses it. Exported so a test can time and
    // compare the walk with its text reads cached and nothing else.
    withTextMemo: withTextMemo,
    withSharedTextMemo: withSharedTextMemo,
    // Read by src/layer/pointing.js, which asks the same questions of a node
    // that this file does and must not grow its own second answer to any of
    // them. Exported as readers, never as decisions: nothing here returns a
    // verdict, and the write path does not call any of it.
    AUTHOR_ATTR: markers.AUTHOR_REGION_ATTR,
    attrOf: attrOf,
    scopeOf: scopeOf,
    fingerprintOf: fingerprintOf,
    stampFor: stampFor,
    findByStamp: findByStamp,
    STAMP_ATTR: markers.STAMP_ATTR,
    STAMP_REASON: STAMP_REASON,
    foundContextFor: foundContextFor,
    eachElement: eachElement
  };
});
