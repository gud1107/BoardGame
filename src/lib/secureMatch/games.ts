import type { SecureGameDef } from "./core";
import { liarSecure } from "@/games/liarGame/secure";
import { lanternSecure } from "@/games/lanternKeepers/secure";
import { fogSecure } from "@/games/fogManor/secure";
import { cctvSecure } from "@/games/cctvAlibi/secure";
import { examSecure } from "@/games/cheatExam/secure";
import { anchorSecure } from "@/games/anchorDrop/secure";
import { duelSecure } from "@/games/diamondDuel/secure";
import { oneLetterSecure } from "@/games/oneLetterOff/secure";
import { caveSecure } from "@/games/dokkaebiCave/secure";
import { bandSecure } from "@/games/blindfoldBand/secure";
import { brewSecure } from "@/games/herbalBrew/secure";
import { gardenSecure } from "@/games/fireflyGarden/secure";
import { alleySecure } from "@/games/alleyMap/secure";
import { cipherSecure } from "@/games/cipherWords/secure";
import { ropeSecure } from "@/games/ropeUntangle/secure";
import { shadowSecure } from "@/games/shadowSculptor/secure";
import { roboSecure } from "@/games/roboVacuum/secure";
import { sealSecure } from "@/games/sealBreakers/secure";
import { clapSecure } from "@/games/zodiacClap/secure";
import { dreamSecure } from "@/games/dreamSketchbook/secure";
import { oneSecure } from "@/games/oneCard/secure";
import { villageSecure } from "@/games/moonlessVillage/secure";
import { tigerSecure } from "@/games/tigerPass/secure";
import { veilSecure } from "@/games/veilOfIgnorance/secure";
import { freqSecure } from "@/games/mindFrequency/secure";
import { elevatorSecure } from "@/games/horrorElevator/secure";

/** Games whose online matches can run server-authoritative. Add an entry per migrated game. */
export const SECURE_GAMES: Record<string, SecureGameDef<unknown, unknown>> = {
  "liar-game": liarSecure as unknown as SecureGameDef<unknown, unknown>,
  "lantern-keepers": lanternSecure as unknown as SecureGameDef<unknown, unknown>,
  "fog-manor": fogSecure as unknown as SecureGameDef<unknown, unknown>,
  "cctv-alibi": cctvSecure as unknown as SecureGameDef<unknown, unknown>,
  "cheat-exam": examSecure as unknown as SecureGameDef<unknown, unknown>,
  "anchor-drop": anchorSecure as unknown as SecureGameDef<unknown, unknown>,
  "diamond-duel": duelSecure as unknown as SecureGameDef<unknown, unknown>,
  "one-letter-off": oneLetterSecure as unknown as SecureGameDef<unknown, unknown>,
  "dokkaebi-cave": caveSecure as unknown as SecureGameDef<unknown, unknown>,
  "blindfold-band": bandSecure as unknown as SecureGameDef<unknown, unknown>,
  "herbal-brew": brewSecure as unknown as SecureGameDef<unknown, unknown>,
  "firefly-garden": gardenSecure as unknown as SecureGameDef<unknown, unknown>,
  "alley-map": alleySecure as unknown as SecureGameDef<unknown, unknown>,
  "cipher-words": cipherSecure as unknown as SecureGameDef<unknown, unknown>,
  "rope-untangle": ropeSecure as unknown as SecureGameDef<unknown, unknown>,
  "shadow-sculptor": shadowSecure as unknown as SecureGameDef<unknown, unknown>,
  "robo-vacuum": roboSecure as unknown as SecureGameDef<unknown, unknown>,
  "seal-breakers": sealSecure as unknown as SecureGameDef<unknown, unknown>,
  "one-card": oneSecure as unknown as SecureGameDef<unknown, unknown>,
  "dream-sketchbook": dreamSecure as unknown as SecureGameDef<unknown, unknown>,
  "zodiac-clap": clapSecure as unknown as SecureGameDef<unknown, unknown>,
  "moonless-village": villageSecure as unknown as SecureGameDef<unknown, unknown>,
  "tiger-pass": tigerSecure as unknown as SecureGameDef<unknown, unknown>,
  "veil-of-ignorance": veilSecure as unknown as SecureGameDef<unknown, unknown>,
  "mind-frequency": freqSecure as unknown as SecureGameDef<unknown, unknown>,
  "horror-elevator": elevatorSecure as unknown as SecureGameDef<unknown, unknown>,
};
