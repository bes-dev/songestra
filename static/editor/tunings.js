// MIDI pitches from the highest string to the lowest.
export const TUNINGS = {
  "Standard (EADGBE)": [64, 59, 55, 50, 45, 40],
  "Drop D": [64, 59, 55, 50, 45, 38],
  "Double Drop D": [62, 59, 55, 50, 45, 38],
  DADGAD: [62, 57, 55, 50, 45, 38],
  "Open G": [62, 59, 55, 50, 43, 38],
  "Open D": [62, 57, 54, 50, 45, 38],
  "Open E": [64, 59, 56, 52, 47, 40],
  "Open C": [64, 60, 55, 48, 43, 36],
  "Half step down (Eb)": [63, 58, 54, 49, 44, 39],
  "Whole step down (D)": [62, 57, 53, 48, 43, 38],
  "7 string": [64, 59, 55, 50, 45, 40, 35],
  "8 string": [64, 59, 55, 50, 45, 40, 35, 30],
  "4-string bass": [43, 38, 33, 28],
  "5-string bass": [43, 38, 33, 28, 23],
  "5-string banjo (open G)": [62, 59, 55, 50, 67],
  Ukulele: [69, 64, 60, 67],
};

// General MIDI programs.
export const INSTRUMENTS = {
  "Acoustic (nylon)": 24,
  "Acoustic (steel)": 25,
  "Electric (jazz)": 26,
  "Electric (clean)": 27,
  "Electric (muted)": 28,
  Overdrive: 29,
  Distortion: 30,
  "Bass (acoustic)": 32,
  "Bass (finger)": 33,
  "Bass (pick)": 34,
  Piano: 0,
  Banjo: 105,
};

// Keep common guitar patches first, then offer the rest in GM program order.
const programs = [
  "Grand piano|Bright piano|Electric grand|Honky-tonk|Electric piano 1|Electric piano 2|Harpsichord|Clavinet",
  "Celesta|Glockenspiel|Music box|Vibraphone|Marimba|Xylophone|Tubular bells|Dulcimer",
  "Drawbar organ|Percussive organ|Rock organ|Church organ|Reed organ|Accordion|Harmonica|Tango accordion",
  "Nylon guitar|Steel guitar|Jazz guitar|Clean guitar|Muted guitar|Overdrive guitar|Distorted guitar|Guitar harmonics",
  "Acoustic bass|Finger bass|Pick bass|Fretless bass|Slap bass 1|Slap bass 2|Synth bass 1|Synth bass 2",
  "Violin|Viola|Cello|Contrabass|Tremolo strings|Pizzicato strings|Harp|Timpani",
  "String ensemble 1|String ensemble 2|Synth strings 1|Synth strings 2|Choir Aahs|Voice Oohs|Synth voice|Orchestra hit",
  "Trumpet|Trombone|Tuba|Muted trumpet|French horn|Brass section|Synth brass 1|Synth brass 2",
  "Soprano sax|Alto sax|Tenor sax|Baritone sax|Oboe|English horn|Bassoon|Clarinet",
  "Piccolo|Flute|Recorder|Pan flute|Blown bottle|Shakuhachi|Whistle|Ocarina",
  "Square lead|Saw lead|Calliope|Chiff lead|Charang|Voice lead|Fifths lead|Bass + lead",
  "New age pad|Warm pad|Polysynth|Choir pad|Bowed pad|Metallic pad|Halo pad|Sweep pad",
  "Rain|Soundtrack|Crystal|Atmosphere|Brightness|Goblins|Echoes|Sci-fi",
  "Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai",
  "Tinkle bell|Agogo|Steel drums|Woodblock|Taiko|Melodic tom|Synth drum|Reverse cymbal",
  "Fret noise|Breath|Seashore|Bird|Telephone|Helicopter|Applause|Gunshot",
].flatMap((group) => group.split("|"));
const featured = new Set(Object.values(INSTRUMENTS));
programs.forEach((name, index) => {
  if (!featured.has(index)) INSTRUMENTS[name] = index;
});
