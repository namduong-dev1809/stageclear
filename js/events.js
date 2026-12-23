// Two sample events (synthetic). The plan lives only in this tab.
// "private" fields are shown on the page but never returned to the assistant.
// amps = AC input current at 120 V per unit (rating-plate figure, synthetic), never speaker watts.
// zone = which kind of venue circuit the item may use: stage, lighting or foh.

export const EVENTS = {
  friday_band: {
    id: "friday_band",
    title: "Friday indie show: 5-piece band",
    venue: "Cedar Yard",
    date: "2027-01-15",
    start: "20:00",
    end: "23:30",
    fohTargetDbA: 100,
    monitorMixes: 5,
    private: { promoterPhone: "(555) 010-0144", artistFee: "$1,800 guarantee", hotel: "2 rooms, Jan 15" },
    gear: [
      { id: "pa_tops", item: "Powered PA tops (12-inch)", qty: 2, amps: 3.5, circuit: "A", zone: "stage", x: 8, y: 78 },
      { id: "pa_subs", item: "Powered subwoofers (18-inch)", qty: 2, amps: 6.0, circuit: "A", zone: "stage", x: 8, y: 92 },
      { id: "wedges", item: "Powered floor monitors", qty: 4, amps: 1.8, circuit: "B", zone: "stage", x: 50, y: 86 },
      { id: "gtr_amps", item: "Guitar amps", qty: 2, amps: 1.5, circuit: "B", zone: "stage", x: 72, y: 40 },
      { id: "keys", item: "Keyboard rig", qty: 1, amps: 2.0, circuit: "B", zone: "stage", x: 82, y: 62 },
      { id: "bass_rig", item: "Bass rig (to rent)", qty: 1, amps: null, circuit: "C", zone: "stage", needsRental: "backline", x: 28, y: 40 },
      { id: "led_bars", item: "LED wash bars", qty: 8, amps: 0.6, circuit: "L", zone: "lighting", x: 50, y: 8 },
      { id: "playback", item: "Playback laptop + interface", qty: 1, amps: 0.8, circuit: "F", zone: "foh", x: 50, y: 116 },
    ],
    inputs: [
      { name: "Kick", phantom: false }, { name: "Snare", phantom: false }, { name: "Hi-hat", phantom: true },
      { name: "Tom 1", phantom: false }, { name: "Tom 2", phantom: false },
      { name: "Overhead L", phantom: true }, { name: "Overhead R", phantom: true },
      { name: "Bass DI", phantom: true }, { name: "Guitar 1 mic", phantom: false }, { name: "Guitar 2 mic", phantom: false },
      { name: "Keys L (DI)", phantom: true }, { name: "Keys R (DI)", phantom: true },
      { name: "Lead vocal", phantom: false }, { name: "Vocal 2", phantom: false }, { name: "Vocal 3", phantom: false },
      { name: "Vocal 4", phantom: false }, { name: "Playback L", phantom: false }, { name: "Playback R", phantom: false },
    ],
  },
  thursday_talk: {
    id: "thursday_talk",
    title: "Thursday author talk + acoustic duo",
    venue: "Cedar Yard",
    date: "2027-01-14",
    start: "18:30",
    end: "21:00",
    fohTargetDbA: 78,
    monitorMixes: 2,
    private: { promoterPhone: "(555) 010-0178", artistFee: "$400 + book sales", hotel: "none" },
    gear: [
      { id: "pa_tops", item: "Powered PA tops (12-inch)", qty: 2, amps: 3.5, circuit: "A", zone: "stage", x: 8, y: 78 },
      { id: "wedges", item: "Powered floor monitors", qty: 2, amps: 1.8, circuit: "B", zone: "stage", x: 50, y: 86 },
      { id: "led_bars", item: "LED wash bars", qty: 4, amps: 0.6, circuit: "L", zone: "lighting", x: 50, y: 8 },
      { id: "playback", item: "Playback laptop + interface", qty: 1, amps: 0.8, circuit: "F", zone: "foh", x: 50, y: 116 },
    ],
    inputs: [
      { name: "Talk mic", phantom: false }, { name: "Vocal 1", phantom: false }, { name: "Vocal 2", phantom: false },
      { name: "Guitar 1 (DI)", phantom: true }, { name: "Guitar 2 (DI)", phantom: true },
      { name: "Playback L", phantom: false }, { name: "Playback R", phantom: false },
    ],
  },
};
