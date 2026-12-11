import type { CompactMarker } from "../types";

/**
 * Same-person check: compares the genotypes two saved reports share (by rsID)
 * to tell whether both files come from the same person, e.g. a chip test and a
 * whole-genome export. Runs entirely in the browser on already-saved markers.
 *
 * Why two agreement numbers: most markers are "normal" (the same) in almost
 * everyone, so even unrelated people agree at most shared markers. Markers
 * where at least one file is heterozygous (two different letters) are where
 * people actually differ, so agreement there separates "same person" from
 * "similar population" far more sharply.
 */

export type ConcordanceVerdict = "same" | "likely-same" | "different" | "insufficient";

export interface GenotypeDisagreement {
  rsid: string;
  chromosome: string;
  genotypeA: string;
  genotypeB: string;
}

export interface ConcordanceResult {
  /** Markers present in both files with a usable genotype in each. */
  comparedMarkers: number;
  matchingMarkers: number;
  /** Compared markers where at least one file is heterozygous. */
  informativeMarkers: number;
  informativeMatches: number;
  /** One file AA, the other BB: the strongest sign of two different people. */
  oppositeHomozygous: number;
  /** Disagreements that would match if one file used the opposite DNA strand. */
  strandFlipLike: number;
  /** Shared rsIDs skipped because a file had a no-call, indel or other non-ACGT value. */
  skippedMarkers: number;
  overallAgreement: number;
  informativeAgreement: number;
  verdict: ConcordanceVerdict;
  examples: GenotypeDisagreement[];
}

export const MIN_COMPARED_MARKERS = 1_000;
export const MIN_INFORMATIVE_MARKERS = 100;
const MAX_EXAMPLES = 25;

const COMPLEMENT: Record<string, string> = { A: "T", T: "A", C: "G", G: "C" };

/**
 * Returns a sorted two-letter genotype ("GA" -> "AG"), doubling single-letter
 * haploid calls ("A" -> "AA") so a male X/Y/MT call compares with "AA".
 * Returns null for no-calls, indels and anything that is not plain A/C/G/T.
 */
export function normalizeGenotype(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  if (!/^[ACGT]{1,2}$/.test(value)) return null;
  const pair = value.length === 1 ? value + value : value;
  return pair[0] <= pair[1] ? pair : pair[1] + pair[0];
}

function complementGenotype(genotype: string): string {
  const flipped = COMPLEMENT[genotype[0]] + COMPLEMENT[genotype[1]];
  return flipped[0] <= flipped[1] ? flipped : flipped[1] + flipped[0];
}

function isHeterozygous(genotype: string): boolean {
  return genotype[0] !== genotype[1];
}

function ratio(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

export function decideVerdict(result: Omit<ConcordanceResult, "verdict" | "examples">): ConcordanceVerdict {
  if (result.comparedMarkers < MIN_COMPARED_MARKERS || result.informativeMarkers < MIN_INFORMATIVE_MARKERS) {
    return "insufficient";
  }
  if (result.overallAgreement >= 0.98 && result.informativeAgreement >= 0.95) {
    return "same";
  }
  // Lower-quality files (for example low-coverage sequencing) miss many
  // heterozygous calls but rarely turn AA into BB for the same person. In
  // simulations of a 600k-marker chip, parents, siblings and unrelated people
  // stayed at or below ~83% overall / ~42% informative agreement, far under this band.
  if (
    result.overallAgreement >= 0.9 &&
    result.informativeAgreement >= 0.65 &&
    ratio(result.oppositeHomozygous, result.comparedMarkers) < 0.005
  ) {
    return "likely-same";
  }
  return "different";
}

export function compareGenotypes(markersA: CompactMarker[], markersB: CompactMarker[]): ConcordanceResult {
  // Index the smaller file so memory stays proportional to the chip, not the genome.
  const indexA = markersA.length <= markersB.length;
  const small = indexA ? markersA : markersB;
  const large = indexA ? markersB : markersA;

  const index = new Map<string, CompactMarker>();
  for (const marker of small) {
    index.set(marker[0].toLowerCase(), marker);
  }

  let comparedMarkers = 0;
  let matchingMarkers = 0;
  let informativeMarkers = 0;
  let informativeMatches = 0;
  let oppositeHomozygous = 0;
  let strandFlipLike = 0;
  let skippedMarkers = 0;
  const examples: GenotypeDisagreement[] = [];

  for (const largeMarker of large) {
    const smallMarker = index.get(largeMarker[0].toLowerCase());
    if (!smallMarker) continue;

    const [markerA, markerB] = indexA ? [smallMarker, largeMarker] : [largeMarker, smallMarker];
    const genotypeA = normalizeGenotype(markerA[3]);
    const genotypeB = normalizeGenotype(markerB[3]);
    if (!genotypeA || !genotypeB) {
      skippedMarkers += 1;
      continue;
    }

    comparedMarkers += 1;
    const informative = isHeterozygous(genotypeA) || isHeterozygous(genotypeB);
    if (informative) informativeMarkers += 1;

    if (genotypeA === genotypeB) {
      matchingMarkers += 1;
      if (informative) informativeMatches += 1;
      continue;
    }

    if (!informative && genotypeA[0] !== genotypeB[0]) oppositeHomozygous += 1;
    if (complementGenotype(genotypeA) === genotypeB) strandFlipLike += 1;
    if (examples.length < MAX_EXAMPLES) {
      examples.push({ rsid: markerA[0], chromosome: markerA[1], genotypeA: markerA[3], genotypeB: markerB[3] });
    }
  }

  const counts = {
    comparedMarkers,
    matchingMarkers,
    informativeMarkers,
    informativeMatches,
    oppositeHomozygous,
    strandFlipLike,
    skippedMarkers,
    overallAgreement: ratio(matchingMarkers, comparedMarkers),
    informativeAgreement: ratio(informativeMatches, informativeMarkers),
  };

  return { ...counts, verdict: decideVerdict(counts), examples };
}
