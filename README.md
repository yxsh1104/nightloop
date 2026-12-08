# Nightloop

A dark, minimal browser app that makes hip-hop, trap and R&B melody loops in the style of an artist. You can export the loops and stems, slice them, and play the slices on pads.

## Flow

1. **Pick a vibe.** Choose one of 10 genres: Underwater R&B, Psychedelic Trap, Noir Synth R&B, Melodic Drill, Pain Trap, Jazz Rap, Guitar R&B, Soulful Boom Bap, Chipmunk Soul or Wavy R&B.
2. **5 loops** are generated. 24 candidates are written and the 5 most different are kept: different instruments, chord style, key, tempo and production character (clean, tape warble, lo-fi, filter sweep). **Regenerate** makes 5 new ones.
3. **Tweak.** Change the tempo (the loop is re-rendered, not time-stretched) and mute or solo stems.
4. **Export.** Save the loop as a 24-bit WAV, a single stem as WAV, or all stems plus the full loop as a ZIP.
5. **Slice & sample.** Cut the loop by ½ beat, beat, 2 beats, bar or 2 bars. You then get a 4×4 pad sampler played with the keyboard (`1–4`, `Q–R`, `A–F`, `Z–V`; `←`/`→` switch banks). It has One-shot and Hold modes and Choke, and you can slice the full loop or any single stem.

All sound is synthesized in the browser with Web Audio, with no sample library: piano, Rhodes, bells, plucked-string electric guitars (clean and dirty), formant choir and vocal chops, pads, strings, flute, a gliding "wavy" lead, synth plucks, organ, harp, music box, marimba, kalimba, brass, koto, cello, rage lead, glass pad, sub bass, vinyl and atmosphere. Artist names are style references only. No real recordings or vocals are used.

## Run it

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765. To hear each instrument on its own, open http://localhost:8765/sounds.html (it's also linked from the artist screen).

## Code

- `js/artists.js`: style profiles (tempos, scales, progressions, instrument palettes, space and darkness)
- `js/composer.js`: makes a sample spec from a profile and a seed, and composes the chords, melody (motif-based and chord-aware), arps, chops, counter-melodies and bass
- `js/synth.js`: instruments and the effects chain for each stem (tape wobble, filters and sweeps, chorus, tremolo, ping-pong delay, reverb)
- `js/render.js`: renders each stem offline, folds reverb tails into the start for seamless loops, and builds the normalized mix (the stems add up exactly to the mix)
- `js/sampler.js`: slicer and pads
- `js/core.js`: random numbers, music theory, WAV and ZIP encoding
- `js/app.js`: views, playback, tempo, exports

## Likes and taste learning

Tap the heart on any loop (in the list or the loop panel) to like it. Liked loops are saved in your browser and listed in the **Liked** tab, where you can play them, open them in the editor again (tempo, stems, export, slicer) or unlike them.

Every loop is described by its ingredients: lead and chord instruments, chord style, extra layer, production character, scale, progression, tempo range and how the hook was written (structure, contour, octave pops, grace notes, triplets). The app counts how often each ingredient was shown and how often it was liked. New batches then lean toward ingredients you like more than average, while still being picked for variety. Learning is per artist, with a little borrowed from your other artists. After 3 likes the Liked tab shows what it has learned.

**Teaching the generator itself:** use **Export likes (JSON)** in the Liked tab and drop `nightloop-likes.json` into this folder. It contains every liked loop's full recipe and melody notes plus the learned preferences, so Claude Code can study it and tune the artist profiles and hook rules in the code.

Code: `js/taste.js` (likes, counts, learning, export).

## Recording in the sampler

In the sampler, press **Record** (or `Space`) and play the pads. **Metronome** (or `M`) clicks at the loop's tempo; the 1-bar count-in clicks either way. Hits are snapped to the chosen **Quantize** grid (1/16 by default, or Off for free timing), and the take is cut to whole bars so it loops cleanly in a DAW. Choke and Hold are recorded as you heard them.

Each take is rebuilt from the loop's stems, so you can download it as one WAV, as a ZIP with the full take plus every stem that sounds in it, or all takes at once. The metronome is never in the recording. Takes are kept while the page is open (reopening the slicer on the same loop keeps them; changing the tempo starts a fresh list).

## Artist style playbooks

`ARTIST_STYLE` in `js/artists.js` describes how each style writes hooks — its own
one-bar rhythm cells, a weighted set of melodic devices (sighs, pedal ostinatos,
chord-tone arps, leap-and-fall, melisma runs, triplet bounces, chopped stutters,
glides, bluesy pentatonics), swing amount, melodic range, chromatic scoops and
legato phrasing. These are style techniques, not transcriptions of any song.
Each loop picks one device from the artist's weights; the hook scorer then picks
the catchiest realisation of it. Liked loops feed back into the device weights.

## Winds & brass

Sax, tenor sax, clarinet, flute and pan flute are physical models (`js/winds.js`):
breath pressure drives a nonlinear reed or air jet coupled to a waveguide air
column, so tone, brightness and attack come from the simulated instrument rather
than filtered oscillators. Trumpet, muted trumpet, trombone and the horn section use
pressure-driven waveshaping (brightness rises with how hard they're blown). Each
model's tuning is measured once per note and corrected. Legato slides, delayed
vibrato, swells and sax growl are part of the breath and pitch input. Every stem also
gets a light finishing pass in `render.js` (rumble cut, soft saturation, gentle width).

## Melody writing

Beyond each genre's playbook (`ARTIST_STYLE`): motifs move with the chord changes,
dynamics follow pitch and phrase shape, short wind notes are tongued, pickups lead
back into the downbeat, and R&B/soul/jazz styles sometimes stack harmonies on long notes.
