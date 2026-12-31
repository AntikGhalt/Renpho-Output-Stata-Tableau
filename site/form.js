/* What the tape and the caliper say about the form of the realistic body: how soft, how muscular, how thin.
   The tape gives the size of each site; this gives the shape at that size. All of it is a drawing choice. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const squeeze = (s, most) => most * Math.tanh(s / most);   // less and less, so that extremes still look like a body

// A fold on a limb of girth ref looks neutral at mid and soft at most. core is the neutral girth without the fat.
export const FOLDS = {
  arm_fold: { at: [-1, 60], sites: ["arm_left", "arm_right"], part: "arm", ref: 36, mid: 1.1, most: 3, core: 30 },
  abdomen_fold: { at: [-1, 80], sites: ["abdomen"], part: "belly", ref: 90, mid: 1.82, most: 5.5, core: 100 },
  thigh_fold: { at: [1, 122], sites: ["thigh_left", "thigh_right"], part: "thigh", ref: 60, mid: 1.73, most: 5, core: 50 },
};

/* size gives the cm of a site or fold. Returns the amounts of each form, and how much of a longer tape is fat or muscle. */
export function bodyForm(size, second = false) {
  const amounts = {}, mix = {}, soft = {}, strong = {};
  for (const [name, f] of Object.entries(FOLDS)) {
    const girth = f.sites.reduce((t, k) => t + size(k), 0) / f.sites.length, fold = size(name);
    const fat = squeeze(Math.log(fold / girth * f.ref / f.mid) / Math.log(f.most / f.mid), 1.5);
    const core = f.part === "belly" ? size("chest") - Math.PI * .6 * fold : girth - Math.PI * fold;
    const muscle = squeeze(Math.log(Math.max(core, f.core * .4) / f.core) / Math.log(1.2), 1.4);
    const wet = soft[f.part] = Math.max(fat, 0), dry = Math.max(-fat, 0), share = 1 / (1 + Math.exp(-3 * muscle));
    strong[f.part] = muscle;
    amounts["fat_" + f.part] = wet;                 // under little fat, muscles show if they are there, and bones if not
    amounts["muscle_" + f.part] = Math.min(1.2, .75 * dry * share + .6 * Math.max(muscle, 0) * Math.exp(-1.2 * wet));
    amounts["thin_" + f.part] = Math.min(1.1, .8 * dry * (1 - share) + .6 * Math.max(-muscle, 0) * Math.exp(-1.2 * wet));
  }
  const wide = Math.max(0, Math.log((size("abdomen") + size("high_hip") + size("hips")) / 293)), top = (size("shoulders") / 127 + size("chest") / 108) / 2 - 1;
  amounts.breast = .45 * soft.belly ** 1.4 * clamp(1 + 3 * top, .4, 1.6);
  amounts.flank = squeeze(.9 * soft.belly + 3 * wide * Math.min(1, 2 * soft.belly), 1.4);   // the handles
  const roll = amounts.roll = squeeze(.6 * soft.belly ** 1.4 + 1.5 * wide * Math.min(1, 2 * soft.belly), 1.3);   // folds and hang
  amounts.fill = clamp(soft.belly * 2.2, 0, 1.6);
  amounts.fat_face = squeeze(.35 * soft.belly + 3 * wide, 1); amounts.thin_face = .8 * amounts.thin_belly;
  const loose = clamp(.3 + .7 * soft.belly + 4 * wide, 0, 1);
  const chest = clamp(.8 * soft.belly, 0, 1), firm = part => (1 - clamp(soft[part], 0, 1)) * clamp(.35 + .6 * strong[part], 0, 1);
  mix.chest = { fat: chest, muscle: (1 - chest) * clamp(.4 + .6 * strong.belly, 0, 1) };
  mix.shoulders = { muscle: firm("arm") };
  for (const s of ["left", "right"]) { mix["arm_" + s] = { muscle: firm("arm") }; mix["thigh_" + s] = { muscle: .5 * firm("thigh") }; mix["calf_" + s] = { muscle: firm("thigh") }; }
  // Lines of the muscles and the bones under thin skin, drawn with light only.
  const show = (part, k) => clamp(k * amounts[(part[0] === "b" ? "thin_" : "muscle_") + part.slice(1)] * Math.exp(-2 * soft[part.slice(1)]), 0, 1);
  const relief = [show("mbelly", 1), show("bbelly", 1), show("marm", 1), show("mthigh", 1), roll];
  // The Realistic model stands differently, and only a soft body gets the rounder belly.
  const thigh = (size("thigh_left") + size("thigh_right")) / 2;       // large by itself, or for these hips
  const large = { thigh: clamp(Math.log(thigh / 62), 0, .35), full: clamp(1.8 * Math.log(thigh / size("hips") / .625), 0, .35) };
  const stance = second ? { ...large, belly: clamp(.35 + 1.1 * soft.belly + 2 * wide, 0, 1.3), seat: clamp(1 - 2.2 * Math.max(wide, 0) + 1.5 * Math.min(wide, 0), .3, 1) } : null;
  if (second) relief.push(1);                       // shade that shows the two halves of the seat
  return { amounts, mix, relief, layer: loose, stance, large, pose: second ? "upright" : "apart" };
}
