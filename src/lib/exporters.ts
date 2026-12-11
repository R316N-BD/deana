import { CompactMarker, InsightCategory, ProfileMeta, ReportEntry } from "../types";
import { streamReportEntries } from "./storage";

// Everything in this module runs in the browser: exports are built from local
// IndexedDB data and handed to the user as a Blob download. Nothing is sent
// over the network.

export const REPORT_SECTIONS: Array<{ id: InsightCategory; label: string }> = [
  { id: "medical", label: "Medical" },
  { id: "traits", label: "Traits" },
  { id: "drug", label: "Drug Response" },
];

export interface LinkedMarkerRow {
  rsid: string;
  chromosome: string;
  position: number | null;
  genotype: string | null;
  genes: string[];
  findingTitles: string[];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function exportFileSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
  return slug || "deana";
}

/**
 * Markers that are linked to at least one report entry, with the findings
 * they feed. This is the useful slice of the Markers tab; the full raw list
 * (hundreds of thousands of rows) goes to the CSV export instead.
 */
export function buildLinkedMarkerRows(entries: ReportEntry[]): LinkedMarkerRow[] {
  const rows = new Map<string, LinkedMarkerRow>();

  for (const entry of entries) {
    for (const marker of entry.matchedMarkers) {
      const key = marker.rsid.toLowerCase();
      const row = rows.get(key) ?? {
        rsid: marker.rsid,
        chromosome: marker.chromosome ?? "",
        position: marker.position,
        genotype: marker.genotype,
        genes: [],
        findingTitles: [],
      };
      if (marker.gene) row.genes.push(marker.gene);
      row.genes.push(...entry.genes);
      row.findingTitles.push(entry.title);
      rows.set(key, row);
    }
  }

  return [...rows.values()]
    .map((row) => ({ ...row, genes: unique(row.genes), findingTitles: unique(row.findingTitles) }))
    .sort((left, right) =>
      right.findingTitles.length - left.findingTitles.length || left.rsid.localeCompare(right.rsid),
    );
}

function renderEntry(entry: ReportEntry): string {
  const markers = entry.matchedMarkers
    .map((marker) => `${marker.rsid} ${marker.genotype ?? "not found"}`)
    .join(", ");

  return `
    <article class="entry entry-${escapeHtml(entry.tone)}">
      <div class="entry-topline">
        <span>${escapeHtml(entry.subcategory)}</span>
        <span>${escapeHtml(entry.evidenceTier)}</span>
      </div>
      <h3>${escapeHtml(entry.title)}</h3>
      <p class="summary">${escapeHtml(entry.summary)}</p>
      ${entry.detail ? `<p>${escapeHtml(entry.detail)}</p>` : ""}
      ${entry.whyItMatters ? `<p><strong>Why it matters:</strong> ${escapeHtml(entry.whyItMatters)}</p>` : ""}
      <p><strong>Genotype:</strong> ${escapeHtml(entry.genotypeSummary)}</p>
      <p class="small"><strong>Markers:</strong> ${escapeHtml(markers || "None")}</p>
      <p class="small"><strong>Coverage:</strong> ${escapeHtml(entry.coverage)}</p>
      <p class="small"><strong>Genes:</strong> ${escapeHtml(entry.genes.join(", ") || "Not linked")}</p>
      <p class="small"><strong>Conditions:</strong> ${escapeHtml(entry.conditions.join(", ") || "None")}</p>
      <p class="small"><strong>Sources:</strong> ${entry.sources
        .map((source) =>
          source.url
            ? `<a href="${escapeHtml(source.url)}" rel="noopener noreferrer">${escapeHtml(source.name)}</a>`
            : escapeHtml(source.name),
        )
        .join(", ")}</p>
      <p class="small"><strong>Confidence:</strong> ${escapeHtml(entry.confidenceNote)}</p>
      <p class="small">${escapeHtml(entry.disclaimer)}</p>
    </article>`;
}

