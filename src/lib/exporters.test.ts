import { describe, expect, it } from "vitest";
import {
  buildLinkedMarkerRows,
  buildMarkersCsvChunks,
  buildReportHtml,
  exportFileSlug,
} from "./exporters";
import { makeProfileMetaFromProfile, makeSavedProfile } from "../test/fixtures";
import { ReportEntry } from "../types";

function fixture() {
  const saved = makeSavedProfile({ id: "profile-1" });
  return { profile: makeProfileMetaFromProfile(saved), entries: saved.report.entries };
}

describe("exportFileSlug", () => {
  it("makes a safe file name and falls back when nothing is left", () => {
    expect(exportFileSlug("Stephen's DNA / 2026")).toBe("stephen-s-dna-2026");
    expect(exportFileSlug("../..")).toBe("deana");
  });
});

describe("buildReportHtml", () => {
  it("includes overview, every category section and the markers section", () => {
    const { profile, entries } = fixture();
    const html = buildReportHtml(profile, entries, new Date("2026-12-11T12:00:00Z"));

    for (const id of ["overview", "medical", "traits", "drug", "markers"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain("Drug Response");
    for (const entry of entries) {
      expect(html).toContain(entry.title.replaceAll("&", "&amp;").replaceAll("'", "&#039;"));
    }
  });

  it("escapes report text so it cannot inject markup", () => {
    const { profile, entries } = fixture();
    const hostile: ReportEntry = { ...entries[0], title: "<script>alert(1)</script>" };
    const html = buildReportHtml({ ...profile, name: "<img src=x>" }, [hostile]);

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});

describe("buildLinkedMarkerRows", () => {
  it("merges one row per rsID with all linked findings", () => {
    const { entries } = fixture();
    const base = entries[0];
    const marker = { rsid: "rs1", genotype: "AG", chromosome: "1", position: 10, gene: "GENE1" };
    const rows = buildLinkedMarkerRows([
      { ...base, title: "First", genes: [], matchedMarkers: [marker] },
      { ...base, title: "Second", genes: ["GENE2"], matchedMarkers: [{ ...marker, rsid: "RS1" }] },
    ]);

    expect(rows).toEqual([
      { rsid: "rs1", chromosome: "1", position: 10, genotype: "AG", genes: ["GENE1", "GENE2"], findingTitles: ["First", "Second"] },
    ]);
  });
});

describe("buildMarkersCsvChunks", () => {
  it("lists every parsed marker, quotes commas and neutralizes formulas", () => {
    const { entries } = fixture();
    const base = entries[0];
    const csv = buildMarkersCsvChunks(
      [
        ["rs1", "1", 10, "AG"],
        ["rs2", "2", 20, "--"],
        ["rs3", "3", 30, "CC"],
      ],
      [{ ...base, title: "=HYPERLINK(\"x\"), more", genes: [], matchedMarkers: [{ rsid: "rs1", genotype: "AG", chromosome: "1", position: 10 }] }],
      2,
    ).join("");

    expect(csv.split("\n")).toEqual([
      "rsid,chromosome,position,genotype,genes,findings",
      `rs1,1,10,AG,,"'=HYPERLINK(""x""), more"`,
      "rs2,2,20,--,,",
      "rs3,3,30,CC,,",
      "",
    ]);
  });
});
