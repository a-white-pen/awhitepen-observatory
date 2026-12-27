/** MIND — Attention and Sleep use the same calendar weeks, with independent controls. */
(function () {
  "use strict";

  var panel = document.querySelector('[data-panel="mind"]');

  if (!panel) {
    return;
  }

  var settings = window.awhitepenMind || {};

  // status-shared.js holds everything more than one tab needs.
  var shared = window.awhitepenShared;
  var esc = shared.esc, chev = shared.chev, card = shared.card;
  var live = null, loading = false, loadedAt = 0;
  var offsets = { att: 0, sleep: 0 };
  var sleep = window.awhitepenMindSleep(panel, {
    addDays: addDays, fmt: fmt, dm: dm, dur: dur, whead: whead, weekReadout: weekReadout
  });

  var CAT = {
    work: { n: "Work", c: "var(--d-teal)" },
    eat: { n: "Eat", c: "var(--d-gold)" },
    self_care: { n: "Self-care", c: "var(--d-green)" },
    downtime: { n: "Downtime", c: "var(--d-plum)" },
    social: { n: "Social", c: "var(--d-red)" },
    transit: { n: "Transit", c: "var(--d-grey)" },
    admin: { n: "Admin", c: "var(--d-blue)" },
    other: { n: "Other", c: "var(--edge-strong)" }
  };

  // Work and admin lead the breakdown; the rest follow by time spent.
  var TOP = ["work", "admin"];

  // Minutes as "1h 05m", or "45m" under the hour — the shared rule.
  function dur(min) {
    return shared.t_dur(min * 6e4);
  }

  // Minutes from a day's midnight as a wall clock; past midnight wraps.
  function clock(min) {
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60);

    return (h % 12 || 12) + ":" + shared.t_pad(m % 60) + " " + (h < 12 ? "AM" : "PM");
  }

  function clockShort(min) {
    return clock(min).replace(":00", "");
  }

  // Day keys are bare YYYY-MM-DD; arithmetic runs in UTC on the key alone.
  function keyMs(key) {
    return Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
  }

  function addDays(key, n) {
    return new Date(keyMs(key) + n * 864e5).toISOString().slice(0, 10);
  }

  function between(a, b) {
    return Math.round((keyMs(b) - keyMs(a)) / 864e5);
  }

  function monday(key) {
    return addDays(key, -((new Date(keyMs(key)).getUTCDay() + 6) % 7));
  }

  function fmt(key, opts) {
    return new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: "UTC" }, opts)).format(new Date(keyMs(key)));
  }

  function dm(key) {
    return fmt(key, { day: "numeric", month: "short" });
  }

  function weekLabel(mon) {
    return dm(mon) + " – " + dm(addDays(mon, 6));
  }

  // Ticks every two hours, padded so nothing sits on the plot's edge.
  function range(lo, hi, pad) {
    var step = 120;
    var a = Math.floor((lo - pad) / step) * step;
    var b = Math.ceil((hi + pad) / step) * step;

    if (b - a < step) {
      b = a + step;
    }

    var ticks = [];

    for (var t = a; t <= b; t += step) {
      ticks.push(t);
    }

    return { lo: a, hi: b, ticks: ticks, y: function (v) { return (v - a) / (b - a) * 100; } };
  }

  function whead(k, l) {
    return '<div class="whead"><div><div class="whead__k">' + k + '</div><div class="whead__l">' + l + "</div></div></div>";
  }

  function weekSummary(tracked, awake, current) {
    function metric(label, value) {
      return '<div><dt class="fkey">' + label + '</dt><dd class="fval fval--sm">' + value + "</dd></div>";
    }

    var figures = metric("Tracked", dur(tracked));
    if (awake != null) {
      figures += metric("Awake", dur(awake));
      if (awake > 0 && tracked <= awake) {
        var percent = Math.round(100 * tracked / awake);
        figures += metric("Coverage", percent + '%<span class="mweek__meter" aria-hidden="true"><i style="width:' + percent + '%"></i></span>');
      }
    }
    return '<dl class="mweek__summary" aria-label="' + (current ? "Week so far" : "Week total") + '">' + figures + "</dl>";
  }

  function pan(key, offset, max, label, summary) {
    return '<div class="mweek"><span class="bpan">' +
      '<button type="button" data-mw="' + key + '" data-v="1" aria-label="Earlier week"' + (offset >= max ? " disabled" : "") + ">" + chev(-1) + "</button>" +
      '<span class="bpan__lab" aria-live="polite">' + label + "</span>" +
      '<button type="button" data-mw="' + key + '" data-v="-1" aria-label="Later week"' + (offset <= 0 ? " disabled" : "") + ">" + chev(1) + "</button></span>" +
      summary + "</div>";
  }

  // Two-hour ticks down the side of the timeline.
  function grid(r, cols, ticks) {
    var lines = r.ticks.map(function (t) {
      return '<span class="mtl__g" style="top:' + r.y(t).toFixed(2) + '%"></span>' +
        '<span class="mtl__t btick" style="top:' + r.y(t).toFixed(2) + '%">' + ticks(t) + "</span>";
    }).join("");

    return '<div class="mtl__plot">' + lines + '<div class="mtl__cols">' + cols + "</div></div>";
  }

  // Dates double as column headers for the totals below the timeline.
  function weekReadout(days, rows, label) {
    var dates = days.map(function (d) {
      var date = new Date(d.key + "T00:00:00Z");
      var weekday = date.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short" });
      var month = date.toLocaleDateString("en-GB", { timeZone: "UTC", month: "short" });

      return '<th scope="col"><span class="mtl__x' + (d.today ? " mtl__x--now" : "") + '"><b>' +
        weekday.slice(0, 2).toUpperCase() + '<span class="mtl__day-end">' + weekday.slice(2).toUpperCase() +
        "</span></b><span>" + date.getUTCDate() + '<span class="mtl__month"> ' + month + "</span></span></span></th>";
    }).join("");

    return '<table class="mtl__totals" aria-label="' + esc(label) + '"><thead><tr><td></td>' + dates +
      "</tr></thead><tbody>" + rows.map(function (row) {
        return '<tr class="mtl__row"><th scope="row">' + esc(row.label) + "</th>" + days.map(function (d) {
          var minutes = d[row.field];
          var value = minutes == null ? (d.future ? "" : "—") : dur(minutes).replace(" ", "\n");
          return "<td>" + value + "</td>";
        }).join("") + "</tr>";
      }).join("") + "</tbody></table>";
  }

  // The weekly totals double as the legend. All categories stay visible.
  function breakdown(totals) {
    var keys = Object.keys(totals).sort(function (a, b) {
      var priorityA = TOP.includes(a) ? TOP.indexOf(a) : TOP.length;
      var priorityB = TOP.includes(b) ? TOP.indexOf(b) : TOP.length;
      return priorityA - priorityB || totals[b] - totals[a];
    });

    return '<div class="mcats"><p class="tcats__k">Weekly breakdown</p><dl>' + keys.map(function (key) {
      return '<div><dt><i class="legend__sw" style="background:' + CAT[key].c + '"></i>' + CAT[key].n +
        "</dt><dd>" + dur(totals[key]) + "</dd></div>";
    }).join("") + "</dl></div>";
  }

  function timeline(daily, r) {
    var cols = daily.map(function (day) {
      var blocks = day.blocks.map(function (block) {
        var top = r.y(block.start);
        var height = Math.max(0.6, r.y(block.end) - top);
        var cat = CAT[block.category];
        return '<span class="mtl__seg" role="img" aria-label="' + cat.n + '" style="top:' + top.toFixed(2) +
          "%;height:" + height.toFixed(2) + "%;--cc:" + cat.c + '"></span>';
      }).join("");

      var marker = day.today ? '<span class="mtl__now" style="top:' + r.y(live.minute).toFixed(2) +
        '%"><i>' + clock(live.minute) + '</i></span>' : "";
      return '<div class="mtl__col' + (day.today ? " mtl__col--now" : "") + '">' + blocks + marker + "</div>";
    }).join("");

    return '<div class="mtl mtl--att">' + grid(r, cols, clockShort) +
      weekReadout(daily, [
        { label: "Tracked", field: "tracked" },
        { label: "Awake", field: "awake" }
      ], "Daily totals") + '<div class="btip" data-mtip hidden></div></div>';
  }

  // The same seven date keys drive the heading, bars and totals on each card.
  function weekFor(key) {
    var current = monday(live.today);
    var first = key === "att" ? live.first : Object.keys(live.nights).sort()[0];
    var max = Math.max(0, between(monday(first), current) / 7);
    var offset = offsets[key] = Math.max(0, Math.min(offsets[key], max));
    var mon = addDays(current, -7 * offset);
    return {
      keys: [0, 1, 2, 3, 4, 5, 6].map(function (i) { return addDays(mon, i); }),
      controls: function (summary) { return pan(key, offset, max, weekLabel(mon), summary || ""); }
    };
  }

  function attention() {
    var week = weekFor("att");
    var offset = offsets.att;
    var lo = Infinity, hi = -Infinity;
    var totals = {}, tracked = 0, awake = 0, complete = true;
    var daily = week.keys.map(function (key) {
      if (key < live.first || key > live.today) {
        return { key: key, future: true, blocks: [] };
      }

      var row = live.days[key] || {};
      var seconds = 0;
      var blocks = (row.blocks || []).filter(function (block) {
        return Object.prototype.hasOwnProperty.call(CAT, block.category) && Number.isFinite(block.start) &&
          Number.isFinite(block.end) && block.end >= block.start && Number.isFinite(block.seconds) && block.seconds > 0;
      });
      blocks.forEach(function (block) {
        // Round cumulatively so the displayed categories and days add up.
        var before = Math.round(seconds / 60);
        seconds += block.seconds;
        var category = block.category;
        totals[category] = (totals[category] || 0) + Math.round(seconds / 60) - before;
        lo = Math.min(lo, block.start);
        hi = Math.max(hi, block.end);
      });
      var minutes = Math.round(seconds / 60);
      tracked += minutes;
      complete = complete && Number.isFinite(row.awake);
      awake += row.awake || 0;
      return { key: key, today: key === live.today, blocks: blocks, tracked: minutes, awake: row.awake };
    });

    var head = whead("ATTENTION", "Where the day went") +
      week.controls(weekSummary(tracked, complete ? awake : null, offset === 0));
    var content = '<p class="hint">No sessions logged this week.</p>';
    if (lo !== Infinity) {
      if (offset === 0) {
        hi = Math.max(hi, live.minute);
        lo = Math.min(lo, live.minute);
      }
      content = timeline(daily, range(lo, hi, 30)) + breakdown(totals);
    }
    return card(head + content);
  }

  function render() {
    var sleepCard = live.nights && Object.keys(live.nights).length ? sleep.card(live, weekFor("sleep")) : "";
    panel.innerHTML = attention() + sleepCard + shared.panelFoot("All times in", null, live.timezone);
    shared.clearSkeleton(panel);
    sleep.draw();
  }

  function showCategory(event) {
    var tip = panel.querySelector("[data-mtip]");
    if (!tip) return;
    var block = event.target.closest(".mtl__seg");
    tip.hidden = !block;
    if (!block) return;

    tip.textContent = block.getAttribute("aria-label");
    var bounds = tip.parentElement.getBoundingClientRect();
    var rect = block.getBoundingClientRect();
    var left = rect.right + 8;
    if (left + tip.offsetWidth > bounds.right) left = rect.left - tip.offsetWidth - 8;
    tip.style.left = Math.max(0, left - bounds.left) + "px";
    tip.style.top = Math.max(0, rect.top + rect.height / 2 - bounds.top - tip.offsetHeight / 2) + "px";
  }

  panel.addEventListener("mouseover", showCategory);
  panel.addEventListener("mouseleave", showCategory);
  panel.addEventListener("click", function (event) {
    var button = event.target.closest("[data-mw]");
    if (!button) return showCategory(event);
    var key = button.dataset.mw;
    offsets[key] += Number(button.dataset.v);
    button.closest(".card").outerHTML = key === "att" ? attention() : sleep.card(live, weekFor("sleep"));
    if (key === "sleep") sleep.draw();
    var selector = '[data-mw="' + key + '"]';
    var next = panel.querySelector(selector + '[data-v="' + button.dataset.v + '"]');
    (next.disabled ? panel.querySelector(selector + ":enabled") : next).focus({ preventScroll: true });
  });

  function load() {
    if (live) {
      window.requestAnimationFrame(sleep.draw);
      if (Math.floor(Date.now() / 60000) === Math.floor(loadedAt / 60000)) return;
    }
    if (loading) return;
    loading = true;
    fetch(settings.url, { credentials: "omit", cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      })
      .then(function (json) {
        if (!json.data || !json.data.days || !json.data.first || !json.data.today) throw new Error("502");
        live = json.data;
        render();
        loadedAt = Date.now();
      })
      .catch(function (error) {
        if (loadedAt) return;
        live = null;
        shared.clearSkeleton(panel);
        shared.showFailure(panel, shared.failureKind(error), settings.label, load);
      })
      .finally(function () { loading = false; });
  }

  document.querySelector('.tabs [data-tab="mind"]').addEventListener("click", load);
  window.addEventListener("hashchange", function () {
    if (location.hash.toLowerCase() === "#mind") load();
  });
  if (!panel.hidden || location.hash.toLowerCase() === "#mind") load();
})();
