/* What the tape and the caliper say about the form of the realistic body: how soft, how muscular, how thin.
   The tape gives the size of each site; this gives the shape at that size. All of it is a drawing choice. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const squeeze = (s, most) => most * Math.tanh(s / most);   // less and less, so that extremes still look like a body

// Sizes here are of a body 178 cm tall: others are scaled to it first.
// A fold on a limb of girth ref looks neutral at mid and soft at most. core is the neutral girth without the fat.
export const FOLDS = {
  arm_fold: { at: 60, sites: ["arm_left", "arm_right"], part: "arm", ref: 36, mid: 1.1, most: 3, core: 30 },
  abdomen_fold: { at: 72, sites: ["abdomen"], part: "belly", ref: 90, mid: 1.82, most: 5.5, core: 100 },
  thigh_fold: { at: 92, sites: ["thigh_left", "thigh_right"], part: "thigh", ref: 60, mid: 1.73, most: 5, core: 50 },
};

/* Women carry more fat under the skin at the same look, so their neutral folds are thicker: 16 mm on the arm and 23 on the
   thigh in young women of normal weight (PMC9739157). The other values are chosen by eye. */
const WOMAN = {
  arm_fold: { ref: 31, mid: 1.8, most: 4, core: 25.5 }, abdomen_fold: { ref: 92, mid: 2.1, most: 5.8, core: 95 }, thigh_fold: { ref: 62, mid: 2.6, most: 6, core: 53 },
};
const TYPICAL = { male: { trunk: 293, shoulders: 127, chest: 108, thigh: 62, arm: 36.6, share: .625 }, female: { trunk: 308, shoulders: 113, chest: 102, thigh: 64, arm: 31, share: .6 } };

/* size gives the cm of a site or fold. Returns the amounts of each form, and how much of a longer tape is fat or muscle. */
export function bodyForm(size, second = false, sex = "male") {
  const woman = sex === "female", usual = TYPICAL[woman ? "female" : "male"];
  const amounts = {}, mix = {}, soft = {}, strong = {};
  for (const [name, man] of Object.entries(FOLDS)) {
    const f = woman ? { ...man, ...WOMAN[name] } : man;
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
  const wide = Math.max(0, Math.log((size("abdomen") + size("high_hip") + size("hips")) / usual.trunk)), top = (size("shoulders") / usual.shoulders + size("chest") / usual.chest) / 2 - 1;
  amounts.breast = .45 * soft.belly ** 1.4 * clamp(1 + 3 * top, .4, 1.6);
  amounts.flank = squeeze(.9 * soft.belly + 3 * wide * Math.min(1, 2 * soft.belly), 1.4);   // the handles
  amounts.roll = squeeze(.6 * soft.belly ** 1.4 + 1.5 * wide * Math.min(1, 2 * soft.belly), 1.3);   // folds and hang
  const thick = woman ? 0 : clamp((soft.belly - .55) / .4, 0, 1);
  const hung = Math.max(clamp((wide - .08) / .2, 0, 1) * clamp(2 * soft.belly - .6, 0, 1), thick);       // a large or very soft belly is round more than folded: see drape and round
  if (!woman) amounts.roll *= 1 - .65 * hung;
  if (woman) { amounts.roll *= 1 - .65 * hung; amounts.flank *= 1.9 - .8 * hung; amounts.muscle_arm *= .6; amounts.breast *= .6; }
  amounts.fill = clamp(soft.belly * 2.2, 0, 1.6);
  amounts.fat_face = squeeze(.35 * soft.belly + 3 * wide, 1) * (woman ? 1.4 : 1); amounts.thin_face = .8 * amounts.thin_belly;
  const loose = clamp(.3 + .7 * soft.belly + 4 * wide, 0, 1);
  const chest = clamp(.8 * soft.belly, 0, 1), firm = part => (1 - clamp(soft[part], 0, 1)) * clamp(.35 + .6 * strong[part], 0, 1);
  mix.chest = { fat: chest, muscle: (1 - chest) * clamp(.4 + .6 * strong.belly, 0, 1) };
  const plump = clamp(((soft.belly + soft.arm) / 2 - .45) / .5, 0, 1);        // thick folds: a longer neck tape is fat under the chin, not muscle behind
  const throat = plump * plump * (3 - 2 * plump);
  mix.neck = { fat: throat * (woman ? .25 : .65), soft: throat };      // the neck also gets wider, or it is a column between two shadows
  amounts.chin = throat * clamp(.5 + 2 * wide, .5, 1.3);
  mix.shoulders = { muscle: firm("arm") };
  for (const s of ["left", "right"]) { mix["arm_" + s] = { muscle: firm("arm") }; mix["thigh_" + s] = { muscle: .5 * firm("thigh") }; mix["calf_" + s] = { muscle: firm("thigh") }; }
  if (woman) for (const n of ["arm_left", "arm_right", "shoulders", "chest", "calf_left", "calf_right"]) mix[n].muscle *= .5;
  // Lines of the muscles and the bones under thin skin, drawn with light only.
  const show = (part, k) => clamp(k * amounts[(part[0] === "b" ? "thin_" : "muscle_") + part.slice(1)] * Math.exp(-2 * soft[part.slice(1)]), 0, 1);
  const relief = [show("mbelly", 1), show("bbelly", 1), show("marm", 1), show("mthigh", 1), amounts.roll * (woman ? .9 : 1)];
  // The Realistic model stands differently, and only a soft body gets the rounder belly.
  const thigh = (size("thigh_left") + size("thigh_right")) / 2;       // large by itself, or for these hips
  const large = { thigh: clamp(Math.log(thigh / usual.thigh), 0, .35), full: clamp(1.8 * Math.log(thigh / size("hips") / usual.share), 0, .35) };
  const stance = second ? { ...large, grown: woman ? 0 : wide, belly: clamp(.35 + 1.1 * soft.belly + 2 * wide, 0, 1.3), seat: clamp(1 - 2.2 * Math.max(wide, 0) + 1.5 * Math.min(wide, 0), .3, 1) } : null;
  relief.push(second ? 1 : 0, woman ? Math.min(1, 2 * throat) : 0);      // shade that shows the two halves of the seat, and even light on a soft neck
  const brawn = clamp((strong.arm - .76) / .34, 0, 1);               // a very muscular arm: see makeLimbs
  const mend = woman ? 0 : clamp(Math.max(hung * 2, 10 * wide), 0, 1);      // a belly or hips larger than usual: see spanMiddle
  // The forearm is not measured: it grows by about half as much as an upper arm larger than usual, by fat or by muscle.
  const fore = ["left", "right"].map(s => squeeze(.5 * Math.max(0, Math.log(size("arm_" + s) / usual.arm)), .14));
  return { hung, mend, fore, brawn: brawn * brawn * (3 - 2 * brawn), amounts, mix, relief, layer: loose, stance, large, pose: second ? "upright" : "apart" };
}
