// The usual names of the animation numbers MUGEN reserves. Source: the MUGEN
// 1.0 documentation (2009), docs/air.html, "Character Reserved Action
// Numbers" (the numbers, the English wording and the "optional" marks), which
// Ikemen GO follows: its data/common1.cns.zss switches to the same numbers
// (changeAnim to 5050 in state 5050, to 5110 + n in state 5110) and its
// data/common.air defines action 5300 (read in its source tree, ref 54d4148). The 5xxx "hit up"
// variants (5051, 5061, 5081, 5101, 5111, 5161, 5171) are the documentation's second table, "Optional Hit Up animations".
// A number the documentation does not list (an attack, a special move, a
// helper's animation) has no usual name: only the hundred it falls in.
// 181 to 189, the documentation's further wins, are not listed one by one.
import { t } from "../i18n/i18n.ts";

export type ReservedGroup =
  | "stance"
  | "jump"
  | "run"
  | "guard"
  | "match"
  | "hit"
  | "fall";

export interface ReservedAnimation {
  number: number;
  /** Key of the name under `animationNames` in the catalogs. */
  id: string;
  group: ReservedGroup;
  /** The English name, also the catalog's: what shows before the catalogs load. */
  english: string;
}

export const RESERVED_ANIMATIONS: readonly ReservedAnimation[] = [
  { number: 0, id: "standing", group: "stance", english: "Standing" },
  { number: 5, id: "standTurn", group: "stance", english: "Turning, standing" },
  {
    number: 6,
    id: "crouchTurn",
    group: "stance",
    english: "Turning, crouching",
  },
  {
    number: 10,
    id: "standToCrouch",
    group: "stance",
    english: "Standing to crouching",
  },
  { number: 11, id: "crouching", group: "stance", english: "Crouching" },
  {
    number: 12,
    id: "crouchToStand",
    group: "stance",
    english: "Crouching to standing",
  },
  {
    number: 20,
    id: "walkForward",
    group: "stance",
    english: "Walking forwards",
  },
  {
    number: 21,
    id: "walkBackward",
    group: "stance",
    english: "Walking backwards",
  },
  {
    number: 40,
    id: "jumpStart",
    group: "jump",
    english: "Jump start, on the ground",
  },
  {
    number: 41,
    id: "jumpUp",
    group: "jump",
    english: "Jumping, neutral, going up",
  },
  {
    number: 42,
    id: "jumpForwardUp",
    group: "jump",
    english: "Jumping forwards, going up",
  },
  {
    number: 43,
    id: "jumpBackUp",
    group: "jump",
    english: "Jumping backwards, going up",
  },
  {
    number: 44,
    id: "jumpDown",
    group: "jump",
    english: "Jumping, neutral, coming down",
  },
  {
    number: 45,
    id: "jumpForwardDown",
    group: "jump",
    english: "Jumping forwards, coming down",
  },
  {
    number: 46,
    id: "jumpBackDown",
    group: "jump",
    english: "Jumping backwards, coming down",
  },
  { number: 47, id: "jumpLanding", group: "jump", english: "Landing" },
  {
    number: 100,
    id: "runForward",
    group: "run",
    english: "Running or hopping forwards",
  },
  { number: 105, id: "hopBack", group: "run", english: "Hopping backwards" },
  {
    number: 120,
    id: "guardStartStand",
    group: "guard",
    english: "Starting to guard, standing",
  },
  {
    number: 121,
    id: "guardStartCrouch",
    group: "guard",
    english: "Starting to guard, crouching",
  },
  {
    number: 122,
    id: "guardStartAir",
    group: "guard",
    english: "Starting to guard, in the air",
  },
  {
    number: 130,
    id: "guardStand",
    group: "guard",
    english: "Guarding, standing",
  },
  {
    number: 131,
    id: "guardCrouch",
    group: "guard",
    english: "Guarding, crouching",
  },
  {
    number: 132,
    id: "guardAir",
    group: "guard",
    english: "Guarding, in the air",
  },
  {
    number: 140,
    id: "guardStopStand",
    group: "guard",
    english: "Ending the guard, standing",
  },
  {
    number: 141,
    id: "guardStopCrouch",
    group: "guard",
    english: "Ending the guard, crouching",
  },
  {
    number: 142,
    id: "guardStopAir",
    group: "guard",
    english: "Ending the guard, in the air",
  },
  {
    number: 150,
    id: "guardHitStand",
    group: "guard",
    english: "Guarding a hit, standing",
  },
  {
    number: 151,
    id: "guardHitCrouch",
    group: "guard",
    english: "Guarding a hit, crouching",
  },
  {
    number: 152,
    id: "guardHitAir",
    group: "guard",
    english: "Guarding a hit, in the air",
  },
  { number: 170, id: "lose", group: "match", english: "Losing the round" },
  {
    number: 175,
    id: "timeOver",
    group: "match",
    english: "Time over, drawn game",
  },
  { number: 180, id: "win", group: "match", english: "Winning the round" },
  { number: 190, id: "intro", group: "match", english: "Intro" },
  { number: 195, id: "taunt", group: "match", english: "Taunt" },
  {
    number: 5500,
    id: "continueScreen",
    group: "match",
    english: "Continue screen",
  },
  {
    number: 5510,
    id: "continueYes",
    group: "match",
    english: "Continue screen, yes",
  },
  {
    number: 5520,
    id: "continueNo",
    group: "match",
    english: "Continue screen, no",
  },
  {
    number: 5000,
    id: "hitHighLight",
    group: "hit",
    english: "Hit high, light, standing or in the air",
  },
  {
    number: 5001,
    id: "hitHighMedium",
    group: "hit",
    english: "Hit high, medium, standing or in the air",
  },
  {
    number: 5002,
    id: "hitHighHard",
    group: "hit",
    english: "Hit high, hard, standing or in the air",
  },
  {
    number: 5005,
    id: "recoverHighLight",
    group: "hit",
    english: "Recovering from a high hit, light, standing",
  },
  {
    number: 5006,
    id: "recoverHighMedium",
    group: "hit",
    english: "Recovering from a high hit, medium, standing",
  },
  {
    number: 5007,
    id: "recoverHighHard",
    group: "hit",
    english: "Recovering from a high hit, hard, standing",
  },
  {
    number: 5010,
    id: "hitLowLight",
    group: "hit",
    english: "Hit low, light, standing or in the air",
  },
  {
    number: 5011,
    id: "hitLowMedium",
    group: "hit",
    english: "Hit low, medium, standing or in the air",
  },
  {
    number: 5012,
    id: "hitLowHard",
    group: "hit",
    english: "Hit low, hard, standing or in the air",
  },
  {
    number: 5015,
    id: "recoverLowLight",
    group: "hit",
    english: "Recovering from a low hit, light, standing",
  },
  {
    number: 5016,
    id: "recoverLowMedium",
    group: "hit",
    english: "Recovering from a low hit, medium, standing",
  },
  {
    number: 5017,
    id: "recoverLowHard",
    group: "hit",
    english: "Recovering from a low hit, hard, standing",
  },
  {
    number: 5020,
    id: "hitCrouchLight",
    group: "hit",
    english: "Hit, light, crouching",
  },
  {
    number: 5021,
    id: "hitCrouchMedium",
    group: "hit",
    english: "Hit, medium, crouching",
  },
  {
    number: 5022,
    id: "hitCrouchHard",
    group: "hit",
    english: "Hit, hard, crouching",
  },
  {
    number: 5025,
    id: "recoverCrouchLight",
    group: "hit",
    english: "Recovering from a hit, light, crouching",
  },
  {
    number: 5026,
    id: "recoverCrouchMedium",
    group: "hit",
    english: "Recovering from a hit, medium, crouching",
  },
  {
    number: 5027,
    id: "recoverCrouchHard",
    group: "hit",
    english: "Recovering from a hit, hard, crouching",
  },
  {
    number: 5030,
    id: "hitBack",
    group: "hit",
    english: "Hit from behind, standing or in the air",
  },
  {
    number: 5035,
    id: "hitTransition",
    group: "hit",
    english: "Hit transition, standing or in the air",
  },
  {
    number: 5040,
    id: "airRecover",
    group: "fall",
    english: "Recovering in the air",
  },
  { number: 5050, id: "airFall", group: "fall", english: "Falling" },
  { number: 5051, id: "airFallUp", group: "fall", english: "Falling, hit up" },
  {
    number: 5060,
    id: "airFallDown",
    group: "fall",
    english: "Falling, coming down",
  },
  {
    number: 5061,
    id: "airFallDownUp",
    group: "fall",
    english: "Coming down from a hit up",
  },
  { number: 5070, id: "tripped", group: "fall", english: "Tripped" },
  {
    number: 5080,
    id: "lieHitStay",
    group: "fall",
    english: "Hit while lying down, staying down",
  },
  {
    number: 5081,
    id: "lieHitStayUp",
    group: "fall",
    english: "Hit while lying down, staying down, hit up",
  },
  {
    number: 5090,
    id: "lieHitUp",
    group: "fall",
    english: "Hit while lying down, sent up into the air",
  },
  {
    number: 5100,
    id: "groundHit",
    group: "fall",
    english: "Hitting the ground after a fall",
  },
  {
    number: 5101,
    id: "groundBounceUp",
    group: "fall",
    english: "Bouncing from the ground into the air, hit up",
  },
  { number: 5110, id: "lieDown", group: "fall", english: "Lying down" },
  {
    number: 5111,
    id: "lieDownUp",
    group: "fall",
    english: "Lying down, hit up",
  },
  {
    number: 5120,
    id: "getUp",
    group: "fall",
    english: "Getting up from lying down",
  },
  {
    number: 5140,
    id: "lieDead",
    group: "fall",
    english: "Lying dead, first rounds",
  },
  {
    number: 5150,
    id: "lieDeadFinal",
    group: "fall",
    english: "Lying dead, final round",
  },
  {
    number: 5160,
    id: "bounce",
    group: "fall",
    english: "Bouncing into the air",
  },
  {
    number: 5161,
    id: "bounceUp",
    group: "fall",
    english: "Bouncing into the air, hit up",
  },
  {
    number: 5170,
    id: "bounceGroundHit",
    group: "fall",
    english: "Hitting the ground after a bounce",
  },
  {
    number: 5171,
    id: "bounceGroundHitUp",
    group: "fall",
    english: "Hitting the ground after a bounce, hit up",
  },
  {
    number: 5200,
    id: "fallRecoverNear",
    group: "fall",
    english: "Recovering from a fall, near the ground",
  },
  {
    number: 5210,
    id: "fallRecoverAir",
    group: "fall",
    english: "Recovering from a fall, in mid-air",
  },
  { number: 5300, id: "dizzy", group: "fall", english: "Dizzy" },
];

const BY_NUMBER = new Map<number, ReservedAnimation>(
  RESERVED_ANIMATIONS.map((entry) => [entry.number, entry]),
);

export function reservedAnimation(
  number: number,
): ReservedAnimation | undefined {
  return BY_NUMBER.get(number);
}

/** The usual name of an animation number, in the current language. */
export function animationName(number: number): string | undefined {
  const entry = BY_NUMBER.get(number);
  if (entry === undefined) return undefined;
  return t(`animationNames.${entry.id}`, entry.english);
}

const BLOCK_SIZE = 100;

/** The hundred a number falls in, which groups the numbers without a usual name. */
export function animationBlock(number: number): { from: number; to: number } {
  const from = Math.floor(number / BLOCK_SIZE) * BLOCK_SIZE;
  return { from, to: from + BLOCK_SIZE - 1 };
}
