import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import fr from "../i18n/fr.json";
import {
  RESERVED_ANIMATIONS,
  animationBlock,
  reservedAnimation,
} from "./animation-names.ts";

describe("reservedAnimation", () => {
  it("names the numbers MUGEN reserves, as its documentation words them", () => {
    expect(reservedAnimation(0)?.english).toBe("Standing");
    expect(reservedAnimation(20)?.english).toBe("Walking forwards");
    expect(reservedAnimation(21)?.english).toBe("Walking backwards");
    expect(reservedAnimation(41)?.english).toBe("Jumping, neutral, going up");
    expect(reservedAnimation(5110)?.english).toBe("Lying down");
    expect(reservedAnimation(5300)?.english).toBe("Dizzy");
  });

  it("puts each reserved number in the group the documentation's wording implies", () => {
    expect(reservedAnimation(0)?.group).toBe("stance");
    expect(reservedAnimation(47)?.group).toBe("jump");
    expect(reservedAnimation(105)?.group).toBe("run");
    expect(reservedAnimation(131)?.group).toBe("guard");
    expect(reservedAnimation(190)?.group).toBe("match");
    expect(reservedAnimation(5001)?.group).toBe("hit");
    expect(reservedAnimation(5050)?.group).toBe("fall");
  });

  it("has no usual name for an attack or a special number", () => {
    expect(reservedAnimation(200)).toBeUndefined();
    expect(reservedAnimation(1000)).toBeUndefined();
    expect(reservedAnimation(3000)).toBeUndefined();
    expect(reservedAnimation(5003)).toBeUndefined();
  });

  it("lists each number once", () => {
    const numbers = RESERVED_ANIMATIONS.map((entry) => entry.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers).toHaveLength(81);
  });

  it("has an English and a French name in the catalogs for each, the English one matching", () => {
    const enNames = en.animationNames as Record<string, string>;
    const frNames = fr.animationNames as Record<string, string>;
    for (const entry of RESERVED_ANIMATIONS) {
      expect(enNames[entry.id]).toBe(entry.english);
      expect(frNames[entry.id]).toBeTruthy();
    }
  });
});

describe("animationBlock", () => {
  it("groups the numbers without a usual name by the hundred", () => {
    expect(animationBlock(200)).toEqual({ from: 200, to: 299 });
    expect(animationBlock(299)).toEqual({ from: 200, to: 299 });
    expect(animationBlock(3000)).toEqual({ from: 3000, to: 3099 });
    expect(animationBlock(5003)).toEqual({ from: 5000, to: 5099 });
    expect(animationBlock(7)).toEqual({ from: 0, to: 99 });
  });
});
