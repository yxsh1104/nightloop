// Genre profiles. Each describes a style's tempos, scales, harmony, instruments
// and mixing. No real recordings, vocals or melodies are used.
//
// Each profile chooses tempos, scales, chord progressions, instruments and
// mixing for its loops. A sample gets one chords layer and one lead layer, plus
// optional extra, bass and texture layers.

// Chord progressions as scale degrees (0 = i). One chord per segment, 4 segments.
const PROGS = {
  classic:   [0, 5, 3, 4],  // i  VI iv v
  epic:      [0, 5, 2, 6],  // i  VI III VII
  drift:     [0, 3, 5, 4],  // i  iv VI v
  pendulum:  [0, 6, 5, 6],  // i  VII VI VII
  twoStep:   [0, 0, 5, 5],  // i  i  VI VI
  phryg:     [0, 1, 0, 1],  // i  bII i bII
  sixFive:   [5, 3, 0, 4],  // VI iv i v
  minorPlag: [0, 3, 0, 4],  // i  iv i v
  rise:      [0, 2, 5, 4],  // i  III VI v
  sinkHole:  [0, 5, 0, 6],  // i  VI i VII
};

// How each style writes its hooks.
// triplets: chance of triplet flows · repeats: chance of repeated notes
// contours: preferred melodic shapes · structures: weights for [AAAB, ABAB, AABA, SEQ, AAAA]
// motif: chance of a sequenced-cell hook · octave: chance of a signature octave pop
const HOOK_STYLE = {
  default:  { triplets: 0.1,  repeats: 0.2,  contours: { arch: 1, fall: 1, pivot: 1, wave: 0.6, rise: 0.4 }, structures: [1, 1, 1, 0.7, 0.5], motif: 0.45, octave: 0.25 },
  underwater:    { triplets: 0.05, repeats: 0.25, contours: { fall: 1.2, pivot: 1, arch: 0.8, wave: 0.3 },         structures: [1.2, 1, 0.5, 0.6, 0.8], motif: 0.45, octave: 0.2 },
  psychtrap:   { triplets: 0.15, repeats: 0.2,  contours: { fall: 1.2, pivot: 1.2, arch: 0.6 },                  structures: [1.4, 0.8, 0.4, 0.5, 1.2], motif: 0.4, octave: 0.3 },
  noir:   { triplets: 0,    repeats: 0.15, contours: { arch: 1.3, rise: 0.8, wave: 0.6, fall: 0.6 },        structures: [0.6, 1.2, 1, 1, 0.4], motif: 0.5, octave: 0.3 },
  drill:    { triplets: 0.15, repeats: 0.2,  contours: { fall: 1.3, pivot: 1, arch: 0.6 },                    structures: [1.2, 1, 0.5, 0.6, 1], motif: 0.45, octave: 0.2 },
  paintrap:  { triplets: 0.2,  repeats: 0.3,  contours: { fall: 1, wave: 1, pivot: 0.8 },                      structures: [1.3, 0.8, 0.5, 0.7, 0.8], motif: 0.45, octave: 0.2 },
  jazzrap: { triplets: 0.05, repeats: 0.2,  contours: { wave: 1.2, pivot: 1, arch: 0.6 },                    structures: [0.8, 1.2, 0.8, 1, 0.6], motif: 0.5, octave: 0.2 },
  guitarrnb:     { triplets: 0,    repeats: 0.15, contours: { arch: 1.2, fall: 1, wave: 0.5 },                     structures: [0.7, 1.3, 0.8, 0.9, 0.5], motif: 0.4, octave: 0.3 },
  boombap:    { triplets: 0,    repeats: 0.2,  contours: { fall: 1.1, arch: 1, wave: 0.6 },                     structures: [0.8, 0.9, 1.2, 1, 0.5], motif: 0.45, octave: 0.15 },
  chipsoul:    { triplets: 0.1,  repeats: 0.2,  contours: { arch: 1.2, rise: 0.9, fall: 0.8 },                   structures: [0.8, 1.2, 1, 1.1, 0.6], motif: 0.5, octave: 0.3 },
  wavyrnb:      { triplets: 0.1,  repeats: 0.15, contours: { arch: 1.2, wave: 1, fall: 0.6 },                     structures: [1.2, 0.9, 0.6, 0.8, 0.9], motif: 0.45, octave: 0.3 },
};

