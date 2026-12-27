/** Weekly Sleep chart. MIND supplies the same week and date helpers as Attention. */
window.awhitepenMindSleep = function (panel, helpers) {
  "use strict";

  var shared = window.awhitepenShared;
  var t_pad = shared.t_pad, t_v = shared.t_v;
  var addDays = helpers.addDays, fmt = helpers.fmt, dmy = helpers.dm, dur = helpers.dur;
  var days = [], tz;

  var REF_MIN = { rem: [90, 120], deep: [60, 120] };
  var REF_PCT = { rem: [20, 25], deep: [13, 23] };

  // Oura's five-minute stage codes, in the order the legend lists them.
  var CODE = { "1": "deep", "2": "light", "3": "rem", "4": "awake" };
  var STAGES = ["deep", "light", "rem", "awake"];
  var NAME = { deep: "Deep", light: "Light", rem: "REM", awake: "Awake" };

  // "24 to 25 Sept 2026", or the month when it changes, or the year when that does.
  function nightRange(key) {
    var prev = addDays(key, -1);
    var year = fmt(key, { year: "numeric" });

    if (fmt(prev, { year: "numeric" }) !== year) {
      return fmt(prev, { day: "numeric", month: "short", year: "numeric" }) + " to " + dmy(key) + " " + year;
    }

    if (prev.slice(5, 7) !== key.slice(5, 7)) {
      return dmy(prev) + " to " + dmy(key) + " " + year;
    }

    return fmt(prev, { day: "numeric" }) + " to " + dmy(key) + " " + year;
  }

  // Minutes a zone is ahead of UTC at a given instant.
  function zoneOffset(tz, at) {
    var parts = {};

    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    }).formatToParts(at).forEach(function (part) {
      parts[part.type] = part.value;
    });

    var wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);

    return Math.round((wall - at.getTime()) / 6e4);
  }

  // A wall-clock hour on one of B's days, as an instant.
  function atLocal(dayKey, tz, hour) {
    var guess = new Date(dayKey + "T00:00:00Z").getTime() + hour * 36e5;

    return new Date(guess - zoneOffset(tz, new Date(guess)) * 6e4);
  }

  // Every clock position is minutes after noon on the day before waking, so a
  // night reads as one unbroken span and a mean bedtime cannot wrap at midnight.
  function mins(n, t) {
    return (t - n.origin) / 6e4;
  }

  function clock(m, tick) {
    var t = ((Math.round(m) + 720) % 1440 + 1440) % 1440;
    var h = Math.floor(t / 60);
    var s = (h % 12 || 12) + ":" + t_pad(t % 60) + " " + (h >= 12 ? "PM" : "AM");

    return tick ? s.replace(":00", "") : s;
  }

  function plural(n, one, many) {
    return n + " " + (n === 1 ? one : many);
  }

  /* ---------- judging a reading ---------- */

  // One of three states, the same everywhere a reading is judged.
  function judge(v, r) {
    if (v == null) {
      return null;
    }

    return v < r[0] ? "below" : v > r[1] ? "above" : "in";
  }

  // Table values. In range stays plain so the exceptions stand out; the arrow
  // and a screen-reader word carry the state alongside the colour.
  function mark(text, state, cls) {
    var arrow = state === "below" ? "↓" : state === "above" ? "↑" : "";

    return '<span class="mv' + (cls ? " " + cls : "") + (state && state !== "in" ? " mst--" + state : "") + '">' +
      (arrow ? '<i class="mmk" aria-hidden="true">' + arrow + "</i>" : "") + text +
      (state && state !== "in" ? '<span class="msr"> ' + state + " range</span>" : "") + "</span>";
  }

  /* ---------- parse ---------- */

  function sum(list, key) {
    var got = list.filter(function (p) { return p[key] != null; });

    return got.length ? got.reduce(function (a, p) { return a + p[key]; }, 0) : null;
  }

  // Count the same five-minute slots as the orange chart segments. The
  // device's separate awake total covers a different interval.
  function awakeBlocks(parts) {
    var minutes = 0;
    for (var i = 0; i < parts.length; i++) {
      var phases = parts[i].phases;
      if (!phases || !/^[1-4]+$/.test(phases)) return null;
      for (var j = 0; j < phases.length; j++) {
        if (CODE[phases[j]] === "awake") minutes += 5;
      }
    }
    return minutes;
  }

  // An extra doze in bed counts toward total sleep without changing the
  // start and end of the main sleep. Daytime naps stay separate.
  function night(row, key) {
    if (!row) return null;
    function period(item) {
      return Object.assign({}, item, { from: new Date(item.from), to: new Date(item.to) });
    }
    var main = row.main && period(row.main);
    var dozes = row.dozes.map(period);
    var parts = (main ? [main] : []).concat(dozes).sort(function (a, b) { return a.from - b.from; });
    return {
      origin: atLocal(addDays(key, -1), tz, 12),
      bedFrom: row.bed && new Date(row.bed.from),
      bedTo: row.bed && new Date(row.bed.to),
      parts: parts,
      ring: parts.length ? {
        from: main ? main.from : parts[0].from,
        to: main ? main.to : parts[parts.length - 1].to,
        min: sum(parts, "min"),
        deep: sum(parts, "deep"),
        light: sum(parts, "light"),
        rem: sum(parts, "rem"),
        awake: awakeBlocks(parts),
        dozes: dozes.length,
        dozeMin: sum(dozes, "min")
      } : null,
      naps: row.naps.map(period)
    };
  }

  function mean(vals) {
    var got = vals.filter(function (v) {
      return v != null && isFinite(v);
    });

    return got.length
      ? { v: got.reduce(function (a, b) { return a + b; }, 0) / got.length, n: got.length }
      : { v: null, n: 0 };
  }

  function stats(days) {
    var list = days.map(function (d) { return d.n; }).filter(Boolean);
    var bed = list.filter(function (n) { return n.bedFrom && n.bedTo; });
    var ring = list.filter(function (n) { return n.ring; });
    var pick = function (arr, fn) { return mean(arr.map(fn)); };
    var naps = [];

    list.forEach(function (n) {
      naps = naps.concat(n.naps);
    });

    var r = {
      n: ring.length,
      min: pick(ring, function (n) { return n.ring.min; }),
      from: pick(ring, function (n) { return mins(n, n.ring.from); }),
      to: pick(ring, function (n) { return mins(n, n.ring.to); })
    };

    return {
      bed: {
        n: bed.length,
        min: pick(bed, function (n) { return (n.bedTo - n.bedFrom) / 6e4; }),
        from: pick(bed, function (n) { return mins(n, n.bedFrom); }),
        to: pick(bed, function (n) { return mins(n, n.bedTo); })
      },
      ring: r,
      naps: { n: naps.length, min: napMinutes(naps) }
    };
  }

  function pctOf(n, k) {
    return n && n.ring && n.ring[k] != null && n.ring.min ? n.ring[k] / n.ring.min * 100 : null;
  }

  function leadRead(label, avg, source, extra) {
    var count = avg.n ? plural(avg.n, "night", "nights") : "No data";
    return '<div><p class="bread__k">' + label + '</p>' +
      '<p class="fval">' + (avg.v == null ? "—" : dur(avg.v)) + "</p>" +
      '<p class="bread__n">' + source + " · " + count + "</p>" +
      (extra || "") + "</div>";
  }

  // Keep each guide attached to its own label even when the weekly
  // averages change order or the ring has no readings.
  function averageTimes(st) {
    return [
      { label: "In bed", kind: "bed", value: st.bed.from.v },
      { label: "Fell asleep", kind: "sleep", value: st.ring.from.v },
      { label: "Woke up", kind: "sleep", value: st.ring.to.v },
      { label: "Out of bed", kind: "bed", value: st.bed.to.v }
    ];
  }

  function timeRead(item) {
    return '<div><p class="fkey"><i class="mline mline--' + item.kind + '"></i>' + item.label + "</p>" +
      '<p class="fval fval--sm">' + (item.value == null ? '<span class="flq">—</span>' : clock(item.value)) + "</p></div>";
  }

  function averages(st) {
    var naps = st.naps.n ? '<p class="bread__n">' + plural(st.naps.n, "daytime nap", "daytime naps") +
      " · " + dur(st.naps.min) + " total</p>" : "";

    return '<p class="favgl__k">Average night</p>' +
      '<div class="bsplit">' +
        leadRead("Asleep", st.ring.min, "Oura", naps) +
        leadRead("In bed", st.bed.min, "Self-reported") +
      "</div>" +
      '<div class="fquiet mtimes">' +
        averageTimes(st).map(timeRead).join("") +
      "</div>";
  }

  function legend() {
    return '<div class="legend">' +
      '<span class="legend__i"><span class="legend__sw legend__sw--bed"></span>in bed</span>' +
      STAGES.map(function (k) {
        return '<span class="legend__i"><span class="legend__sw msw--' + k + '"></span>' + (k === "rem" ? "REM" : k) + "</span>";
      }).join("") +
      '<span class="legend__i legend__i--right">Nights shown by wake-up date</span></div>';
  }

  function napMinutes(naps) {
    return naps.reduce(function (sum, p) { return sum + (p.min || 0); }, 0);
  }

  function nightReadout(days, hasNaps) {
    var rows = [{ label: "Asleep", field: "asleep" }, { label: "In bed", field: "bed" }];

    if (hasNaps) {
      rows.push({ label: "Naps", field: "naps" });
    }

    return helpers.weekReadout(days.map(function (d) {
      var n = d.n;
      return {
        key: d.ds, today: d.today, future: d.future,
        asleep: n && n.ring ? n.ring.min : null,
        bed: n && n.bedFrom && n.bedTo ? (n.bedTo - n.bedFrom) / 6e4 : null,
        naps: n && n.naps.length ? napMinutes(n.naps) : null
      };
    }), rows, hasNaps ? "Nightly totals and daytime naps" : "Nightly totals");
  }

  function sleepCard(payload, week) {
    tz = payload.timezone;
    days = week.keys.map(function (key) {
      return { ds: key, n: night(payload.nights[key], key), today: key === payload.today, future: key > payload.today };
    });
    var st = stats(days);
    return '<div class="card" data-mcard>' + helpers.whead("SLEEP", "Time in bed vs. actual sleep") +
      week.controls() +
      averages(st) +
      '<div class="mtl mpane" data-msplot><div class="bscroll" data-scroll></div>' +
        nightReadout(days, st.naps.n > 0) +
        '<div class="btip" data-mstip hidden></div></div>' +
      legend() +
      '<p class="tnote">Orange shows awake time in five-minute blocks during recorded sleep. Daytime naps are separate. Hover or tap a night for details.</p>' +
      "</div>";
  }

  /* ---------- the chart ---------- */

  // One ring period drawn as an inner bar, coloured by its five-minute stages.
  function inner(p, n, i, k, Y, cx, iw) {
    var r1 = Y(mins(n, p.from));
    var r2 = Y(mins(n, p.to));
    var x0 = (cx - iw / 2).toFixed(1);
    var h = Math.max(2, r2 - r1);
    var id = "mclip" + i + "-" + k;
    var out = '<clipPath id="' + id + '"><rect x="' + x0 + '" y="' + r1.toFixed(1) + '" width="' + iw.toFixed(1) + '" height="' + h.toFixed(1) +
      '" rx="' + Math.min(4, iw / 2, h / 2).toFixed(1) + '"/></clipPath><g clip-path="url(#' + id + ')">';
    var ph = p.phases;

    if (!ph) {
      out += '<rect class="msl msl--unknown" x="' + x0 + '" y="' + r1.toFixed(1) + '" width="' + iw.toFixed(1) + '" height="' + h.toFixed(1) + '"/>';
    } else {
      // Runs of one stage drawn as one block; the slots share the bar evenly so
      // the hypnogram always fills the period exactly.
      var slot = h / ph.length;
      var a = 0;

      while (a < ph.length) {
        var b = a;

        while (b < ph.length && ph.charAt(b) === ph.charAt(a)) {
          b++;
        }

        out += '<rect class="msl msl--' + (CODE[ph.charAt(a)] || "unknown") + '" x="' + x0 + '" y="' + (r1 + a * slot).toFixed(2) +
          '" width="' + iw.toFixed(1) + '" height="' + ((b - a) * slot + 0.4).toFixed(2) + '"/>';
        a = b;
      }
    }

    return out + "</g>";
  }

  function plot(w, padL, padR) {
    var st = stats(days);
    var narrow = w < 560;
    var padT = 10;
    var ph = narrow ? 270 : 320;
    var h = padT + ph + 6;
    var lo = Infinity;
    var hi = -Infinity;

    days.forEach(function (d) {
      var n = d.n;

      if (!n) {
        return;
      }

      var times = [n.bedFrom, n.bedTo];

      n.parts.forEach(function (p) {
        times.push(p.from, p.to);
      });

      times.forEach(function (t) {
        if (t) {
          lo = Math.min(lo, mins(n, t));
          hi = Math.max(hi, mins(n, t));
        }
      });
    });

    // Two-hour gridlines with room above the earliest bar for its label. An empty
    // week falls back to 10 PM - 10 AM.
    if (!isFinite(lo)) {
      lo = 600;
      hi = 1320;
    }

    lo = Math.floor((lo - 25) / 120) * 120;
    hi = Math.ceil((hi + 10) / 120) * 120;

    if (hi - lo < 600) {
      hi = lo + 600;
    }

    var Y = function (m) { return padT + (m - lo) / (hi - lo) * ph; };
    var right = w - padR;
    var ppd = (right - padL) / 7;
    var X = function (i) { return padL + i * ppd + ppd / 2; };
    var tw = Math.min(56, ppd * (narrow ? 0.76 : 0.68));
    var iw = Math.max(2, tw - (narrow ? 4 : 8));

    var s = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="Sleep, ' +
      dmy(days[0].ds) + " to " + dmy(days[6].ds) + '. Each outer bar is a night in bed; the inner bars are time asleep, by stage. Daily totals follow the chart.">';

    days.forEach(function (d, i) {
      if (d.today) {
        s += '<rect class="mtoday" x="' + (padL + i * ppd).toFixed(1) + '" y="' + padT + '" width="' + ppd.toFixed(1) +
          '" height="' + ph + '" rx="8"/>';
      }
    });

    for (var g = lo; g <= hi; g += 120) {
      s += '<line class="bgl" x1="' + padL + '" x2="' + right + '" y1="' + Y(g).toFixed(1) + '" y2="' + Y(g).toFixed(1) + '"/>' +
        '<text class="btick" x="' + (padL - 8) + '" y="' + (Y(g) + 3.5).toFixed(1) + '" text-anchor="end">' + clock(g, true) + "</text>";
    }

    // Keep the lines at the exact times. Fan out only their end labels.
    var lines = averageTimes(st).filter(function (item) {
      return item.value != null;
    }).sort(function (a, b) { return a.value - b.value; });
    var stacked = padR < 120;
    var bubbleH = stacked ? 34 : 24;
    var bubbleW = padR - (stacked ? 12 : 18);
    var bx = w - bubbleW - 1;
    var gap = bubbleH + 4;
    var edge = bubbleH / 2 + 1;
    var last = edge - gap;
    lines.forEach(function (item, i) {
      var y = Y(item.value);
      var next = lines[i + 1];
      var shift = next ? Math.max(0, gap - (Y(next.value) - y)) / 2 : 0;
      last = Math.min(h - edge - gap * (lines.length - i - 1), Math.max(last + gap, y - shift));

      var center = bx + bubbleW / 2;
      var labelX = stacked ? center : bx + 10;
      var timeX = stacked ? center : bx + bubbleW - 10;
      s += '<g class="mavg mavg--' + item.kind + '">' +
        '<line class="mavg__guide" x1="' + padL + '" x2="' + right + '" y1="' + y + '" y2="' + y + '"/>' +
        '<path class="mavg__link" d="M' + right + " " + y + " L" + (bx - 3) + " " + last + " H" + bx + '"/>' +
        '<rect x="' + bx + '" y="' + (last - bubbleH / 2) + '" width="' + bubbleW + '" height="' + bubbleH + '" rx="12"/>' +
        '<text x="' + labelX + '" y="' + (last + (stacked ? -3 : 4)) + '" text-anchor="' + (stacked ? "middle" : "start") + '">' + item.label + '</text>' +
        '<text class="mavg__time" x="' + timeX + '" y="' + (last + (stacked ? 10 : 4)) + '" text-anchor="' + (stacked ? "middle" : "end") + '">' + clock(item.value) + "</text></g>";
    });

    days.forEach(function (d, i) {
      var n = d.n;
      var cx = X(i);

      if (n && n.bedFrom) {
        var y1 = Y(mins(n, n.bedFrom));
        var y2 = Y(mins(n, n.bedTo));

        s += '<rect class="mbed" data-mtop="' + i + '" x="' + (cx - tw / 2).toFixed(1) + '" y="' + y1.toFixed(1) +
          '" width="' + tw.toFixed(1) + '" height="' + Math.max(2, y2 - y1).toFixed(1) + '" rx="' + Math.min(8, tw / 2).toFixed(1) + '"/>';
      }

      // The main sleep and any dozes in bed, each its own block, so the gaps
      // between them show as time in bed.
      if (n) {
        n.parts.forEach(function (p, k) {
          s += inner(p, n, i, k, Y, cx, iw);
        });
      }

      if (n) {
        s += '<rect class="mhit" data-mi="' + i + '" x="' + (padL + i * ppd).toFixed(1) + '" y="' + padT + '" width="' + ppd.toFixed(1) +
          '" height="' + ph + '"/>';
      }
    });

    return s + "</svg>";
  }

  /* ---------- tooltip ---------- */

  function tipMetric(label, source, value, times) {
    return '<div><p class="msleep__label">' + label + ' <span>· ' + source + '</span></p>' +
      '<p class="btip__w">' + value + '</p><p class="msleep__times">' + times + "</p></div>";
  }

  function tipStages(n) {
    var outside = {};
    function reading(text, value, range) {
      var state = range ? judge(value, range) : null;
      if (state && state !== "in") outside[state] = true;
      return mark(text, state);
    }

    var rows = STAGES.filter(function (key) { return key !== "awake"; }).map(function (key) {
      var minutes = n.ring[key];
      var share = pctOf(n, key);
      var time = minutes == null ? "—" : reading(dur(minutes), Math.round(minutes), REF_MIN[key]);
      var percent = share == null ? "—" : reading(Math.round(share) + "%", Math.round(share), REF_PCT[key]);
      return '<tr><th scope="row"><i class="msw--' + key + '"></i>' + NAME[key] +
        "</th><td>" + time + "</td><td>" + percent + "</td></tr>";
    }).join("");

    var key = (outside.below ? '<span><i class="mmk mst--below">↓</i>Below typical range</span>' : "") +
      (outside.above ? '<span><i class="mmk mst--above">↑</i>Above typical range</span>' : "");

    return '<table class="msleep__stages"><thead><tr><th>Stage</th><th>Time</th><th>% of time asleep</th></tr></thead>' +
      "<tbody>" + rows + '</tbody><tfoot><tr><th scope="row"><i class="msw--awake"></i>Awake</th><td>' +
      (n.ring.awake == null ? "—" : dur(n.ring.awake)) + '</td><td aria-label="Awake time does not count toward time asleep">—</td></tr></tfoot></table>' +
      (key ? '<p class="msleep__key">' + key + "</p>" : "");
  }

  function tipBody(n, ds) {
    function span(from, to) {
      return t_v(from, tz) + " – " + t_v(to, tz);
    }

    var out = '<p class="btip__d">' + nightRange(ds) + '</p><div class="msleep__metrics">';
    var ring = n.ring;
    out += tipMetric("Asleep", "Oura", ring ? dur(ring.min) : "—",
      ring ? span(ring.from, ring.to) : "No ring data");
    out += tipMetric("In bed", "self-reported", n.bedFrom ? dur((n.bedTo - n.bedFrom) / 6e4) : "—",
      n.bedFrom ? span(n.bedFrom, n.bedTo) : "Not recorded") + "</div>";

    if (ring) {
      if (ring.dozes) {
        out += '<p class="btip__x">Sleep includes ' + dur(ring.dozeMin || 0) + " of short dozes in bed.</p>";
      }
      out += tipStages(n);
    }

    if (n.naps.length) {
      out += '<div class="msleep__naps"><b>' + plural(n.naps.length, "daytime nap", "daytime naps") + " · " + dur(napMinutes(n.naps)) + " asleep</b>" +
        n.naps.map(function (nap) {
          return "<p>" + span(nap.from, nap.to) + (n.naps.length > 1 ? " · " + dur(nap.min) : "") + "</p>";
        }).join("") + "</div>";
    }
    return out;
  }

  function hideTip() {
    var tip = panel.querySelector("[data-mstip]");

    if (tip) {
      tip.setAttribute("hidden", "");
    }
  }

  function showTip(i) {
    var pane = panel.querySelector("[data-msplot]");
    var tip = pane && pane.querySelector("[data-mstip]");
    var d = days[i];

    if (!tip || !d || !d.n) {
      hideTip();
      return;
    }

    if (tip.hidden || tip.dataset.night !== d.ds) {
      tip.innerHTML = tipBody(d.n, d.ds);
      tip.dataset.night = d.ds;
    }
    tip.removeAttribute("hidden");

    var anchor = pane.querySelector('[data-mtop="' + i + '"]') || pane.querySelector('[data-mi="' + i + '"]');
    var pb = pane.getBoundingClientRect();
    var ab = anchor.getBoundingClientRect();
    var tw = tip.offsetWidth;
    var th = tip.offsetHeight;
    var left = ab.right - pb.left + 10;
    if (left + tw > pb.width) {
      left = ab.left - pb.left - tw - 10;
    }

    var top = ab.top - pb.top + (ab.height - th) / 2;
    var minTop = Math.max(0, 8 - pb.top);
    var maxTop = Math.min(pb.height, window.innerHeight - pb.top - 8) - th;
    tip.style.left = Math.max(0, Math.min(pb.width - tw, left)) + "px";
    tip.style.top = Math.max(minTop, Math.min(maxTop, top)) + "px";
  }

  /* ---------- drawing and stepping ---------- */

  function drawPlot() {
    var pane = panel.querySelector("[data-msplot]");

    if (!pane || !days.length) {
      return;
    }

    var scroll = pane.querySelector("[data-scroll]");
    var width = scroll.getBoundingClientRect().width;
    if (width) {
      hideTip();
      var style = getComputedStyle(pane);
      scroll.innerHTML = plot(width, parseFloat(style.getPropertyValue("--mtl-y")), parseFloat(style.getPropertyValue("--avg-width")));
    }
  }

  panel.addEventListener("click", function (event) {
    // A tap on a phone has no hover, so it opens the same tooltip.
    var hit = event.target.closest("[data-mi]");

    if (hit) {
      showTip(+hit.getAttribute("data-mi"));
    }
  });

  document.addEventListener("pointerdown", function (event) {
    if (!event.target.closest("[data-mi]")) {
      hideTip();
    }
  });

  panel.addEventListener("mousemove", function (event) {
    if (!event.target.closest) {
      return;
    }

    var hit = event.target.closest("[data-mi]");

    if (hit) {
      showTip(+hit.getAttribute("data-mi"));
    } else if (event.target.closest("[data-msplot]")) {
      hideTip();
    }
  });

  panel.addEventListener("mouseleave", function (event) {
    if (event.target.closest && event.target.closest("[data-msplot]")) {
      hideTip();
    }
  }, true);

  var resizeTimer;

  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (days.length && !panel.hidden) {
        drawPlot();
      }
    }, 150);
  });

  return { card: sleepCard, draw: drawPlot };
};
