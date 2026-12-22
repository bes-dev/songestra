# Synth playback and count-in

Songestra uses synthesized MIDI for Synth and for the generated part of Mix. Video playback and the count-in use the same selected passage. The selected count-in runs once per start, so repeated measures keep their rhythm. Preview takes contain their own count-in and replay it as recorded.

## What was checked

- The alphaTab issue about a seek followed by silent playback involves a race while creating an AudioWorklet. The bundled 1.9.0 code already includes the upstream queue for events between Play and worklet creation. [Issue and fix](https://github.com/CoderLine/alphaTab/issues/2561)
- A worklet module can still fail to load. Rejected initialization in a test left the transport in Playing with an AudioContext in Running and a motionless MIDI clock. Watching the context state alone missed this failure.
- Starting Synth now waits for the audio context to resume. The transport also watches the MIDI clock. When a running worklet stalls, it stops playback and reloads the synth with the compatible ScriptProcessor output. The reconstruction retains position, loop bounds, speed, click level and mix volume. After Audio restored, press Play to continue. Song settings → Restart audio reloads the current output on demand.
- Songestra also used a Play/Pause toggle immediately after sending Pause when changing audio sources. The synth worker acknowledges Pause asynchronously, so the toggle could see Playing and send a second Pause. Switching sources now sends an explicit start command when music was already playing.
- Sample-rate tests cover 16 to 96 kHz with the bundled soundfont. The existing low-rate filter patch stays in place. The compatibility output allocates enough buffered samples for full stereo blocks at lower sample rates.

A recording of the reported failure would be needed to distinguish this stall from a muted track, a Mix balance set completely to Original, or an OS audio-device interruption.
