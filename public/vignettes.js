// Little vignettes around the logo: an easter egg.
//
// Click (or tap) the Otto Nemenz logo and a small prep tech pops out from
// behind the sign and does a short bit. Each click picks another one, going
// through all of them before any repeats. Nothing plays unless someone clicks.
//
// The sign works like a puppet stage: anything "behind" it is hidden, so he
// can lean out from an edge, walk out, or peek over the top.
//
// For previews: add ?vignette=hello (or slate, lens, tape, dolly) to the
// address to see one right away and every few seconds; ?vignette=all plays
// them in turn; ?vignette=off turns the easter egg off on that screen.
//
// This is decoration: any error simply switches it off and the board carries on.
(function () {
  'use strict';

  var S = 0.9;             // size of the little guy (1 = about 65% of the sign's height)

  var NS = 'http://www.w3.org/2000/svg';
  var header, logo, back, front, backStage, frontStage, occ, actor, E = {};
  var SW = 584, F = 363;   // sign width and ground (level with the logo's bottom), in sign pixels
  var running = null, raf = 0, dead = false, curLayer = null, bag = [], last = null;

  function die(e) {
    dead = true;
    try { if (raf) cancelAnimationFrame(raf); } catch (x) {}
    try { if (back) back.parentNode.removeChild(back); if (front) front.parentNode.removeChild(front); } catch (x) {}
    try { console.warn('Logo vignettes switched off:', e); } catch (x) {}
  }
  function guard(fn) {
    return function () { if (dead) return; try { return fn.apply(this, arguments); } catch (e) { die(e); } };
  }

  // ── DRAWING ──────────────────────────────────────────────────────────────────
  // Everything is drawn in the sign's own pixels: the sign is 584 × 360, its
  // top-left corner is (0,0). The little guy is drawn with his feet at (0,0).
  var GUY =
    '<g data-k="tape" style="display:none">' +
      '<line data-k="tapeLine" class="ln thin"/>' +
      '<path data-k="hook" class="ln thin" d="M0 -7 V5 H-6"/>' +
    '</g>' +
    '<g data-k="dollyBase" style="display:none">' +
      '<rect class="fl" x="-64" y="-24" width="134" height="12" rx="4"/>' +
      '<g data-k="wheel1"><circle class="fl" r="9"/><path class="ln thin" d="M-5 0 H5"/></g>' +
      '<g data-k="wheel2"><circle class="fl" r="9"/><path class="ln thin" d="M-5 0 H5"/></g>' +
    '</g>' +
    '<g data-k="root">' +
      '<g data-k="legL"><path data-k="footL" class="ln" d="M0 0 V50 h-9"/></g>' +
      '<g data-k="legR"><path data-k="footR" class="ln" d="M0 0 V50 h9"/></g>' +
      '<g data-k="body">' +
        '<rect class="fl" x="-27" y="-112" width="54" height="60" rx="17"/>' +
        '<g data-k="armL"><path data-k="armLp" class="ln" d="M0 0 V40"/><circle data-k="handL" class="ink" cx="0" cy="42" r="6.5"/>' +
          '<g data-k="holdL"></g></g>' +
        '<g data-k="head">' +
          '<circle class="fl" cx="0" cy="-40" r="38"/>' +
          '<circle class="blush" cx="-23" cy="-19" r="5"/><circle class="blush" cx="23" cy="-19" r="5"/>' +
          '<g data-k="eyes">' +
            '<g data-k="eyeL"><ellipse class="ink" rx="4.5" ry="6.5"/></g>' +
            '<g data-k="eyeR"><ellipse class="ink" rx="4.5" ry="6.5"/></g>' +
          '</g>' +
          '<path data-k="smile" class="ln thin" d="M-7 -15 Q0 -8 7 -15"/>' +
          '<ellipse data-k="ooh" class="ink" cx="0" cy="-13" rx="4" ry="5" style="display:none"/>' +
          '<g data-k="puff" style="display:none">' +
            '<circle data-k="puff1" class="fl thin" r="5"/><circle data-k="puff2" class="fl thin" r="4"/><circle data-k="puff3" class="fl thin" r="3"/>' +
          '</g>' +
          '<path class="red" d="M-38 -45 A38 38 0 0 1 38 -45 Z"/>' +
          '<rect class="red" x="-41" y="-51" width="82" height="13" rx="6.5"/>' +
          '<circle class="red" cx="0" cy="-87" r="7"/>' +
        '</g>' +
        '<g data-k="armR"><path data-k="armRp" class="ln" d="M0 0 V40"/><circle data-k="handR" class="ink" cx="0" cy="42" r="6.5"/>' +
          '<g data-k="holdR">' +
            // clapperboard, held from below
            '<g data-k="slate" style="display:none">' +
              '<rect class="fl" x="-30" y="-44" width="60" height="40" rx="3"/>' +
              '<path class="ln thin" d="M-21 -30 H21 M-21 -18 H21"/>' +
              '<g data-k="clap">' +
                '<rect class="fl" x="0" y="-11" width="60" height="11" rx="2"/>' +
                '<path class="ink" d="M9 -11 h8 l-6 11 h-8 z M27 -11 h8 l-6 11 h-8 z M45 -11 h8 l-6 11 h-8 z"/>' +
              '</g>' +
            '</g>' +
            // lens, seen from the front
            '<g data-k="lens" style="display:none">' +
              '<circle class="fl" cx="0" cy="-26" r="21"/>' +
              '<circle class="ln thin" cx="0" cy="-26" r="14"/>' +
              '<path class="ln thin" d="M-9 -32 A10 10 0 0 1 -2 -38"/>' +
              '<g data-k="bigEye" style="display:none"><ellipse class="ink" rx="7" ry="10"/></g>' +
              '<path data-k="sparkle" class="ink" d="M26 -54 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" style="display:none"/>' +
            '</g>' +
            // tape measure
            '<g data-k="tcase" style="display:none">' +
              '<rect class="red" x="-14" y="-15" width="28" height="26" rx="6"/>' +
              '<circle class="ln thin" cx="0" cy="-2" r="6"/>' +
            '</g>' +
          '</g>' +
        '</g>' +
      '</g>' +
    '</g>' +
    '<g data-k="cam" style="display:none">' +
      '<path class="ln" d="M0 17 V128"/>' +
      '<g data-k="camSide">' +
        '<rect class="fl" x="-34" y="-6" width="9" height="11" rx="2"/>' +
        '<rect class="fl" x="-26" y="-17" width="52" height="34" rx="5"/>' +
        '<rect class="fl" x="26" y="-9" width="18" height="18" rx="2"/>' +
        '<path class="fl" d="M44 -14 h11 v28 h-11 z"/>' +
        '<circle data-k="tally1" class="tally" cx="-12" cy="-23" r="4"/>' +
      '</g>' +
      '<g data-k="camFront" style="display:none">' +
        '<rect class="fl" x="-28" y="-21" width="56" height="42" rx="6"/>' +
        '<circle class="fl" cx="0" cy="1" r="15"/><circle class="ln thin" cx="0" cy="1" r="8"/>' +
        '<circle data-k="tally2" class="tally" cx="19" cy="-13" r="3.5"/>' +
      '</g>' +
    '</g>' +
    '<g data-k="lines" style="display:none"><path class="ln thin" d="M0 -12 l12 -8 M2 0 h16 M0 12 l12 8"/></g>';

  function init() {
    header = document.querySelector('header');
    logo = document.querySelector('.logo img');
    if (!header || !logo || !window.requestAnimationFrame || !document.createElementNS) return;
    var q = (location.search.match(/[?&]vignette=([a-z]+)/) || [])[1];
    if (q === 'off') return;

    back = svg('vg vg-back');
    front = svg('vg vg-front');
    backStage = el('g', back);
    // The "stage": covers the sign and the space below it, in the page's own
    // background colour, so whatever is behind it stays hidden.
    occ = el('path', back);
    occ.setAttribute('class', 'occ');
    frontStage = el('g', front);
    header.insertBefore(back, header.firstChild);
    header.appendChild(front);

    actor = el('g', backStage);
    // Parse the drawing inside a throwaway <svg> so it lands in the SVG namespace.
    var tmp = document.createElement('div');
    tmp.innerHTML = '<svg xmlns="' + NS + '"><g>' + GUY + '</g></svg>';
    var g = tmp.firstChild.firstChild;
    while (g.firstChild) actor.appendChild(g.firstChild);
    var all = actor.querySelectorAll('[data-k]');
    for (var i = 0; i < all.length; i++) E[all[i].getAttribute('data-k')] = all[i];

    window.addEventListener('resize', guard(function () { if (running) layout(); }));

    window.oniVignettes = {
      names: NAMES.slice(),
      play: guard(function (name) { play(name); }),
      // Draw one moment of a vignette and hold it (used to film previews).
      render: guard(function (name, t) { stop(); layout(); show(true); frame(BITS[name], t); }),
      stop: guard(stop),
      playing: function () { return running; },
    };

    if (q && (BITS[q] || q === 'all')) {
      var k = 0;
      var demo = guard(function () {
        var name = q === 'all' ? NAMES[k++ % NAMES.length] : q;
        play(name);
        setTimeout(demo, (BITS[name].dur + (q === 'all' ? 2 : 8)) * 1000);
      });
      setTimeout(demo, 1500);
    }

    // The easter egg: a click on the logo plays the next bit (unless one is still playing).
    logo.parentNode.addEventListener('click', guard(function () { if (!running) play(nextName()); }));
  }

  function svg(cls) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', cls);
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    return s;
  }
  function el(tag, parent) { var e = document.createElementNS(NS, tag); parent.appendChild(e); return e; }
  function tf(e, s) { e.setAttribute('transform', s); }
  function vis(e, on) { e.style.display = on ? '' : 'none'; }
  function f1(n) { return Math.round(n * 10) / 10; }

  // Line the drawing up with the logo as it sits on this screen.
  function layout() {
    var H = header.getBoundingClientRect(), L = logo.getBoundingClientRect();
    if (!L.height) return false;
    var s = L.height / 360;
    SW = L.width / s;
    F = L.height / s + 3;                   // stand level with the bottom of the logo
    var vb = [(H.left - L.left) / s, (H.top - L.top) / s, H.width / s, H.height / s].map(f1).join(' ');
    back.setAttribute('viewBox', vb);
    front.setAttribute('viewBox', vb);
    var r = 17, w = SW - 6;
    occ.setAttribute('d', 'M3 ' + (3 + r) + ' a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + -r + ' h' + (w - 2 * r) +
      ' a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r + ' V' + f1(F + 20) + ' H3 Z');
    return true;
  }

  function show(on) {
    back.classList.toggle('on', on);
    front.classList.toggle('on', on);
  }

  // ── PLAYBACK ─────────────────────────────────────────────────────────────────
  function play(name) {
    var bit = BITS[name];
    if (!bit || document.hidden) return;
    stop();
    if (!layout()) return;
    show(true);
    var t0 = null;
    running = name;
    var step = guard(function (now) {
      if (t0 === null) t0 = now;
      var t = (now - t0) / 1000;
      if (t >= bit.dur) { stop(); return; }
      frame(bit, t);
      raf = requestAnimationFrame(step);
    });
    raf = requestAnimationFrame(step);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    running = null;
    if (back) show(false);
  }

  function frame(bit, t) {
    resetProps();
    var p = pose();
    bit.frame(t, p);
    apply(p);
  }

  // ── WHICH ONE NEXT ───────────────────────────────────────────────────────────
  // A shuffled round of all the bits; a new round starts when it runs out,
  // never with the one that just played.
  function nextName() {
    if (!bag.length) {
      bag = NAMES.slice();
      for (var i = bag.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)), x = bag[i]; bag[i] = bag[j]; bag[j] = x;
      }
      if (bag[0] === last) bag.push(bag.shift());
    }
    last = bag.shift();
    return last;
  }

  // ── POSE ─────────────────────────────────────────────────────────────────────
  function pose() {
    return { x: -9999, y: F, rot: 0, flip: 1, layer: 'back', side: false, bob: 0,
             legL: 0, legR: 0, armL: 12, armR: -12, lenL: 40, lenR: 40,
             head: 0, lookX: 0, lookY: 0, blink: 1, mouth: 'smile' };
  }

  function resetProps() {
    ['tape', 'dollyBase', 'cam', 'lines', 'puff', 'slate', 'lens', 'bigEye', 'sparkle', 'tcase'].forEach(function (k) { vis(E[k], false); });
    vis(E.camSide, true); vis(E.camFront, false);
    tf(E.cam, ''); tf(E.camSide, ''); tf(E.camFront, '');
  }

  function apply(p) {
    if (p.layer !== curLayer) {
      (p.layer === 'front' ? frontStage : backStage).appendChild(actor);
      curLayer = p.layer;
    }
    tf(E.root, 'translate(' + f1(p.x) + ' ' + f1(p.y) + ') rotate(' + f1(p.rot) + ') scale(' + p.flip * S + ' ' + S + ')');
    tf(E.legL, 'translate(-12 -56) rotate(' + f1(p.legL) + ')');
    tf(E.legR, 'translate(12 -56) rotate(' + f1(p.legR) + ')');
    E.footL.setAttribute('d', p.side ? 'M0 0 V50 h9' : 'M0 0 V50 h-9');
    tf(E.body, 'translate(0 ' + f1(p.bob) + ')');
    arm(E.armL, E.armLp, E.handL, E.holdL, -24, p.armL, p.lenL, p.holdLrot || 0);
    arm(E.armR, E.armRp, E.handR, E.holdR, 24, p.armR, p.lenR, p.holdRrot || 0);
    tf(E.head, 'translate(0 -112) rotate(' + f1(p.head) + ')');
    tf(E.eyes, 'translate(' + f1(p.lookX) + ' ' + f1(p.lookY) + ')');
    tf(E.eyeL, 'translate(-13 -28) scale(1 ' + p.blink + ')');
    tf(E.eyeR, 'translate(13 -28) scale(1 ' + p.blink + ')');
    vis(E.smile, p.mouth === 'smile');
    vis(E.ooh, p.mouth === 'o');
  }

  // Arms pivot at the shoulder; whatever the hand holds stays upright.
  function arm(g, path, hand, hold, sx, ang, len, extra) {
    tf(g, 'translate(' + sx + ' -100) rotate(' + f1(ang) + ')');
    path.setAttribute('d', 'M0 0 V' + f1(len - 3));
    hand.setAttribute('cy', f1(len));
    tf(hold, 'translate(0 ' + f1(len) + ') rotate(' + f1(-ang + extra) + ')');
  }

  // Point an arm at a spot (in the guy's own drawing units, feet at 0,0).
  function reach(p, side, tx, ty) {
    var dx = tx - side * 24, dy = ty - (-100 + p.bob);
    var ang = Math.atan2(-dx, dy) * 180 / Math.PI;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (side < 0) { p.armL = ang; p.lenL = len; } else { p.armR = ang; p.lenR = len; }
  }
  // Where a hand ends up on the stage (no lean, any facing).
  function handAt(p, side) {
    var ang = (side < 0 ? p.armL : p.armR) * Math.PI / 180, len = side < 0 ? p.lenL : p.lenR;
    var hx = side * 24 - Math.sin(ang) * len, hy = -100 + p.bob + Math.cos(ang) * len;
    return { x: p.x + p.flip * S * hx, y: p.y + S * hy };
  }

  // ── TIMING HELPERS ───────────────────────────────────────────────────────────
  var EASE = {
    lin: function (u) { return u; },
    io: function (u) { return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; },
    out: function (u) { return 1 - Math.pow(1 - u, 3); },
    in: function (u) { return u * u * u; },
    back: function (u) { var c = 1.9; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); },
  };
  // K(t, [[time, value, ease], ...]): smooth path through keyframes.
  function K(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (var i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        var a = keys[i - 1], b = keys[i];
        return a[1] + (b[1] - a[1]) * EASE[b[2] || 'io']((t - a[0]) / (b[0] - a[0]));
      }
    }
    return keys[keys.length - 1][1];
  }
  function blinks(t, at) {
    for (var i = 0; i < at.length; i++) if (Math.abs(t - at[i]) < 0.07) return 0.12;
    return 1;
  }
  function hump(t, t0, t1) { return t <= t0 || t >= t1 ? 0 : Math.sin(Math.PI * (t - t0) / (t1 - t0)); }
  // Walk from x0 to x1 between t0 and t1. face: which way he looks (defaults to where he's going).
  function walk(p, t, t0, t1, x0, x1, face) {
    var u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    p.x = x0 + (x1 - x0) * u;
    p.flip = face || (x1 > x0 ? 1 : -1);
    p.side = true;
    p.lookX = 7;
    var s = Math.sin((t - t0) * Math.PI * 2 * 2.4);
    if (face && (x1 - x0) * face < 0) s = -s;   // walking backwards
    p.legL = 26 * s; p.legR = -26 * s;
    p.armL = -16 * s; p.armR = 16 * s;
    p.bob = -3 * Math.abs(s);
  }

  // ── THE BITS ─────────────────────────────────────────────────────────────────
  var BITS = {

    // Leans out from behind the sign, ducks back, then steps out and waves.
    hello: { dur: 7.4, frame: function (t, p) {
      var hid = SW - 52, out = SW + 78;
      if (t < 2.3) {
        p.x = hid;
        p.rot = K(t, [[0.1, 0], [0.75, 24, 'back'], [1.75, 24], [2.05, 0, 'in']]);
        p.head = K(t, [[0.1, 0], [0.75, -14, 'out'], [1.75, -14], [2.05, 0]]);
        p.lookX = K(t, [[0.8, 5], [1.05, 0]]); p.lookY = K(t, [[0.8, 3], [1.05, 0]]);
        p.armR = K(t, [[0.1, -12], [0.75, -150]]); p.lenR = K(t, [[0.1, 40], [0.75, 30]]);
        p.blink = blinks(t, [1.35]);
      } else if (t < 3.2) {
        walk(p, t, 2.3, 3.2, hid, out);
      } else if (t < 5.7) {
        p.x = out;
        p.y = F - 16 * hump(t, 3.2, 3.5);
        p.armR = K(t, [[3.2, -16], [3.55, -152, 'back'], [5.25, -152], [5.6, -12]]) +
                 (t > 3.55 && t < 5.25 ? 20 * Math.sin((t - 3.55) * Math.PI * 2 * 2.2) : 0);
        p.armL = 18;
        p.head = 7 * Math.sin((t - 3.2) * Math.PI * 1.1);
        p.mouth = t > 3.45 && t < 4.3 ? 'o' : 'smile';
        p.blink = blinks(t, [4.7]);
      } else {
        walk(p, t, 5.7, 6.9, out, hid - 20);
      }
    } },

    // Puppet show over the top of the sign: a slate claps, then he peeks over the edge.
    slate: { dur: 5.3, frame: function (t, p) {
      p.x = SW * 0.55;
      if (t < 2.6) {
        // a long cartoon arm holds the slate up over the edge; he stays out of sight
        var up = 2 + (100 + 125 + 4) * S, down = up + 75;   // slate's bottom just above the sign
        p.y = K(t, [[0, down], [0.5, up, 'back'], [2.1, up], [2.5, down, 'in']]);
        p.armR = 180; p.lenR = 125; p.armL = 12;
        vis(E.slate, true);
        var open = K(t, [[0.55, 0], [1.25, 26, 'out'], [1.45, 26], [1.58, 0, 'in']]);
        tf(E.clap, 'translate(-30 -44) rotate(' + f1(-open) + ')');
        var shake = t > 1.58 && t < 2.0 ? 4 * Math.sin((t - 1.58) * 70) * (2.0 - t) / 0.42 : 0;
        p.holdRrot = K(t, [[0.5, -6], [1.0, 4], [1.5, 0]]) + shake;
        if (t > 1.58 && t < 1.95) {
          var h = handAt(p, 1);
          vis(E.lines, true);
          tf(E.lines, 'translate(' + f1(h.x + 36) + ' ' + f1(h.y - 47) + ') scale(' + f1(0.8 + (t - 1.58)) + ')');
        }
      } else {
        // only his beanie, eyes and fingertips show over the edge
        var peek = 116, gone = 215 * S + 30;
        p.y = K(t, [[2.7, gone], [3.1, peek, 'back'], [4.75, peek], [5.0, gone + 20, 'in']]);
        p.armR = -145; p.armL = 145;
        p.lookX = K(t, [[3.2, 0], [3.4, -7], [3.75, -7], [3.95, 7], [4.3, 7], [4.45, 0]]);
        p.lookY = -2;
        p.head = K(t, [[3.1, 0], [3.4, -6], [3.95, 6], [4.45, 0]]);
        p.blink = blinks(t, [4.55]);
      }
    } },

    // Prep-tech joke: walks out, huffs on a lens, polishes it on his shirt, checks it.
    lens: { dur: 9.2, frame: function (t, p) {
      var hid = SW - 55, out = SW + 95;
      if (t < 1.2) { walk(p, t, 0, 1.2, hid, out); vis(E.lens, true); p.armR = -10; return; }
      if (t > 7.9) { walk(p, t, 7.9, 9.1, out, hid - 20); vis(E.lens, true); p.armR = -10; return; }
      p.x = out;
      vis(E.lens, true);
      // where the lens's hand goes, in his own drawing units
      var pts = [[1.2, 30, -60], [1.7, 54, -150], [2.4, 54, -150], [2.8, 48, -124], [3.6, 48, -124],
                 [3.9, 10, -78], [5.0, 10, -78], [5.35, 13, -114], [6.6, 13, -114], [6.9, 54, -150], [7.6, 54, -150], [7.9, 30, -60]];
      var hx = K(t, pts.map(function (k) { return [k[0], k[1]]; }));
      var hy = K(t, pts.map(function (k) { return [k[0], k[2]]; }));
      if (t > 3.9 && t < 5.0) {   // polishing on his shirt
        var a = (t - 3.9) * Math.PI * 2 * 2.6;
        hx += 9 * Math.cos(a); hy += 6 * Math.sin(a);
      }
      reach(p, 1, hx, hy);
      p.armL = 14;
      p.lookX = t < 2.5 ? 6 : t < 3.7 ? 7 : t < 5.0 ? 2 : 0;
      p.lookY = t < 2.5 ? -5 : t < 3.7 ? -3 : t < 5.0 ? 6 : 0;
      p.head = t > 2.6 && t < 3.6 ? 8 : t > 3.9 && t < 5.0 ? 4 * Math.sin((t - 3.9) * 16) : 0;
      // huff
      p.mouth = t > 2.85 && t < 3.55 ? 'o' : 'smile';
      if (t > 2.9 && t < 3.6) {
        vis(E.puff, true);
        var u = (t - 2.9) / 0.7;
        [[E.puff1, 0], [E.puff2, 0.18], [E.puff3, 0.36]].forEach(function (c) {
          var v = Math.min(1, Math.max(0, (u - c[1]) / 0.6));
          c[0].setAttribute('cx', f1(8 + 26 * v)); c[0].setAttribute('cy', f1(-13 - 16 * v));
          c[0].style.opacity = v > 0 && v < 1 ? 1 - v : 0;
        });
      }
      // a look through it: one giant eye
      if (t > 5.35 && t < 6.6) {
        vis(E.bigEye, true);
        tf(E.bigEye, 'translate(0 -26) scale(1 ' + blinks(t, [5.9, 6.2]) + ')');
      }
      // clean!
      if (t > 6.9 && t < 7.7) {
        vis(E.sparkle, true);
        E.sparkle.style.opacity = hump(t, 6.9, 7.7);
      }
      p.bob = t > 7.0 && t < 7.6 ? -3 * hump(t, 7.0, 7.6) : 0;
      p.blink = blinks(t, [1.9, 4.6]);
    } },

    // Focus puller: hooks a tape on the sign, backs away, reads it, and the tape snaps back.
    tape: { dur: 8.6, frame: function (t, p) {
      var hid = 70, start = -78, far = -430;
      var hook = { x: -5, y: Math.min(345, F - 100 * S + 2) };
      vis(E.tcase, true);
      if (t < 0.9) { walk(p, t, 0, 0.9, hid, start); p.armR = -14; return; }
      if (t > 6.6) { walk(p, t, 6.6, 8.3, far, hid); p.armR = -14; return; }
      p.flip = 1;
      if (t < 1.6) {
        p.x = start; p.side = true; p.lookX = 7;
        reach(p, 1, K(t, [[0.9, 20], [1.4, (hook.x - start) / S]]), K(t, [[0.9, -60], [1.4, (hook.y - F) / S]]));
      } else if (t < 3.7) {
        walk(p, t, 1.6, 3.7, start, far, 1);
      } else {
        p.x = far; p.side = true;
      }
      if (t >= 1.6) {
        reach(p, 1, 46, (hook.y - F) / S);              // arm out toward the sign
        p.armL = t < 3.7 ? p.armL : 14;
      }
      if (t > 4.9) p.y = F - 34 * hump(t, 4.9, 5.4);
      if (t > 5.8) { p.armR = K(t, [[5.8, -90], [6.05, -62], [6.35, -62], [6.6, -14]]); p.lenR = 40; }
      var h = handAt(p, 1);
      // the tape: hooked on the sign until he lets go at 4.7
      var snap = K(t, [[4.7, 0], [4.95, 1, 'in']]);
      if (t >= 1.4) {
        vis(E.tape, true);
        var ex = h.x + 14 * S, ey = h.y - 2 * S;
        var hx = hook.x + (ex - hook.x) * snap, hy = hook.y + (ey - hook.y) * snap;
        E.tapeLine.setAttribute('x1', f1(hx)); E.tapeLine.setAttribute('y1', f1(hy));
        E.tapeLine.setAttribute('x2', f1(ex)); E.tapeLine.setAttribute('y2', f1(ey));
        tf(E.hook, 'translate(' + f1(hx) + ' ' + f1(hy) + ')');
      }
      if (t > 3.7 && t < 4.7) {   // reads it, nods
        p.lookY = 4; p.lookX = 7;
        p.head = 6 + 5 * Math.sin((t - 3.9) * 14) * hump(t, 3.9, 4.5);
      }
      if (t > 4.9 && t < 5.4) {   // zip!
        vis(E.lines, true);
        tf(E.lines, 'translate(' + f1(h.x + 24) + ' ' + f1(h.y) + ') scale(1.2)');
      }
      if (t > 4.9) {
        p.mouth = t < 5.8 ? 'o' : 'smile';
        p.blink = t < 5.5 ? 1.3 : blinks(t, [6.1]);
        p.armL = K(t, [[4.9, 14], [5.05, 150, 'out'], [5.5, 150], [5.8, 14]]);
        if (t > 5.8) {                            // shrug
          p.side = false; p.lookX = 0;
          p.armL = K(t, [[5.8, 14], [6.05, 70], [6.35, 70], [6.6, 14]]);
          p.bob = -5 * hump(t, 5.85, 6.45);
          p.head = 8 * hump(t, 5.85, 6.45);
        }
      }
    } },

    // Dolly shot: rolls out filming the sign, turns the camera on the room, rolls back.
    dolly: { dur: 8.6, frame: function (t, p) {
      var hid = SW - 92, out = SW + 185;
      var cx = K(t, [[0.2, hid], [2.4, out], [5.6, out], [7.9, hid]]);
      var dir = -1;                                     // camera faces the sign
      vis(E.dollyBase, true); vis(E.cam, true);
      tf(E.dollyBase, 'translate(' + f1(cx) + ' ' + f1(F - 5) + ') scale(' + dir + ' 1)');   // wheels on the ground line
      var spin = f1((cx - hid) / 9 * 180 / Math.PI);
      tf(E.wheel1, 'translate(-42 -9) rotate(' + spin + ')');
      tf(E.wheel2, 'translate(50 -9) rotate(' + spin + ')');
      // pan to the room and back: the camera squeezes to nothing, then turns
      var pan = K(t, [[2.6, 0], [3.0, 1], [5.0, 1], [5.4, 0]]);     // 0 side view, 1 facing us
      var w = Math.abs(1 - 2 * pan);
      var front = pan > 0.5;
      vis(E.camSide, !front); vis(E.camFront, front);
      tf(E.cam, 'translate(' + f1(cx + 40 * dir) + ' ' + f1(F - 158) + ') scale(' + f1(dir * Math.max(0.02, w)) + ' 1)');
      var rec = t > 3.0 && t < 5.0 && Math.floor((t - 3.0) / 0.35) % 2 === 0;
      E.tally1.style.opacity = t > 0.2 && t < 2.4 ? 1 : 0.15;
      E.tally2.style.opacity = rec ? 1 : 0.15;
      p.y = F - 29;                                     // standing on the dolly
      p.flip = dir;
      p.side = !front;
      p.x = cx + dir * K(t, [[2.6, -30], [3.0, 40], [5.0, 40], [5.4, -30]]);
      p.lookX = front ? 0 : 7;
      p.armR = front ? -30 : -60; p.armL = front ? 30 : 10; p.lenR = 34;
      if (t > 3.3 && t < 4.8) {    // leans out from behind the camera to say hi
        p.rot = -dir * K(t, [[3.3, 0], [3.6, 15, 'back'], [4.5, 15], [4.8, 0]]);
        p.head = -dir * K(t, [[3.3, 0], [3.6, 10], [4.5, 10], [4.8, 0]]);
        p.armL = K(t, [[3.5, 30], [3.7, 150, 'back'], [4.4, 150], [4.7, 30]]) +
                 (t > 3.7 && t < 4.4 ? 18 * Math.sin((t - 3.7) * 26) : 0);
        p.blink = blinks(t, [4.2]);
      }
    } },
  };
  var NAMES = ['hello', 'slate', 'lens', 'tape', 'dolly'];

  try { init(); } catch (e) { die(e); }
})();
