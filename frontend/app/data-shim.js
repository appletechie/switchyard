/* SWITCHYARD — data-shim.js
   The reused v7 sprite engine (js/assets.js) recolors a body by looking up
   DATA.AGENT[id].color. v7 shipped a giant 17-agent roster (data.js); the real
   harness has no fixed roster — each user-created agent registers itself here.
   This is the ONLY thing assets.js needs from the old data layer. */
'use strict';

const DATA = { AGENT: {} };

/* register (or recolor) an agent so the sprite engine can tint its suit */
function registerAgent(id, color) {
  DATA.AGENT[id] = { id, color: color || '#5ad0ff' };
  return DATA.AGENT[id];
}

/* SKIN REGISTRY — each agent picks a skin (a natively-colored sprite set) at
   creation. assets.js drawBody maps agent.skin -> DATA.SKINS[skin].set -> the
   manifest's "<set>.<state>.<dir>" frames. ADDITIVE: new skins = new entries
   here + a matching sprite set in assets/sprites/manifest.json. `scale` is the
   per-set downscale applied at tint time (crew sprites render on a 92px canvas). */
DATA.SKINS = {
  blank: {"name":"Cadet","set":"approved_android","scale":0.25,"sourceStandingHeight":76},
  astronaut: {"name":"Pilot","set":"approved_signal_01","scale":0.25,"sourceStandingHeight":76},
  robot: {"name":"Relay","set":"approved_signal_02","scale":0.25,"sourceStandingHeight":76},
  crthead: {"name":"Monitor","set":"approved_signal_03","scale":0.25,"sourceStandingHeight":76},
  alien: {"name":"Scout","set":"approved_signal_04","scale":0.25,"sourceStandingHeight":76},
  ultron: {"name":"Overseer","set":"approved_signal_05","scale":0.25,"sourceStandingHeight":76},
  skeleton: {"name":"Signal 07","set":"approved_signal_06","scale":0.25,"sourceStandingHeight":76},
  plaguedoctor: {"name":"Signal 08","set":"approved_signal_07","scale":0.25,"sourceStandingHeight":76},
  secretagent: {"name":"Signal 09","set":"approved_signal_08","scale":0.25,"sourceStandingHeight":76},
  voidwizard: {"name":"Signal 10","set":"approved_signal_09","scale":0.25,"sourceStandingHeight":76},
  xenomorph: {"name":"Signal 11","set":"approved_signal_10","scale":0.25,"sourceStandingHeight":76},
  robocop: {"name":"Signal 12","set":"approved_signal_11","scale":0.25,"sourceStandingHeight":76},
  masterchief: {"name":"Signal 13","set":"approved_signal_12","scale":0.25,"sourceStandingHeight":76},
  grimreaper: {"name":"Signal 14","set":"approved_signal_13","scale":0.25,"sourceStandingHeight":76},
  crewmate: {"name":"Signal 15","set":"approved_signal_14","scale":0.25,"sourceStandingHeight":76},
  bear: {"name":"Signal 16","set":"approved_signal_15","scale":0.25,"sourceStandingHeight":76},
  pepe: {"name":"Signal 17","set":"approved_signal_16","scale":0.25,"sourceStandingHeight":76},
  capybara: {"name":"Signal 18","set":"approved_signal_17","scale":0.25,"sourceStandingHeight":76},
  vaultboy: {"name":"Signal 19","set":"approved_signal_18","scale":0.25,"sourceStandingHeight":76},
  station_minion: {"name":"Signal 20","set":"approved_signal_19","scale":0.25,"sourceStandingHeight":76},
  blank_blue: {"name":"Signal 21","set":"approved_signal_20","scale":0.25,"sourceStandingHeight":76},
  blank_green: {"name":"Signal 22","set":"approved_signal_21","scale":0.25,"sourceStandingHeight":76},
  blank_red: {"name":"Signal 23","set":"approved_signal_22","scale":0.25,"sourceStandingHeight":76},
  blank_amber: {"name":"Signal 24","set":"approved_signal_23","scale":0.25,"sourceStandingHeight":76},
  heisenberg: {"name":"Signal 25","set":"approved_signal_24","scale":0.25,"sourceStandingHeight":76},
  endoskeleton: {"name":"Signal 26","set":"approved_signal_25","scale":0.25,"sourceStandingHeight":76},
  ultrondroid: {"name":"Signal 27","set":"approved_signal_26","scale":0.25,"sourceStandingHeight":76},
  samaltman: {"name":"Signal 28","set":"approved_signal_27","scale":0.25,"sourceStandingHeight":76},
  dario: {"name":"Signal 29","set":"approved_signal_28","scale":0.25,"sourceStandingHeight":76},
  freddyfazbear: {"name":"Signal 30","set":"approved_signal_29","scale":0.25,"sourceStandingHeight":76},
  ghostface: {"name":"Signal 31","set":"approved_signal_30","scale":0.25,"sourceStandingHeight":76},
  morpheus: {"name":"Signal 32","set":"approved_signal_31","scale":0.25,"sourceStandingHeight":76},
  ricksanchez: {"name":"Signal 33","set":"approved_signal_32","scale":0.25,"sourceStandingHeight":76},
  ninjaturtle: {"name":"Signal 34","set":"approved_signal_33","scale":0.25,"sourceStandingHeight":76},
  pikachu: {"name":"Signal 35","set":"approved_signal_34","scale":0.41304347826086957,"sourceStandingHeight":46},
  caseyjones: {"name":"Signal 36","set":"approved_signal_35","scale":0.25,"sourceStandingHeight":76},
  finn: {"name":"Signal 37","set":"approved_signal_36","scale":0.25,"sourceStandingHeight":76},
  baddie: {"name":"Signal 38","set":"approved_signal_37","scale":0.25,"sourceStandingHeight":76},
  candyprincess: {"name":"Signal 39","set":"approved_signal_38","scale":0.25,"sourceStandingHeight":76},
  bunnycutie: {"name":"Signal 40","set":"approved_signal_39","scale":0.25,"sourceStandingHeight":76},
  tylerdurden: {"name":"Signal 41","set":"approved_signal_40","scale":0.25,"sourceStandingHeight":76},
  tonymontana: {"name":"Signal 42","set":"approved_signal_41","scale":0.25,"sourceStandingHeight":76},
  gothgirl: {"name":"Signal 43","set":"approved_signal_42","scale":0.25,"sourceStandingHeight":76},
  bikini: {"name":"Signal 44","set":"approved_signal_43","scale":0.25,"sourceStandingHeight":76},
  catwoman: {"name":"Signal 45","set":"approved_signal_44","scale":0.25,"sourceStandingHeight":76},
  animegirl: {"name":"Signal 46","set":"approved_signal_45","scale":0.25,"sourceStandingHeight":76},
  harrypotter: {"name":"Signal 47","set":"approved_signal_46","scale":0.25,"sourceStandingHeight":76},
  rickybobby: {"name":"Signal 48","set":"approved_signal_47","scale":0.25,"sourceStandingHeight":76},
  catinthehat: {"name":"Signal 49","set":"approved_signal_48","scale":0.25,"sourceStandingHeight":76},
  reptilian: {"name":"Signal 50","set":"approved_signal_49","scale":0.25,"sourceStandingHeight":76},
  elonmusk: {"name":"Signal 51","set":"approved_signal_50","scale":0.25,"sourceStandingHeight":76},
  austinpowers: {"name":"Signal 52","set":"approved_signal_51","scale":0.25,"sourceStandingHeight":76},
  drevil: {"name":"Signal 53","set":"approved_signal_52","scale":0.25,"sourceStandingHeight":76},
  yellowminion: {"name":"Signal 54","set":"approved_signal_53","scale":0.25,"sourceStandingHeight":76},
};
// Keep the retired duplicate readable in old saves without offering it in the picker.
Object.defineProperty(DATA.SKINS, 'minionchar', { value: DATA.SKINS.station_minion });
DATA.DEFAULT_SKIN = 'blank';