function renderMarkerTable(rows: LinkedMarkerRow[]): string {
  if (rows.length === 0) {
    return `<p class="small">No markers are linked to report entries.</p>`;
  }

  const body = rows
    .map(
      (row) => `
        <tr>
          <td>${escapeHtml(row.rsid)}</td>
          <td>${escapeHtml(row.chromosome || "—")}</td>
          <td>${row.position ? row.position.toLocaleString() : "—"}</td>
          <td>${escapeHtml(row.genotype ?? "not found")}</td>
          <td>${escapeHtml(row.genes.join(", ") || "—")}</td>
          <td>${escapeHtml(row.findingTitles.join("; "))}</td>
        </tr>`,
    )
    .join("");

  return `
    <table>
      <thead><tr><th>rsID</th><th>Chr</th><th>Position</th><th>Genotype</th><th>Genes</th><th>Findings</th></tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

export function buildReportHtml(profile: ProfileMeta, entries: ReportEntry[], generatedAt = new Date()): string {
  const overview = profile.report.overview;
  const localEvidenceEntryMatches = overview.localEvidenceEntryMatches ?? overview.evidenceMatchedFindings ?? 0;
  const sections = REPORT_SECTIONS.map((section) => ({
    ...section,
    entries: entries.filter((entry) => entry.category === section.id),
  }));
  const linkedMarkers = buildLinkedMarkerRows(entries);

  const metrics: Array<[string, string]> = [
    ["Provider", profile.dna.provider],
    ["Build", profile.dna.build],
    ["Markers parsed", profile.dna.markerCount.toLocaleString()],
    ["Tracked coverage", `${overview.coverageScore}%`],
    ["Report entries", entries.length.toLocaleString()],
    ["Local evidence entries", localEvidenceEntryMatches.toLocaleString()],
  ];

  const toc = [
    `<a href="#overview">Overview</a>`,
    ...sections.map((section) => `<a href="#${section.id}">${escapeHtml(section.label)} (${section.entries.length.toLocaleString()})</a>`),
    `<a href="#markers">Markers (${linkedMarkers.length.toLocaleString()})</a>`,
  ].join("");

  const sectionsHtml = sections
    .map(
      (section) => `
        <section class="section" id="${section.id}">
          <p class="eyebrow">Report section</p>
          <h2>${escapeHtml(section.label)}</h2>
          ${section.entries.length
            ? `<div class="cards">${section.entries.map(renderEntry).join("")}</div>`
            : `<p class="small">No entries in this section.</p>`}
        </section>`,
    )
    .join("");

  const evidenceNote = profile.supplements?.evidence
    ? `<p class="small">Evidence pack ${escapeHtml(overview.evidencePackVersion)} • ${escapeHtml(overview.evidenceStatus)} • ${overview.evidenceProcessedRsids.toLocaleString()} processed • ${overview.evidenceFailedItems.toLocaleString()} failed</p>
       <p class="small">${escapeHtml(profile.supplements.evidence.attribution)}</p>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Deana report - ${escapeHtml(profile.name)}</title>
    <style>
      :root { color-scheme: light; --bg: #f4efe8; --paper: #fffdf8; --line: #e8ddcf; --ink: #201b16; --muted: #655d55; --good: #1d8c62; --warn: #c15a3a; }
      * { box-sizing: border-box; }
      body { margin: 0; background: var(--bg); color: var(--ink); font-family: "Avenir Next", "Segoe UI", sans-serif; }
      main { max-width: 1140px; margin: 0 auto; padding: 40px 20px 56px; }
      .hero, .section, .card, .entry { background: var(--paper); border: 1px solid var(--line); border-radius: 20px; }
      .hero, .section { padding: 28px; margin-bottom: 24px; }
      h1, h2 { font-family: "Iowan Old Style", "Palatino Linotype", serif; margin: 0 0 10px; }
      .meta, .eyebrow, .small, .summary { color: var(--muted); }
      .eyebrow { font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; margin: 0 0 6px; }
      .toc { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
      .toc a { border: 1px solid var(--line); border-radius: 999px; padding: 6px 12px; color: var(--ink); text-decoration: none; }
      .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); margin: 20px 0; }
      .card { padding: 16px; }
      .card strong { display: block; font-size: 20px; }
      .cards { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin-top: 20px; }
      .entry { padding: 20px; break-inside: avoid; }
      .entry-good { border-color: rgba(29, 140, 98, 0.4); }
      .entry-caution { border-color: rgba(193, 90, 58, 0.4); }
      .entry-topline { display: flex; justify-content: space-between; gap: 12px; text-transform: uppercase; letter-spacing: 0.08em; font-size: 12px; color: var(--muted); }
      table { width: 100%; border-collapse: collapse; font-size: 14px; }
      th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
      ul { margin: 0; padding-left: 18px; }
      @media print {
        body { background: #fff; }
        .toc { display: none; }
        .hero, .section, .entry { border-radius: 0; }
        tr { break-inside: avoid; }
      }
    </style>
  </head>
  <body>
    <main>
      <section class="hero" id="overview">
        <p class="eyebrow">Deana report export</p>
        <h1>${escapeHtml(profile.name)}</h1>
        <p class="meta">${escapeHtml(profile.dna.provider)} • ${escapeHtml(profile.fileName)} • exported ${escapeHtml(generatedAt.toLocaleString())}</p>
        <nav class="toc" aria-label="Sections">${toc}</nav>
        <div class="grid">
          ${metrics.map(([label, value]) => `<div class="card"><p class="eyebrow">${escapeHtml(label)}</p><strong>${escapeHtml(value)}</strong></div>`).join("")}
        </div>
        <div class="grid">
          <div class="card">
            <p class="eyebrow">Sections</p>
            <ul>${sections.map((section) => `<li>${escapeHtml(section.label)}: ${section.entries.length.toLocaleString()}</li>`).join("")}</ul>
          </div>
          <div class="card">
            <p class="eyebrow">Source mix</p>
            <ul>${overview.sourceMix.map((source) => `<li>${escapeHtml(source.source)}: ${source.count.toLocaleString()}</li>`).join("")}</ul>
          </div>
          <div class="card">
            <p class="eyebrow">Warnings</p>
            ${overview.warnings.length ? `<ul>${overview.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul>` : `<p class="small">None</p>`}
          </div>
        </div>
        ${evidenceNote}
        <p class="small">This export is for education and research. It is not a diagnosis; confirm anything health-related with a clinician and clinical-grade testing.</p>
      </section>
      ${sectionsHtml}
      <section class="section" id="markers">
        <p class="eyebrow">Report section</p>
        <h2>Markers</h2>
        <p class="small">${linkedMarkers.length.toLocaleString()} of ${profile.dna.markerCount.toLocaleString()} parsed markers are linked to report entries and listed here. Use "All markers (CSV)" in Deana for the full list.</p>
        ${renderMarkerTable(linkedMarkers)}
      </section>
    </main>
  </body>
</html>`;
}

function csvField(value: string | number): string {
  let text = String(value);
  // Stop spreadsheet apps from treating a cell as a formula.
  if (/^[=+@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Every parsed marker as CSV lines, with linked genes and findings. Returned
 * as chunks so whole-genome files never need to be one giant string.
 */
export function buildMarkersCsvChunks(markers: CompactMarker[], entries: ReportEntry[], chunkSize = 50_000): string[] {
  const linked = new Map(buildLinkedMarkerRows(entries).map((row) => [row.rsid.toLowerCase(), row]));
  const chunks = ["rsid,chromosome,position,genotype,genes,findings\n"];
  let lines: string[] = [];

  for (const [rsid, chromosome, position, genotype] of markers) {
    const row = linked.get(rsid.toLowerCase());
    lines.push(
      [rsid, chromosome, position, genotype, row?.genes.join("; ") ?? "", row?.findingTitles.join("; ") ?? ""]
        .map(csvField)
        .join(","),
    );
    if (lines.length >= chunkSize) {
      chunks.push(`${lines.join("\n")}\n`);
      lines = [];
    }
  }
  if (lines.length) chunks.push(`${lines.join("\n")}\n`);

  return chunks;
}

async function loadAllEntries(profileId: string): Promise<ReportEntry[]> {
  const entries: ReportEntry[] = [];
  for await (const entry of streamReportEntries(profileId)) {
    entries.push(entry);
  }
  return entries;
}

function triggerDownload(parts: BlobPart[], type: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type ExportKind = "report" | "markers";

export async function downloadProfileExport(profile: ProfileMeta, kind: ExportKind): Promise<void> {
  const entries = await loadAllEntries(profile.id);
  const slug = exportFileSlug(profile.name);

  if (kind === "report") {
    triggerDownload([buildReportHtml(profile, entries)], "text/html;charset=utf-8", `${slug}-deana-report.html`);
    return;
  }

  triggerDownload(buildMarkersCsvChunks(profile.dna.markers, entries), "text/csv;charset=utf-8", `${slug}-deana-markers.csv`);
}
