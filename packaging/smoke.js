window.__songestraSmoke = async ({
  $,
  content,
  modal,
  studioApi,
  player,
  library,
  practice,
  openProject,
  openRecording,
  home,
  catalog,
  request,
}) => {
  const step = (s) => window.ipc.postMessage("step " + s);
  const check = (name, ok) => {
    step(name);
    if (!ok) throw Error(name);
  };
  async function wait(name, test) {
    step("wait " + name);
    for (let i = 0; i < 100; i++) {
      if (test()) return;
      await new Promise((r) => setTimeout(r, 80));
    }
    throw Error(name);
  }
  try {
    $("help").click();
    content.querySelector("button").click();
    await wait(
      "Optional tools",
      () => content.querySelectorAll(".toolList>div").length === 6,
    );
    modal.close();
    check("Home", !$("home").hidden && $("tabsPage").hidden);
    check("No global coach or video navigation", !$("videos") && !$("coach"));
    check(
      "Lazy sign in",
      !performance
        .getEntriesByType("resource")
        .some((r) => r.name.endsWith("/account")),
    );
    const { songs, recordings } = await catalog();
    check(
      "Draft migration",
      songs.some(
        (s) => s.id === "migration-test" && s.saved === 1234 && s.tracks === 3,
      ),
    );
    check(
      "Source migration",
      localStorage.getItem("songestra:source:migration-test") === "{}",
    );
    const sample = songs.find((p) => p.id === "technique-study");
    await openProject({ ...sample, position: {} });
    await wait(
      "Offline score",
      () => $("notation").querySelector("svg") && !$("tabPlay").disabled,
    );
    check(
      "Study",
      studioApi.doc.score.tracks.length === 3 &&
        $("sourcePanel").hidden &&
        $("soundSource").hidden,
    );
    // Test the actual WebKit synthesizer without sending the test song to speakers.
    const api = studioApi.api;
    const ctx = api.player.output.context;
    const connect = AudioNode.prototype.connect;
    const meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    const signal = new Float32Array(meter.fftSize);
    const guard = ctx.createGain();
    guard.gain.value = 0;
    connect.call(guard, ctx.destination);
    connect.call(meter, guard);
    AudioNode.prototype.connect = function (destination, ...args) {
      if (this.context !== ctx && destination === this.context.destination) {
        const muted = this.context.createGain();
        muted.gain.value = 0;
        connect.call(muted, destination);
        destination = muted;
      }
      return connect.call(
        this,
        destination === ctx.destination ? meter : destination,
        ...args,
      );
    };
    const audible = () => {
      meter.getFloatTimeDomainData(signal);
      const peak = signal.reduce((max, n) => Math.max(max, Math.abs(n)), 0);
      if (!Number.isFinite(peak) || peak > 8) throw Error("Invalid PCM");
      return peak > 0.0001;
    };
    $("tabPlay").click();
    await wait(
      "PCM " + ctx.sampleRate + " Hz, context " + ctx.state,
      () => api.tickPosition > 150 && audible(),
    );
    await ctx.suspend();
    const suspendedTick = api.tickPosition;
    window.dispatchEvent(new Event("focus"));
    await wait(
      "Recover audio",
      () =>
        ctx.state === "running" &&
        api.tickPosition > suspendedTick + 180 &&
        audible(),
    );
    player.pause();
    $("techniques").click();
    check("Technique editor", !!content.querySelector(".fx-panel"));
    modal.close();
    $("practice").click();
    check("Independent practice", practice.open() && $("self").hidden);
    check(
      "Recording stays optional",
      $("selfView").srcObject === null && $("record").offsetWidth > 0,
    );
    $("exitPractice").click();
    $("tune").click();
    const preset = content.querySelector("select");
    preset.value = "Drop D";
    preset.onchange();
    check(
      "Tuning preview",
      content.innerText.includes("fit") || content.innerText.includes("Octave"),
    );
    modal.close();
    home();
    const title = "Temporary " + crypto.randomUUID();
    $("newTab").click();
    content.querySelector("input").value = title;
    content.querySelector("button").click();
    $("addDrums").click();
    $("techniques").click();
    content.querySelector(".drum-pads button").click();
    content.querySelector(":scope > button:last-child").click();
    check(
      "Drums",
      studioApi.doc.score.tracks.at(-1).staves[0].bars[0].voices[0].beats[0]
        .notes[0].realValue === 36,
    );
    $("rename").click();
    content.querySelector("input").value = "Test kit";
    content.querySelector("button").click();
    check(
      "Rename track",
      studioApi.doc.score.tracks.at(-1).name === "Test kit",
    );
    $("removeTrack").click();
    content.lastElementChild.click();
    check("Remove track", studioApi.doc.score.tracks.length === 1);
    const draft = studioApi.id;
    home();
    await library.refresh();
    const row = document.querySelector('[data-project="' + draft + '"]');
    check("Local save", row?.textContent.includes(title));
    row.lastElementChild.click();
    row.querySelector(".confirming button").click();
    check(
      "Cancel delete",
      row.isConnected && !row.classList.contains("confirming"),
    );
    row.lastElementChild.click();
    await row.querySelector(".danger").onclick();
    check(
      "Draft deleted",
      !(await catalog()).songs.some((s) => s.id === draft),
    );
    const job = songs.find((s) => s.id === "video-demo");
    await openProject({ ...job, position: {} });
    await wait(
      "Video and score",
      () =>
        $("video").duration > 0 &&
        !$("soundSource").disabled &&
        $("notation").querySelector("svg"),
    );
    check("One workspace", !$("tabsPage").hidden && !$("sourcePanel").hidden);
    $("precision").click();
    $("fretboard").click();
    await wait(
      "Neck displays active strings",
      () => $("strings").width > 200 && $("nowNotes").textContent.includes("S"),
    );
    $("frameNext").click();
    $("pointA").click();
    $("aheadTwo").click();
    $("pointB").click();
    check(
      "Waveform A/B",
      Math.abs(
        player.secondsAt(api.playbackRange.endTick) -
          player.secondsAt(api.playbackRange.startTick) -
          2,
      ) < 0.01,
    );
    $("clearAB").click();
    $("handZoom").click();
    check("Hand zoom", $("video").style.transform === "scale(2)");
    $("handZoom").click();
    $("handZoom").click();
    $("handZoom").click();
    $("soundSource").value = "mix";
    $("soundSource").onchange();
    $("balance").value = 55;
    $("balance").oninput();
    $("video").volume = 0;
    $("tabPlay").click();
    await wait(
      "Synchronized Mix",
      () =>
        !$("video").paused &&
        !$("video").muted &&
        api.tickPosition > 600 &&
        Math.abs($("video").currentTime - player.secondsAt(api.tickPosition)) <
          0.24,
    );
    $("echo").value = 20;
    $("echo").oninput();
    $("echo").value = 0;
    $("echo").oninput();
    player.pause();
    $("soundSource").value = "original";
    $("soundSource").onchange();
    $("video").volume = 0;
    $("precision").click();
    $("fretboard").click();
    player.navigateBar(0);
    check("Restored source", player.original);
    // Test the UI against a deterministic proposal, without contacting Codex.
    const realFetch = window.fetch;
    window.fetch = async (url, options) => {
      if (url === "/account") return Response.json({ loggedIn: true });
      if (url === "/ask") {
        const { snapshot } = JSON.parse(options.body);
        check(
          "Context includes score",
          snapshot.project.selection.track === 1 &&
            snapshot.tracks[0].length === 16,
        );
        return Response.json({
          answer: "Suggested changes.",
          actions: [
            {
              name: "propose_edits",
              args: {
                edits: [
                  { track: 1, bar: 1, beat: 1, string: 6, fret: 4 },
                  { track: 1, bar: 2, beat: 1, string: 5, fret: 2 },
                ],
              },
            },
          ],
        });
      }
      return realFetch(url, options);
    };
    const fret = () =>
      studioApi.doc.score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes.find(
        (n) => n.string === 1,
      ).fret;
    const initial = fret();
    $("markMoment").click();
    check(
      "AI moment",
      $("aiPoints").querySelectorAll(".pointRow").length === 1,
    );
    $("aiPoints").querySelector('button[aria-label="Remove moment"]').click();
    $("question").value = "Change the bass line";
    $("askForm").requestSubmit();
    await wait("Proposal", () => $("messages").querySelector(".answer button"));
    $("messages").querySelector(".answer button").click();
    await wait(
      "Preview",
      () => content.querySelectorAll(".changePin").length === 2,
    );
    const tools = [...content.querySelector(".aiReview .row").children].slice(
      -3,
    );
    tools[0].click();
    await wait("Before ready", () => !tools[2].disabled);
    tools[2].click();
    await wait("Before playback", () => tools[2].textContent === "Pause");
    tools[2].click();
    tools[1].click();
    await wait("After ready", () => !tools[2].disabled);
    check("Non-destructive preview", fret() === initial);
    content.querySelector(".diffRow:last-child input").click();
    content.querySelector(".aiReview .primary").click();
    check("AI apply", fret() === 4);
    studioApi.doc.undo();
    check("AI undo", fret() === initial);
    $("closeAI").click();
    window.fetch = realFetch;
    await wait(
      "Return to player",
      () => api.isReadyForPlayback && !$("soundSource").disabled,
    );
    window.fetch = async (url, options) =>
      url === "/setup"
        ? Response.json({
            version: "test",
            tools: [["FFmpeg", "Missing", "Recording"]],
          })
        : realFetch(url, options);
    $("record").click();
    await wait(
      "Missing encoder stops before camera",
      () => modal.open && $("self").hidden && !$("selfView").srcObject,
    );
    modal.close();
    window.fetch = realFetch;
    // Exercise the real WebKit encoder and local save with a generated stream.
    // Never use physical devices or submit a lesson during a smoke test.
    const film = document.createElement("canvas");
    film.width = 320;
    film.height = 180;
    const brush = film.getContext("2d");
    const camera = film.captureStream(20);
    const mic = ctx.createMediaStreamDestination();
    const tone = ctx.createOscillator();
    tone.connect(mic);
    tone.start();
    camera.addTrack(mic.stream.getAudioTracks()[0]);
    const frames = setInterval(() => {
      brush.fillRect(0, 0, 320, 180);
      brush.clearRect(Date.now() % 300, 0, 20, 180);
    }, 50);
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => camera,
    });
    $("video").volume = 0;
    $("expand").click();
    player.setRange(8, 8);
    player.setLoop(true);
    $("record").click();
    await wait(
      "Camera preview",
      () => !$("startTake").disabled && !$("self").hidden,
    );
    $("autoReview").checked = false;
    $("leadTake").value = "0";
    $("leadTake").dispatchEvent(new Event("change"));
    $("startTake").click();
    await wait(
      "Recording original",
      () => !$("video").paused && document.body.classList.contains("taking"),
    );
    $("expand").click();
    check(
      "Keep recording through layout change",
      player.original &&
        !practice.open() &&
        !document.body.classList.contains("stage") &&
        camera.getTracks().every((t) => t.readyState === "live"),
    );
    await wait("Local take", () => $("lastTake").textContent === "Play take");
    clearInterval(frames);
    tone.stop();
    check(
      "Release camera and restore loop",
      camera.getTracks().every((t) => t.readyState === "ended") &&
        api.isLooping &&
        $("video").paused,
    );
    const recorded = (await catalog()).recordings.find(
      (r) => r.mode === "take" && r.id !== recordings[0].id,
    );
    const markers = await (
      await request("/jobs/" + recorded.id + "/reference.json")
    ).json();
    check(
      "Original bar recorded",
      markers.backing === "original" &&
        markers.first === 9 &&
        markers.last === 9 &&
        markers.timeline[0][1] === 9 &&
        markers.timeline[0][0] < 1000,
    );
    api.playbackRange = null;
    player.setLoop(false);
    player.navigateBar(0);
    $("showVideo").click();
    check("Collapse", $("sourcePanel").hidden);
    $("practice").click();
    check(
      "Practice keeps original",
      player.original &&
        !$("soundSource").disabled &&
        $("backing").parentElement.hidden,
    );
    $("exitPractice").click();
    $("soundSource").value = "tabs";
    $("soundSource").onchange();
    check("Synth", !player.original);
    $("showVideo").click();
    $("expand").click();
    await wait(
      "Play along",
      () =>
        document.body.classList.contains("stage") &&
        $("viewport").scrollWidth > $("viewport").clientWidth &&
        !$("grip").hidden,
    );
    const notation = $("display");
    const switchNotation = (value) => {
      notation.value = value;
      notation.dispatchEvent(new Event("change"));
    };
    check("Notation control visible in full screen", notation.offsetWidth > 0);
    player.setRange(2, 3);
    const passageStart = api.playbackRange.startTick;
    const renderedStaves = () =>
      api.boundsLookup?.findBeats(
        studioApi.pointer.staff().bars[2].voices[0].beats[0],
      )?.length;
    switchNotation("both");
    await wait(
      "Notes above tab with shared cursor",
      () => renderedStaves() === 2 && $("playhead").offsetHeight > 125,
    );
    check(
      "Notation keeps passage",
      api.playbackRange.startTick === passageStart && player.current === 2,
    );
    switchNotation("notes");
    await wait(
      "Notes only",
      () =>
        renderedStaves() === 1 &&
        api.settings.display.staveProfile === alphaTab.StaveProfile.Score,
    );
    check(
      "Remember song notation",
      JSON.parse(localStorage.getItem("player:" + player.song.id)).notation ===
        "notes",
    );
    switchNotation("tab");
    api.playbackRange = null;
    player.navigateBar(0);
    $("expand").click();
    $("practice").click();
    if ($("sourcePanel").hidden) $("showVideo").click();
    $("firstBar").value = "9";
    $("lastBar").value = "10";
    $("firstBar").onchange();
    await wait(
      "Jump to bar 9",
      () => player.current === 8 && $("viewport").scrollTop > 0,
    );
    check(
      "Follower shows active bar",
      $("barNumber").value === "9" &&
        $("measure").offsetTop >= $("viewport").scrollTop,
    );
    $("oneBar").click();
    check(
      "One bar",
      api.playbackRange.endTick - api.playbackRange.startTick === 3840,
    );
    $("nextBar").click();
    check(
      "Next bar",
      player.current === 9 &&
        $("firstBar").value === "10" &&
        $("lastBar").value === "10",
    );
    $("prevBar").click();
    $("metroLevel").value = "38";
    $("metroLevel").oninput({ target: $("metroLevel") });
    if ($("metro").getAttribute("aria-pressed") !== "true") $("metro").click();
    check("Metronome level", Math.abs(api.metronomeVolume - 0.38) < 0.01);
    $("practiceCountIn").value = "1";
    $("practiceCountIn").dispatchEvent(new Event("change"));
    check(
      "Shared count-in",
      $("countIn").value === "1" && $("leadTake").value === "1",
    );
    for (const [original, mixed] of [
      [true, false],
      [false, true],
    ]) {
      player.useOriginal(original, mixed);
      $("video").volume = 0;
      $("tabPlay").click();
      check(
        "Count-in holds " + (original ? "Original" : "Mix"),
        !$("lead").hidden && $("video").paused,
      );
      player.pause();
    }
    player.useOriginal(false);
    const started = performance.now();
    $("rehearse").click();
    await new Promise((resolve) => setTimeout(resolve, 700));
    check(
      "Video held during count-in",
      $("video").paused &&
        Math.abs($("video").currentTime - 24) < 0.1 &&
        !$("lead").hidden,
    );
    await wait(
      "Synced synth starts",
      () => api.tickPosition > 31300 && audible(),
    );
    check(
      "Count-in is separate from the music clock",
      performance.now() - started > 3000 && $("lead").hidden,
    );
    check(
      "Video follows music",
      Math.abs($("video").currentTime - api.tickPosition / 1280) < 0.35,
    );
    await wait("Single bar loop", () => api.tickPosition > 33800);
    await wait("Loop return", () => api.tickPosition < 31800);
    player.pause();
    $("countIn").value = "0";
    $("countIn").dispatchEvent(new Event("change"));
    $("metro").click();
    $("metroLevel").value = "65";
    $("metroLevel").oninput({ target: $("metroLevel") });
    AudioNode.prototype.connect = connect;
    $("exitPractice").click();
    await wait("Engraving", () => {
      try {
        return player.printScore().systems.length > 0;
      } catch {
        return false;
      }
    });
    const pdf = await request("/export.pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(player.printScore()),
    });
    check("PDF", pdf.ok && (await pdf.blob()).size > 100);
    const take = recordings.find((r) => r.id.endsWith("f002"));
    check("Take is attached to song", take?.owner === "demo");
    await openRecording(take);
    check("Review", !$("target").hidden);
    await $("tryAgain").onclick();
    await wait(
      "Restore saved exercise",
      () =>
        practice.open() &&
        $("practiceTrack").value === "2" &&
        $("firstBar").value === "2" &&
        $("tabSpeed").value === "0.75×",
    );
    $("exitPractice").click();
    // Reject initialization of the worklet deliberately. The guard must detect
    // a stalled audio clock and rebuild with a working compatibility output.
    await wait(
      "Restored synth ready",
      () => api.isReadyForPlayback && api.player.output?.context,
    );
    if (
      !document.hidden &&
      window.AudioWorkletNode &&
      api.settings.player.outputMode ===
        alphaTab.PlayerOutputMode.WebAudioAudioWorklets
    ) {
      player.useOriginal(false);
      api.playbackRange = null;
      player.navigateBar(1);
      await wait(
        "Worker pause acknowledged",
        () => api.playerState !== alphaTab.synth.PlayerState.Playing,
      );
      const old = api.player.output.context;
      const Worklet = window.AudioWorkletNode;
      step(
        "Injecting worklet failure · context " +
          old.state +
          " · " +
          document.visibilityState,
      );

      let rejected = false;
      window.AudioWorkletNode = new Proxy(Worklet, {
        construct() {
          rejected = true;
          throw Error("Injected AudioWorkletNode initialization error");
        },
      });
      $("tabPlay").click();
      try {
        await wait("Injected worklet failure", () => rejected);
      } catch (e) {
        throw Error(
          e.message +
            " " +
            JSON.stringify({
              state: api.playerState,
              tick: api.tickPosition,
              context: old.state,
              notice: $("notice").textContent,
              hidden: document.hidden,
            }),
        );
      }
      step(
        JSON.stringify({
          hidden: document.hidden,
          state: old.state,
          tick: api.tickPosition,
          output: api.settings.player.outputMode,
        }),
      );
      try {
        await wait(
          "Compatible synth output",
          () =>
            api.settings.player.outputMode ===
              alphaTab.PlayerOutputMode.WebAudioScriptProcessor &&
            api.player.output.context !== old &&
            api.isReadyForPlayback &&
            $("notice").textContent.includes("Audio restored"),
        );
      } catch (e) {
        throw Error(
          e.message +
            " " +
            JSON.stringify({
              hidden: document.hidden,
              state: old.state,
              tick: api.tickPosition,
              output: api.settings.player.outputMode,
              notice: $("notice").textContent,
            }),
        );
      } finally {
        window.AudioWorkletNode = Worklet;
      }
      const fresh = api.player.output.context;
      const meter = fresh.createAnalyser();
      const quiet = fresh.createGain();
      quiet.gain.value = 0;
      connect.call(meter, quiet);
      connect.call(quiet, fresh.destination);
      AudioNode.prototype.connect = function (destination, ...args) {
        return connect.call(
          this,
          destination === fresh.destination ? meter : destination,
          ...args,
        );
      };
      for (let n = 0; n < 3; n++) {
        player.navigateBar(n);
        $("tabPlay").click();
        await wait("PCM after seek and restart " + (n + 1), () => {
          meter.getFloatTimeDomainData(signal);
          return (
            api.playerState === alphaTab.synth.PlayerState.Playing &&
            signal.some((x) => Number.isFinite(x) && Math.abs(x) > 0.0001)
          );
        });
        player.pause();
      }
      AudioNode.prototype.connect = connect;
    }
    home();
    $("queue").click();
    check("Queue", $("queuePanel").open);
    $("queueClose").click();
    $("transcribe").click();
    check("Transcription dialog", !!content.querySelector(".sourceDrop"));
    modal.close();
    check(
      "No background login",
      !performance
        .getEntriesByType("resource")
        .some((r) => r.name.endsWith("/account")),
    );
    window.ipc.postMessage("passed");
  } catch (e) {
    window.ipc.postMessage(
      "failed " + e.message + " " + e.stack?.slice(0, 200),
    );
  }
};

// Exercise the upgrade on an ephemeral webview before opening the library.
window.__songestraSmoke.prepare = async () => {
  const data = await (await fetch("/demo/amber.gp")).arrayBuffer();
  await new Promise((resolve, reject) => {
    const req = indexedDB.open("previous-tabs", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("files", { keyPath: "name" });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction("files", "readwrite");
      tx.objectStore("files").put({
        name: "migration-test",
        data: {
          bytes: data,
          title: "Imported exercise",
          tracks: 3,
          barCount: 16,
        },
        saved: 1234,
      });
      tx.oncomplete = () => {
        req.result.close();
        resolve();
      };
      tx.onabort = () => reject(tx.error);
    };
  });
  localStorage.setItem("previous:migration-test", "{}");
};