const ARTISTS = [
  {
    id: 'underwater', name: 'Underwater R&B', vibe: 'Moody · muffled · late night',
    tempos: [[68, 80], [136, 148]], scales: ['minor', 'dorian'],
    progs: ['classic', 'drift', 'sixFive', 'twoStep', 'epic'],
    sevenths: true, ninths: true, rhythm: [0.55, 0.4, 0.05],
    chords: [{ inst: 'rhodes', style: 'sustain' }, { inst: 'pad', style: 'sustain' }, { inst: 'piano', style: 'sustain' }, { inst: 'glassPad', style: 'sustain' }, { inst: 'harp', style: 'broken' }, { inst: 'organ', style: 'sustain' }],
    leads: ['piano', 'vox', 'bell', 'guitar', 'musicBox', 'kalimba', 'harp', 'sax', 'muteTrumpet', 'flute'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'guitar', role: 'arp' }, { inst: 'choir', role: 'pad' }, { inst: 'harp', role: 'arp' }, { inst: 'bell', role: 'answer' }, { inst: 'muteTrumpet', role: 'answer' }, { inst: 'sax', role: 'answer' }],
    character: [1, 1.2, 0.6, 1],
    bass: false, texture: 'air', space: 0.75, dark: 1500,
  },
  {
    id: 'psychtrap', name: 'Psychedelic Trap', vibe: 'Cavernous · hypnotic · rage',
    tempos: [[140, 160], [126, 134]], scales: ['phrygian', 'harmonic', 'minor'],
    progs: ['phryg', 'twoStep', 'sinkHole', 'classic', 'pendulum'],
    sevenths: false, ninths: false, rhythm: [0.3, 0.5, 0.2],
    chords: [{ inst: 'choir', style: 'sustain' }, { inst: 'pad', style: 'sustain' }, { inst: 'strings', style: 'sustain' }, { inst: 'organ', style: 'sustain' }, { inst: 'glassPad', style: 'sustain' }, { inst: 'cello', style: 'pulse' }],
    leads: ['wavy', 'bell', 'distGuitar', 'flute', 'rageLead', 'koto', 'trumpet', 'panFlute'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'distGuitar', role: 'answer' }, { inst: 'bell', role: 'answer' }, { inst: 'musicBox', role: 'arp' }, { inst: 'choir', role: 'pad' }, { inst: 'trumpet', role: 'answer' }],
    character: [0.8, 1, 0.3, 1.6],
    bass: false, texture: 'air', space: 0.95, dark: 2200,
  },
  {
    id: 'noir', name: 'Noir Synth R&B', vibe: '80s neon · dark R&B · sax',
    tempos: [[96, 112], [64, 76]], scales: ['minor', 'dorian'],
    progs: ['epic', 'classic', 'drift', 'pendulum', 'rise'],
    sevenths: true, ninths: false, rhythm: [0.4, 0.5, 0.1],
    chords: [{ inst: 'pad', style: 'sustain' }, { inst: 'strings', style: 'sustain' }, { inst: 'synthPluck', style: 'arp' }, { inst: 'glassPad', style: 'pulse' }, { inst: 'rhodes', style: 'stabs' }, { inst: 'strings', style: 'pulse' }],
    leads: ['synthPluck', 'vox', 'wavy', 'guitar', 'rageLead', 'bell', 'sax', 'sax', 'tenorSax'],
    extras: [{ inst: 'synthPluck', role: 'arp' }, { inst: 'vox', role: 'chops' }, { inst: 'choir', role: 'pad' }, { inst: 'glassPad', role: 'pad' }, { inst: 'sax', role: 'answer' }],
    character: [1.3, 0.7, 0.3, 1.4],
    bass: true, texture: null, space: 0.7, dark: 3200,
  },
  {
    id: 'drill', name: 'Melodic Drill', vibe: 'Sliding · haunting · cinematic',
    tempos: [[140, 146]], scales: ['harmonic', 'phrygian', 'minor'],
    progs: ['phryg', 'twoStep', 'sinkHole', 'classic'],
    sevenths: false, ninths: false, rhythm: [0.35, 0.5, 0.15],
    chords: [{ inst: 'strings', style: 'sustain' }, { inst: 'choir', style: 'sustain' }, { inst: 'piano', style: 'sustain' }, { inst: 'strings', style: 'pulse' }, { inst: 'pad', style: 'sustain' }, { inst: 'cello', style: 'pulse' }],
    leads: ['piano', 'bell', 'flute', 'vox', 'musicBox', 'koto', 'panFlute', 'clarinet'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'choir', role: 'pad' }, { inst: 'bell', role: 'answer' }, { inst: 'strings', role: 'pad' }, { inst: 'flute', role: 'answer' }],
    character: [1, 1, 0.4, 1.2],
    bass: true, texture: 'air', space: 0.75, dark: 2600,
  },
  {
    id: 'paintrap', name: 'Pain Trap', vibe: 'Sad piano · guitar · heartfelt',
    tempos: [[140, 165]], scales: ['minor', 'harmonic'],
    progs: ['classic', 'epic', 'sixFive', 'drift'],
    sevenths: false, ninths: false, rhythm: [0.2, 0.5, 0.3],
    chords: [{ inst: 'piano', style: 'sustain' }, { inst: 'strings', style: 'sustain' }, { inst: 'guitar', style: 'arp' }, { inst: 'harp', style: 'broken' }, { inst: 'piano', style: 'broken' }, { inst: 'cello', style: 'sustain' }],
    leads: ['piano', 'guitar', 'bell', 'harp', 'musicBox', 'kalimba', 'flute', 'panFlute'],
    extras: [{ inst: 'guitar', role: 'arp' }, { inst: 'vox', role: 'chops' }, { inst: 'strings', role: 'pad' }, { inst: 'cello', role: 'answer' }, { inst: 'bell', role: 'answer' }],
    character: [1.2, 1.1, 0.6, 0.6],
    bass: false, texture: null, space: 0.55, dark: 3500,
  },
  {
    id: 'jazzrap', name: 'Jazz Rap', vibe: 'Jazzy · tense · West Coast',
    tempos: [[84, 96], [72, 80]], scales: ['dorian', 'minor'],
    progs: ['minorPlag', 'drift', 'pendulum', 'rise'],
    sevenths: true, ninths: true, rhythm: [0.35, 0.5, 0.15],
    chords: [{ inst: 'rhodes', style: 'stabs' }, { inst: 'piano', style: 'stabs' }, { inst: 'rhodes', style: 'sustain' }, { inst: 'organ', style: 'stabs' }, { inst: 'brass', style: 'sustain' }, { inst: 'piano', style: 'broken' }],
    leads: ['flute', 'piano', 'vox', 'tenorSax', 'sax', 'trumpet', 'muteTrumpet', 'clarinet', 'marimba', 'cello'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'strings', role: 'pad' }, { inst: 'brass', role: 'answer' }, { inst: 'muteTrumpet', role: 'answer' }, { inst: 'tenorSax', role: 'answer' }],
    character: [1, 1, 1.2, 0.5],
    bass: true, texture: 'vinyl', space: 0.4, dark: 2600,
  },
  {
    id: 'guitarrnb', name: 'Guitar R&B', vibe: 'Sultry · falsetto runs · warm',
    tempos: [[64, 78], [130, 142]], scales: ['minor', 'dorian'],
    progs: ['classic', 'drift', 'sixFive', 'epic'],
    sevenths: true, ninths: true, rhythm: [0.45, 0.45, 0.1],
    chords: [{ inst: 'guitar', style: 'arp' }, { inst: 'rhodes', style: 'sustain' }, { inst: 'pad', style: 'sustain' }, { inst: 'harp', style: 'arp' }, { inst: 'glassPad', style: 'sustain' }, { inst: 'guitar', style: 'broken' }],
    leads: ['guitar', 'vox', 'rhodes', 'koto', 'flute', 'bell', 'sax', 'muteTrumpet'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'choir', role: 'pad' }, { inst: 'harp', role: 'arp' }, { inst: 'bell', role: 'answer' }],
    character: [1.2, 1, 0.5, 0.9],
    bass: true, texture: 'air', space: 0.65, dark: 2400,
  },
  {
    id: 'boombap', name: 'Soulful Boom Bap', vibe: 'Dusty · swung · introspective',
    tempos: [[84, 96]], scales: ['minor', 'dorian'],
    progs: ['minorPlag', 'drift', 'classic', 'twoStep'],
    sevenths: true, ninths: false, rhythm: [0.4, 0.5, 0.1],
    chords: [{ inst: 'piano', style: 'sustain' }, { inst: 'rhodes', style: 'stabs' }, { inst: 'piano', style: 'stabs' }, { inst: 'organ', style: 'sustain' }, { inst: 'guitar', style: 'broken' }, { inst: 'harp', style: 'arp' }],
    leads: ['piano', 'vox', 'flute', 'cello', 'muteTrumpet', 'tenorSax', 'sax', 'kalimba'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'strings', role: 'pad' }, { inst: 'cello', role: 'answer' }, { inst: 'organ', role: 'pad' }, { inst: 'brass', role: 'answer' }, { inst: 'muteTrumpet', role: 'answer' }],
    character: [0.8, 1.2, 1.5, 0.4],
    bass: true, texture: 'vinyl', space: 0.45, dark: 2200,
  },
  {
    id: 'chipsoul', name: 'Chipmunk Soul', vibe: 'Soul chops · choirs · horns',
    tempos: [[80, 96], [120, 130]], scales: ['harmonic', 'minor'],
    progs: ['epic', 'classic', 'sixFive', 'phryg'],
    sevenths: false, ninths: false, rhythm: [0.35, 0.45, 0.2],
    chords: [{ inst: 'choir', style: 'sustain' }, { inst: 'strings', style: 'sustain' }, { inst: 'piano', style: 'stabs' }, { inst: 'organ', style: 'sustain' }, { inst: 'brass', style: 'stabs' }, { inst: 'strings', style: 'pulse' }, { inst: 'brass', style: 'pulse' }],
    leads: ['piano', 'bell', 'vox', 'trumpet', 'tenorSax', 'organ', 'cello', 'koto', 'flute'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'choir', role: 'pad' }, { inst: 'bell', role: 'answer' }, { inst: 'brass', role: 'answer' }],
    character: [1, 1.1, 1, 0.8],
    bass: true, texture: 'vinyl', space: 0.7, dark: 3000,
  },
  {
    id: 'wavyrnb', name: 'Wavy R&B', vibe: 'Gliding · melodic · hazy',
    tempos: [[120, 150], [92, 104]], scales: ['minor', 'dorian'],
    progs: ['drift', 'epic', 'pendulum', 'twoStep'],
    sevenths: true, ninths: false, rhythm: [0.3, 0.5, 0.2],
    chords: [{ inst: 'pad', style: 'sustain' }, { inst: 'guitar', style: 'arp' }, { inst: 'choir', style: 'sustain' }, { inst: 'glassPad', style: 'sustain' }, { inst: 'harp', style: 'broken' }, { inst: 'organ', style: 'sustain' }],
    leads: ['wavy', 'flute', 'panFlute', 'guitar', 'rageLead', 'koto', 'kalimba', 'sax'],
    extras: [{ inst: 'vox', role: 'chops' }, { inst: 'guitar', role: 'arp' }, { inst: 'musicBox', role: 'arp' }, { inst: 'bell', role: 'answer' }],
    character: [0.8, 1.2, 0.4, 1.5],
    bass: false, texture: 'air', space: 0.85, dark: 2600,
  },
];

