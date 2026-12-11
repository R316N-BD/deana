import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SamePersonCheckCard } from "./samePersonCheck";
import type { ConcordanceResult } from "../../lib/concordance";

const sameResult: ConcordanceResult = {
  comparedMarkers: 600_000,
  matchingMarkers: 597_000,
  informativeMarkers: 200_000,
  informativeMatches: 198_000,
  oppositeHomozygous: 12,
  strandFlipLike: 0,
  skippedMarkers: 4_000,
  overallAgreement: 0.995,
  informativeAgreement: 0.99,
  verdict: "same",
  examples: [{ rsid: "rs123", chromosome: "1", genotypeA: "AG", genotypeB: "AA" }],
};

describe("SamePersonCheckCard", () => {
  it("compares with the chosen report and explains the verdict", async () => {
    const onCompare = vi.fn(async () => sameResult);
    render(
      <SamePersonCheckCard
        currentName="Chip"
        candidates={[
          { id: "a", name: "Genome", provider: "23andMe", markerCount: 960_000 },
          { id: "b", name: "Other", provider: "AncestryDNA", markerCount: 700_000 },
        ]}
        onCompare={onCompare}
      />,
    );

    await userEvent.selectOptions(screen.getByLabelText("Compare with"), "b");
    await userEvent.click(screen.getByRole("button", { name: "Compare" }));

    expect(onCompare).toHaveBeenCalledWith("b");
    expect(await screen.findByRole("heading", { name: "Same person" })).toBeInTheDocument();
    expect(screen.getByText("600,000")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Other" })).toBeInTheDocument();
  });

  it("asks for a second upload when there is nothing to compare", () => {
    render(<SamePersonCheckCard currentName="Chip" candidates={[]} onCompare={vi.fn()} />);
    expect(screen.getByText("Upload a second DNA file to compare it with Chip.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Compare" })).not.toBeInTheDocument();
  });

  it("shows a readable error when the comparison fails", async () => {
    render(
      <SamePersonCheckCard
        currentName="Chip"
        candidates={[{ id: "a", name: "Genome", provider: "VCF", markerCount: 5 }]}
        onCompare={vi.fn(async () => {
          throw new Error("That report's DNA data could not be loaded.");
        })}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
  });
});
