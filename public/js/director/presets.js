// One-tap "moments": combine an effect, a sound, a text and a look.
// Edit freely: each preset is just data.
//   effects:  petals | akshat | confetti | fireworks | balloons | hearts | sparkles
//   sounds:   ids from synth.js VOICES (played in order, with optional delay in ms)
//   text:     big animated text; '{event}' is replaced with the event title
//   overlays: turn persistent overlays on
//   look:     colour look from compositor.js LOOKS
export const PRESETS = [
  { id: 'entry', name: 'Grand entry', emoji: '🚪', key: 'z',
    effects: ['petals'], sounds: [['shankh', 0]], text: '{event}' },
  { id: 'puja', name: 'Puja begins', emoji: '🙏', key: 'x',
    effects: ['sparkles'], sounds: [['shankh', 0], ['bell', 3200]], overlays: ['toran', 'diyas'], look: 'warm' },
  { id: 'aarti', name: 'Aarti', emoji: '🪔', key: 'c',
    effects: ['sparkles'], sounds: [['ghanti', 0]], overlays: ['diyas'], look: 'warm' },
  { id: 'milk', name: 'Milk boils over', emoji: '🥛', key: 'v',
    effects: ['confetti', 'petals'], sounds: [['dhol', 0]], text: 'Shubh Aarambh!' },
  { id: 'blessings', name: 'Blessings', emoji: '🌾', key: 'b',
    effects: ['akshat'], sounds: [['bell', 0]], text: 'Aashirwad 🙏' },
  { id: 'celebrate', name: 'Celebration', emoji: '🎉', key: 'n',
    effects: ['confetti', 'fireworks'], sounds: [['airhorn', 0], ['applause', 900]] },
  { id: 'tada', name: 'Ta-da!', emoji: '✨', key: 'm',
    effects: ['sparkles'], sounds: [['tada', 0]] },
  { id: 'love', name: 'Sweet moment', emoji: '❤️', key: ',',
    effects: ['hearts'], sounds: [['ding', 0]] },
  { id: 'birthday', name: 'Birthday', emoji: '🎂', key: '.',
    effects: ['balloons', 'confetti'], sounds: [['tada', 0], ['applause', 1500]], text: 'Happy Birthday!' },
  { id: 'oops', name: 'Oops!', emoji: '😅', key: '/',
    effects: [], sounds: [['trombone', 0]], text: 'Oops! 😅' },
];

export const QUICK_TEXTS = [
  'Shubh Griha Pravesh', 'Welcome Home!', 'Shubh Aarambh!', 'Jai Shri Ganesh 🙏',
  'Congratulations!', 'Happy Birthday!', 'Happy Anniversary!', 'Thank you for joining! 🙏',
];