// ---------------------------------------------------------------------------
// Style playbooks: how each sound actually writes melodies. These describe
// production/arranging *techniques* common to each style (rhythm feel, typical
// melodic devices, range, articulation) — not transcriptions of any song.
//
// cells:   one-bar rhythm cells in 16th steps (negative = rest, T = triplet 8th)
// devices: weights for the melodic devices the hook writer can use
//            sigh    falling two-note "sighs", stepping down in pairs
//            pedal   hook that keeps returning to one anchor note
//            arpUp   broken chord-tone ostinato (1-3-5-3 shapes)
//            leap    big leap up (4th/5th+) then a stepwise fall back
//            run     melisma: quick descending runs landing on a long note
//            bounce  triplet groups that repeat a note and flick away
//            stutter re-triggered note (chopped-sample feel) then a jump
//            glide   few long notes that slide to neighbours (portamento)
//            blues   pentatonic call with blue-note scoops
// swing:   delay of off-beat 16ths, as a fraction of a 16th
// range:   max melodic span in semitones · scoop: chromatic scoops into accents
// legato:  notes hold into the next one (vocal-like) instead of short plucks
// ---------------------------------------------------------------------------
const T3 = 4 / 3;
const ARTIST_STYLE = {
  // Underwater R&B: muffled, half-time, lots of space; sighing minor phrases with
  // 9ths, entries just after the beat, long held notes under water.
  underwater: {
    cells: [[-2, 6, 8], [-4, 3, 1, 8], [8, -2, 2, 4], [-6, 2, 8], [4, 4, -2, 6], [-2, 2, 4, 8], [-3, 3, 2, 8]],
    devices: { sigh: 1.5, glide: 0.7, pedal: 0.5, leap: 0.4 }, swing: 0.08, range: 9, scoop: 0.2, legato: 0.7,
  },
  // Psychedelic trap: hypnotic pedal ostinatos around the root and
  // the dark b2, even 8th pulses or slow glides, drenched in reverb.
  psychtrap: {
    cells: [[2, 2, 2, 2, 2, 2, 4], [4, 4, 4, 4], [3, 3, 2, 3, 3, 2], [-2, 2, 2, 2, 8], [T3, T3, T3, T3, T3, T3, 8], [8, 8], [2, 2, 4, 2, 2, 4]],
    devices: { pedal: 1.6, glide: 0.9, stutter: 0.5, sigh: 0.5 }, swing: 0, range: 8, scoop: 0.35, legato: 0.4,
  },
  // Noir synth R&B: driving 8th arps, anticipations that push into the
  // bar, soaring leaps that fall back down.
  noir: {
    cells: [[2, 2, 2, 2, 2, 2, 2, 2], [-2, 2, 2, 4, 6], [3, 3, 2, 4, 4], [2, 4, 2, 8], [-2, 4, 2, 2, 6], [2, 2, 2, 2, 4, 4]],
    devices: { arpUp: 1.3, leap: 1.2, sigh: 0.6 }, swing: 0, range: 12, scoop: 0.1, legato: 0.5,
  },
  // Melodic drill: haunting minor lines with half-step tension (b6→5, b2→1),
  // sliding long notes against bouncy dotted pickups, cinematic space.
  drill: {
    cells: [[3, 3, 2, 8], [-2, 2, 4, 8], [6, 2, 8], [3, 3, 4, -2, 4], [-4, 3, 1, 8], [2, 2, 2, 2, 8]],
    devices: { sigh: 1.4, glide: 1, pedal: 0.8, leap: 0.6 }, swing: 0, range: 8, scoop: 0.25, legato: 0.5,
  },
  // Pain trap: high, sad piano/guitar ostinatos in steady 8ths, the same
  // falling shape repeated over the changing chords.
  paintrap: {
    cells: [[2, 2, 2, 2, 2, 2, 4], [1, 1, 2, 2, 2, 8], [2, 2, 4, 2, 2, 4], [3, 3, 2, 8], [-2, 2, 2, 2, 2, 6], [2, 2, 2, 2, 2, 2, 2, 2]],
    devices: { arpUp: 1.1, run: 1.1, sigh: 0.9 }, swing: 0, range: 10, scoop: 0.1, legato: 0.2,
  },
  // Jazz rap: dorian colour, syncopated off-beat phrases, wider 4th leaps,
  // chromatic/blue approaches, a lazy 16th swing.
  jazzrap: {
    cells: [[3, 1, 2, 2, -2, 6], [-1, 3, 4, -2, 6], [2, 1, 1, 4, -4, 4], [3, 3, -2, 2, 6], [-3, 1, 2, 2, 8], [-2, 1, 1, 2, 2, 8]],
    devices: { blues: 1.1, leap: 0.8, pedal: 0.6, run: 0.5 }, swing: 0.2, range: 12, scoop: 0.55, legato: 0.3,
  },
  // Guitar R&B: falsetto melisma (quick falling runs into long notes),
  // sighs over 9th chords.
  guitarrnb: {
    cells: [[1, 1, 1, 1, 4, 8], [-4, 1, 1, 2, 8], [2, 1, 1, 4, -2, 6], [6, 1, 1, 8], [-2, 1, 1, 1, 1, 2, 8]],
    devices: { run: 1.5, sigh: 1, leap: 0.6 }, swing: 0.06, range: 10, scoop: 0.4, legato: 0.8,
  },
  // Soulful boom bap: dusty swung 16ths, pentatonic phrases with blue scoops,
  // 2-bar sample-like loops that resolve downward.
  boombap: {
    cells: [[3, 3, 2, 4, 4], [-2, 2, 3, 1, 8], [4, 2, 2, 8], [2, 2, 4, -2, 2, 4], [3, 1, 4, 8], [-2, 2, 2, 2, 8]],
    devices: { blues: 1.4, sigh: 1, arpUp: 0.5 }, swing: 0.24, range: 9, scoop: 0.5, legato: 0.5,
  },
  // Chipmunk soul: chopped, re-triggered notes, dramatic leaps,
  // big unison stabs.
  chipsoul: {
    cells: [[2, 2, 2, -2, 8], [1, 1, 2, 4, 8], [2, -2, 2, 2, -2, 6], [1, 1, 1, 1, 4, -4, 4], [4, 4, 8], [2, 2, 2, 2, -4, 4]],
    devices: { stutter: 1.5, leap: 1, sigh: 0.6 }, swing: 0.12, range: 12, scoop: 0.2, legato: 0.2,
  },
  // Wavy R&B: few long notes that slide into neighbours, lazy
  // triplet pickups, dorian brightness.
  wavyrnb: {
    cells: [[6, 2, 8], [-2, 4, 2, 8], [T3, T3, T3, 4, 8], [4, 8, 4], [8, 4, 4], [-4, 4, 8]],
    devices: { glide: 1.5, leap: 0.8, sigh: 0.8 }, swing: 0.05, range: 9, scoop: 0.3, legato: 0.9,
  },
};
// keep every cell exactly one bar long
Object.values(ARTIST_STYLE).forEach(st => {
  st.cells = st.cells.map(c => {
    const sum = c.reduce((a, d) => a + Math.abs(d), 0);
    return sum < 16 - 1e-6 ? [...c, -(16 - sum)] : c;
  }).filter(c => c.reduce((a, d) => a + Math.abs(d), 0) <= 16 + 1e-6);
});
