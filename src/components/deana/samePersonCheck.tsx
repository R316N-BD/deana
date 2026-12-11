import { useState } from "react";
import { MIN_COMPARED_MARKERS, type ConcordanceResult } from "../../lib/concordance";
import { Icon } from "./ui";

export interface SamePersonCandidate {
  id: string;
  name: string;
  provider: string;
  markerCount: number;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(value >= 0.995 && value < 1 ? 2 : 1)}%`;
}

function verdictCopy(result: ConcordanceResult): { tone: "success" | "warning" | "error"; title: string; body: string } {
  const shared = result.comparedMarkers.toLocaleString();
  const overall = percent(result.overallAgreement);
  const informative = percent(result.informativeAgreement);

  switch (result.verdict) {
    case "same":
      return {
        tone: "success",
        title: "Same person",
        body: `The files agree at ${overall} of ${shared} shared markers, and at ${informative} of the markers where people usually differ. That is what two tests of one person look like. (Identical twins would also match.)`,
      };
    case "likely-same":
      return {
        tone: "warning",
        title: "Probably the same person, with more disagreement than usual",
        body: `The files agree at ${overall} of ${shared} shared markers (${informative} where people usually differ). Opposite results such as AA vs GG are rare, which points to one person. The extra disagreement usually means one file is lower quality, for example low-coverage sequencing.`,
      };
    case "different":
      return {
        tone: "error",
        title: "These files do not look like the same person",
        body: `Two tests of one person normally agree at 98% or more. These agree at ${overall} of ${shared} shared markers, and only ${informative} where people usually differ. They may be from different people (close relatives still share many results), or one file may be mislabeled or very low quality.`,
      };
    default:
      return {
        tone: "warning",
        title: "Not enough shared markers to decide",
        body: `Only ${shared} usable markers appear in both files; at least ${MIN_COMPARED_MARKERS.toLocaleString()} are needed. A whole-genome VCF that only lists differences from the reference can miss many chip markers. Export it in a chip format (for example 23andMe) to compare.`,
      };
  }
}

export function SamePersonCheckCard({
  currentName,
  candidates,
  onCompare,
}: {
  currentName: string;
  candidates: SamePersonCandidate[];
  onCompare: (otherProfileId: string) => Promise<ConcordanceResult>;
}) {
  const [otherId, setOtherId] = useState("");
  const [isComparing, setIsComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ otherName: string; value: ConcordanceResult } | null>(null);

  const selectedId = candidates.some((candidate) => candidate.id === otherId) ? otherId : candidates[0]?.id ?? "";

  async function compare() {
    const other = candidates.find((candidate) => candidate.id === selectedId);
    if (!other || isComparing) return;
    setIsComparing(true);
    setError(null);
    setResult(null);
    try {
      setResult({ otherName: other.name, value: await onCompare(other.id) });
    } catch (nextError) {
      console.error(nextError);
      setError(nextError instanceof Error ? nextError.message : "Deana could not compare these reports.");
    } finally {
      setIsComparing(false);
    }
  }

  const copy = result ? verdictCopy(result.value) : null;
  const disagreements = result ? result.value.comparedMarkers - result.value.matchingMarkers : 0;
  const mostlyStrand = result !== null && disagreements >= 20 && result.value.strandFlipLike >= disagreements / 2;

  return (
    <section className="dn-simple-card dn-same-person-card" aria-labelledby="dn-same-person-title">
      <h2 id="dn-same-person-title">Same-person check</h2>
      <p>
        Compare this report with another saved report, for example a chip test and a whole-genome export, to confirm
        both files come from the same person. The comparison runs on this device; nothing is uploaded.
      </p>

      {candidates.length === 0 ? (
        <p className="dn-same-person-empty">Upload a second DNA file to compare it with {currentName}.</p>
      ) : (
        <div className="dn-same-person-controls">
          <label className="dn-field dn-field--select">
            <span>Compare with</span>
            <div className="dn-select-control">
              <select value={selectedId} onChange={(event) => setOtherId(event.target.value)} disabled={isComparing}>
                {candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name} ({candidate.provider}, {candidate.markerCount.toLocaleString()} markers)
                  </option>
                ))}
              </select>
              <Icon name="chevronDown" size={18} />
            </div>
          </label>
          <button className="dn-button dn-button--secondary" type="button" onClick={() => void compare()} disabled={isComparing}>
            {isComparing ? "Comparing…" : "Compare"}
          </button>
        </div>
      )}

      {error ? <p className="dn-error-text" role="alert">{error}</p> : null}

      {result && copy ? (
        <div className={`dn-same-person-result dn-same-person-result--${copy.tone}`} role="status">
          <h3>{copy.title}</h3>
          <p>{copy.body}</p>
          <dl className="dn-same-person-stats">
            <div><dt>Shared markers compared</dt><dd>{result.value.comparedMarkers.toLocaleString()}</dd></div>
            <div><dt>Identical results</dt><dd>{percent(result.value.overallAgreement)}</dd></div>
            <div><dt>Agreement where people differ</dt><dd>{percent(result.value.informativeAgreement)}</dd></div>
            <div><dt>Opposite results (AA vs GG)</dt><dd>{result.value.oppositeHomozygous.toLocaleString()}</dd></div>
            <div><dt>Skipped (no-calls, indels)</dt><dd>{result.value.skippedMarkers.toLocaleString()}</dd></div>
          </dl>
          {mostlyStrand ? (
            <p>
              Most disagreements would match if one file used the opposite DNA strand, so part of the gap may be a
              formatting difference rather than a real one.
            </p>
          ) : null}
          {result.value.examples.length > 0 ? (
            <details>
              <summary>Show example disagreements ({Math.min(result.value.examples.length, disagreements)} of {disagreements.toLocaleString()})</summary>
              <table className="dn-same-person-table">
                <thead>
                  <tr><th scope="col">rsID</th><th scope="col">Chr</th><th scope="col">{currentName}</th><th scope="col">{result.otherName}</th></tr>
                </thead>
                <tbody>
                  {result.value.examples.map((example) => (
                    <tr key={example.rsid}>
                      <td>{example.rsid}</td><td>{example.chromosome}</td><td>{example.genotypeA}</td><td>{example.genotypeB}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
