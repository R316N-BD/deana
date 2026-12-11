import { describe, expect, it } from "vitest";
import { compareGenotypes, decideVerdict, normalizeGenotype } from "./concordance";
import type { CompactMarker } from "../types";

// Deterministic pseudo-random generator so the simulated people never change.
function makeRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

type Person = Array<[string, string]>;

function simulateFamily(markerCount: number) {
  const random = makeRandom(7);
  // Chip-like mix: many rare markers plus common ones.
  const frequencies = Array.from({ length: markerCount }, () =>
    random() < 0.45 ? 0.001 + random() * 0.019 : 0.02 + random() * 0.48,
  );
  const allele = (p: number) => (random() < p ? "G" : "A");
  const person = (): Person => frequencies.map((p) => [allele(p), allele(p)]);
  const child = (a: Person, b: Person): Person =>
    a.map((pair, index) => [pair[random() < 0.5 ? 0 : 1], b[index][random() < 0.5 ? 0 : 1]]);
  const toMarkers = (p: Person, change?: (genotype: string) => string): CompactMarker[] =>
    p.map((pair, index) => {
      const genotype = pair.join("");
      return [`rs${index}`, "1", index, change ? change(genotype) : genotype];
    });

  const mother = person();
  const father = person();
  const kid = child(mother, father);
  return { random, mother, father, kid, sibling: child(mother, father), stranger: person(), toMarkers };
}

describe("normalizeGenotype", () => {
  it("treats allele order and haploid calls as equal", () => {
    expect(normalizeGenotype("GA")).toBe("AG");
    expect(normalizeGenotype("ag")).toBe("AG");
    expect(normalizeGenotype("T")).toBe("TT");
  });

  it("skips no-calls and indels", () => {
    expect(normalizeGenotype("--")).toBeNull();
    expect(normalizeGenotype("00")).toBeNull();
    expect(normalizeGenotype("DI")).toBeNull();
    expect(normalizeGenotype("")).toBeNull();
  });
});

describe("compareGenotypes", () => {
  it("counts matches by rsID regardless of position, case and allele order", () => {
    const chip: CompactMarker[] = [
      ["rs1", "1", 100, "AG"],
      ["rs2", "1", 200, "CC"],
      ["rs3", "2", 300, "--"],
      ["rs4", "2", 400, "TT"],
    ];
    const genome: CompactMarker[] = [
      ["RS1", "1", 999, "GA"],
      ["rs2", "1", 201, "CT"],
      ["rs3", "2", 300, "AA"],
      ["rs4", "2", 400, "CC"],
      ["rs5", "3", 500, "GG"],
    ];
    const result = compareGenotypes(chip, genome);
    expect(result.comparedMarkers).toBe(3);
    expect(result.matchingMarkers).toBe(1);
    expect(result.informativeMarkers).toBe(2);
    expect(result.informativeMatches).toBe(1);
    expect(result.oppositeHomozygous).toBe(1);
    expect(result.skippedMarkers).toBe(1);
    expect(result.examples.map((example) => [example.rsid, example.genotypeA, example.genotypeB])).toEqual([
      ["rs2", "CC", "CT"],
      ["rs4", "TT", "CC"],
    ]);
    expect(result.verdict).toBe("insufficient");
  });

  it("keeps the current report as file A whichever file is larger", () => {
    const small: CompactMarker[] = [["rs1", "1", 1, "AA"]];
    const large: CompactMarker[] = [["rs1", "1", 1, "AG"], ["rs2", "1", 2, "CC"]];
    expect(compareGenotypes(large, small).examples[0]).toMatchObject({ genotypeA: "AG", genotypeB: "AA" });
    expect(compareGenotypes(small, large).examples[0]).toMatchObject({ genotypeA: "AA", genotypeB: "AG" });
  });

  it("flags disagreements that look like opposite-strand reporting", () => {
    const result = compareGenotypes([["rs1", "1", 1, "AG"]], [["rs1", "1", 1, "CT"]]);
    expect(result.strandFlipLike).toBe(1);
  });

  describe("on simulated 50,000-marker chips", () => {
    const family = simulateFamily(50_000);
    const reference = family.toMarkers(family.kid);
    const withErrors = (rate: number, dropHets = 0) => (genotype: string) => {
      if (genotype[0] !== genotype[1] && family.random() < dropHets) return family.random() < 0.5 ? "AA" : "GG";
      if (family.random() < rate) return family.random() < 0.5 ? "AG" : genotype[0] === "A" ? "GG" : "AA";
      return genotype;
    };

    it("recognizes the same person with typical genotyping errors", () => {
      expect(compareGenotypes(reference, family.toMarkers(family.kid, withErrors(0.005))).verdict).toBe("same");
    });

    it("recognizes the same person behind a lower-quality file", () => {
      const result = compareGenotypes(reference, family.toMarkers(family.kid, withErrors(0.003, 0.2)));
      expect(result.verdict).toBe("likely-same");
    });

    it("does not mistake parents, siblings or strangers for the same person", () => {
      for (const relative of [family.mother, family.father, family.sibling, family.stranger]) {
        expect(compareGenotypes(reference, family.toMarkers(relative)).verdict).toBe("different");
      }
    });
  });
});

describe("decideVerdict", () => {
  const base = {
    comparedMarkers: 500_000,
    matchingMarkers: 0,
    informativeMarkers: 100_000,
    informativeMatches: 0,
    oppositeHomozygous: 0,
    strandFlipLike: 0,
    skippedMarkers: 0,
  };

  it("requires enough overlap before deciding", () => {
    expect(decideVerdict({ ...base, comparedMarkers: 999, overallAgreement: 1, informativeAgreement: 1 })).toBe("insufficient");
    expect(decideVerdict({ ...base, informativeMarkers: 99, overallAgreement: 1, informativeAgreement: 1 })).toBe("insufficient");
  });

  it("rejects a near-match with many opposite homozygous calls", () => {
    expect(
      decideVerdict({ ...base, oppositeHomozygous: 5_000, overallAgreement: 0.95, informativeAgreement: 0.8 }),
    ).toBe("different");
  });
});
