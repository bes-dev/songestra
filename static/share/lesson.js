// Runs in an offline, single-file document. Shared clock functions are inlined at export.
async function launchLesson() {
  const el = (id) => document.getElementById(id);
  const bytes = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
  const object = (s, type) => {
    const parts = [];
    for (let i = 0; i < s.length; i += 262144)
      parts.push(bytes(s.slice(i, i + 262144)));
    return URL.createObjectURL(new Blob(parts, { type }));
  };
  const data = JSON.parse(el("data").textContent),
    assets = JSON.parse(el("assets").textContent);
  const film = el("film"),
    position = el("seek"),
    source = el("source"),
    tracks = el("tracks"),
    head = el("head"),
    sheet = el("sheet"),
    play = el("play");
  const js = object(assets.js, "application/javascript");
  el("credits").textContent = assets.credits;
  await new Promise((ok, fail) => {
    const script = document.createElement("script");
    script.onload = ok;
    script.onerror = fail;
    script.src = js;
    document.head.append(script);
  });
  const a = window.alphaTab,
    settings = new a.Settings();
  settings.core.scriptFile = js;
  settings.core.smuflFontSources = new Map([
    [2, object(assets.font, "font/woff2")],
  ]);
  settings.core.useWorkers = false;
  settings.core.enableLazyLoading = false;
  settings.display.staveProfile = a.StaveProfile.Tab;
  settings.player.playerMode = a.PlayerMode.EnabledSynthesizer;
  settings.player.outputMode = a.PlayerOutputMode.WebAudioScriptProcessor;
  settings.player.bufferTimeInMilliseconds = 2100;
  settings.player.soundFont = object(assets.sf, "application/octet-stream");
  settings.player.scrollMode = a.ScrollMode.Off;
  settings.player.enableElementHighlighting = false;
  const api = new a.AlphaTabApi(el("score"), settings);
  const gp = bytes(data.gp),
    score = a.importer.ScoreLoader.loadScoreFromBytes(gp, settings);
  const times = data.times;
  document.title = el("song").textContent = score.title || "Guitar study";
  score.tracks.forEach((t, i) =>
    tracks.add(new Option(t.name || "Part " + (i + 1), i)),
  );
  tracks.value = data.track;
  const display = el("display");
  let preferred = data.notation;
  const setView = () =>
    configureNotation(
      api,
      display,
      score.tracks[+tracks.value].staves[0],
      preferred,
    );
  display.onchange = () => {
    preferred = display.value;
    setView();
    api.render();
  };
  setView();
  let clock,
    starts = [],
    tick = 0,
    running = false,
    original = false,
    frame = 0,
    last,
    cancelCount;
  const movie = el("movie").textContent;
  if (movie) {
    film.src = object(movie, "video/mp4");
    film.hidden = false;
    source.hidden = false;
    original = true;
    film.onerror = () => {
      original = false;
      film.hidden = source.hidden = true;
      stop();
      el("status").textContent =
        "Video unavailable. Synth playback is available.";
    };
  }
  const range = () => api.playbackRange;
  function draw(t, force = false) {
    if (!clock) return;
    tick = Math.min(clock.end, Math.max(0, t));
    const record = clock.bar(tick),
      index = record.masterBar.index;
    position.value = (10000 * tick) / clock.end;
    el("bar").textContent =
      "Bar " + (index + 1) + " / " + score.masterBars.length;
    const beats =
      score.tracks[+tracks.value].staves[0].bars[index].voices[0].beats;
    const beat =
      beats.findLast((b) => b.playbackStart <= tick - record.start + 1) ||
      beats[0];
    if (!beat || (!force && last === beat)) return;
    const hit = beatBox(api.boundsLookup?.findBeats(beat));
    if (!hit) return;
    last = beat;
    const { beat: b, bar: r } = hit;
    head.hidden = false;
    Object.assign(head.style, {
      left: b.visualBounds.x + "px",
      top: r.y - 8 + "px",
      height: r.h + 16 + "px",
    });
    if (
      r.y < sheet.scrollTop + 20 ||
      r.y + r.h > sheet.scrollTop + sheet.clientHeight - 24
    )
      sheet.scrollTop = Math.max(0, r.y - 55);
  }
  function seek(t) {
    if (!clock) return;
    draw(t, true);
    if (!original || !running) api.tickPosition = tick;
    if (movie && film.duration)
      film.currentTime = atTick(
        tick,
        starts,
        times,
        clock.end,
        film.duration,
      ).seconds;
  }
  function stop() {
    running = false;
    cancelCount?.();
    cancelCount = undefined;
    cancelAnimationFrame(frame);
    api.pause();
    film.pause();
    play.textContent = "Play";
  }
  function follow() {
    if (!running || !original) return;
    const t = atTime(
      film.currentTime,
      starts,
      times,
      clock.end,
      film.duration,
    ).tick;
    if (range() && t >= range().endTick - 1) {
      if (!api.isLooping) stop();
      seek(range().startTick);
    } else draw(t);
    if (running) frame = requestAnimationFrame(follow);
  }
  async function start(withCount = true) {
    if (!clock) return;
    if (running) {
      stop();
      return;
    }
    if (
      tick >= (range()?.endTick ?? clock.end) - 1 ||
      tick < (range()?.startTick ?? 0)
    )
      seek(range()?.startTick ?? 0);
    running = true;
    play.textContent = "Pause";
    const bars = withCount ? Number(el("countIn").value) : 0;
    if (bars) {
      const ctx = api.player.output.context;
      const record = clock.bar(tick),
        meter = record.masterBar;
      const beats = meter.timeSignatureNumerator;
      const i = meter.index;
      const span = (times[i + 1] ?? film.duration) - times[i];
      const beat =
        original && Number.isFinite(span) && span > 0
          ? span / beats / film.playbackRate
          : 240 /
            (clock.bpm(tick) *
              meter.timeSignatureDenominator *
              api.playbackSpeed);
      cancelCount = countBefore(
        ctx,
        beats,
        bars,
        beat,
        0.65,
        (n) => (play.textContent = "Count in · " + n),
        () => {
          cancelCount = undefined;
          beginPlayback();
        },
      );
      ctx.resume().catch((e) => {
        stop();
        el("status").textContent = e.message;
      });
    } else await beginPlayback();
  }
  async function beginPlayback() {
    play.textContent = "Pause";
    try {
      if (original) {
        await film.play();
        follow();
      } else {
        api.tickPosition = tick;
        if (api.play() === false) throw Error("Playback not ready");
        if (movie) film.play().catch(() => {});
      }
    } catch (e) {
      stop();
      el("status").textContent = e.message;
    }
  }
  api.playerReady.on(() => {
    play.disabled = false;
    el("status").textContent =
      "Click a note to seek. Drag across beats to select a loop. Space plays or pauses.";
  });
  api.error.on((e) => (el("status").textContent = e.message));
  api.midiLoaded.on(() => {
    starts = score.masterBars.map((b) => api.tickCache.getMasterBarStart(b));
    clock = scoreClock(api.tickCache.masterBars, score.tempo);
    seek(tick);
    applySolo();
  });
  api.postRenderFinished.on(() => draw(tick, true));
  api.playerPositionChanged.on((e) => {
    if (original || !running || !clock) return;
    draw(e.currentTick);
    if (movie && film.duration) {
      const mapped = atTick(tick, starts, times, clock.end, film.duration);
      const i = mapped.i,
        ratio =
          (((times[i + 1] ?? film.duration) - times[i]) *
            16 *
            clock.bpm(tick)) /
          ((starts[i + 1] ?? clock.end) - starts[i]);
      film.playbackRate = Math.max(
        0.25,
        Math.min(3, ratio * api.playbackSpeed),
      );
      if (Math.abs(mapped.seconds - film.currentTime) > 0.18 && !film.seeking)
        film.currentTime = mapped.seconds;
    }
  });
  api.playerFinished.on(() => {
    if (!original) {
      stop();
      seek(range()?.startTick ?? 0);
    }
  });
  film.onended = () => {
    if (original) {
      stop();
      seek(range()?.startTick ?? 0);
      if (api.isLooping) start(false);
    }
  };
  film.onloadedmetadata = () => seek(tick);
  api.beatMouseDown.on((b) => seek(api.tickCache.getBeatStart(b)));
  tracks.onchange = () => {
    stop();
    setView();
    api.renderTracks([score.tracks[+tracks.value]]);
    applySolo();
  };
  function toggle(button) {
    const v = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", v);
    return v;
  }
  function applySolo() {
    for (const t of score.tracks) {
      api.changeTrackMute([t], false);
      api.changeTrackSolo(
        [t],
        el("solo").ariaPressed === "true" && t.index === +tracks.value,
      );
    }
  }
  function modes() {
    el("click").disabled = el("solo").disabled = original;
    film.muted = !original;
    film.playbackRate = parseFloat(el("rate").value);
  }
  source.onchange = () => {
    stop();
    original = source.value === "Original";
    modes();
    seek(tick);
  };
  el("click").onclick = (e) =>
    (api.metronomeVolume = toggle(e.target) ? 0.55 : 0);
  el("solo").onclick = (e) => {
    toggle(e.target);
    applySolo();
  };
  el("loop").onclick = (e) => (api.isLooping = toggle(e.target));
  el("rate").onchange = (e) => {
    if (cancelCount) stop();
    film.playbackRate = api.playbackSpeed = parseFloat(e.target.value);
  };
  el("restart").onclick = () => {
    stop();
    api.playbackRange = null;
    seek(0);
  };
  el("gp").onclick = () => {
    const link = document.createElement("a");
    link.download = "Songestra.gp";
    link.href = object(data.gp, "application/octet-stream");
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  position.oninput = () => {
    if (cancelCount) stop();
    if (clock) seek((clock.end * position.value) / 10000);
  };
  play.onclick = film.onclick = start;
  document.onkeydown = (e) => {
    if (
      e.code === "Space" &&
      !play.disabled &&
      !e.target.matches("input,select")
    ) {
      e.preventDefault();
      start();
    }
  };
  modes();
  api.renderScore(score, [+tracks.value]);
}
launchLesson().catch(
  (e) => (document.getElementById("status").textContent = e.message),
);
