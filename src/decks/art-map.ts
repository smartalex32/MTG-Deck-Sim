import aesi from "../prototypes/tabletop-art/aesi.jpg";
import arcaneSignet from "../prototypes/tabletop-art/arcane-signet.jpg";
import counterspell from "../prototypes/tabletop-art/counterspell.jpg";
import cultivate from "../prototypes/tabletop-art/cultivate.jpg";
import elvishMystic from "../prototypes/tabletop-art/elvish-mystic.jpg";
import evolvingWilds from "../prototypes/tabletop-art/evolving-wilds.jpg";
import forestSunlit from "../prototypes/tabletop-art/forest-sunlit.jpg";
import forest from "../prototypes/tabletop-art/forest.jpg";
import giada from "../prototypes/tabletop-art/giada.jpg";
import island from "../prototypes/tabletop-art/island.jpg";
import krenko from "../prototypes/tabletop-art/krenko.jpg";
import llanowarElves from "../prototypes/tabletop-art/llanowar-elves.jpg";
import muldrotha from "../prototypes/tabletop-art/muldrotha.jpg";
import rampantGrowth from "../prototypes/tabletop-art/rampant-growth.jpg";
import solRing from "../prototypes/tabletop-art/sol-ring.jpg";
import thrasios from "../prototypes/tabletop-art/thrasios.jpg";
import tymna from "../prototypes/tabletop-art/tymna.jpg";
import wilhelt from "../prototypes/tabletop-art/wilhelt.jpg";
import yuriko from "../prototypes/tabletop-art/yuriko.jpg";

const localCardArtByKey: Record<string, string> = {
  aesi,
  "arcane-signet": arcaneSignet,
  counterspell,
  cultivate,
  "elvish-mystic": elvishMystic,
  "evolving-wilds": evolvingWilds,
  "forest-sunlit": forestSunlit,
  forest,
  giada,
  island,
  krenko,
  "llanowar-elves": llanowarElves,
  muldrotha,
  "rampant-growth": rampantGrowth,
  "sol-ring": solRing,
  thrasios,
  tymna,
  wilhelt,
  yuriko,
};

/** Maps a fixture catalog art key to its Vite-bundled local artwork URL. */
export function resolveLocalCardArt(artKey: string | null): string | null {
  if (!artKey) return null;
  return Object.prototype.hasOwnProperty.call(localCardArtByKey, artKey) ? localCardArtByKey[artKey] : null;
}
