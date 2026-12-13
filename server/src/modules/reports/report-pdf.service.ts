import PDFDocument from "pdfkit";
import { scrubReportText } from "./report-sanitizer.js";

export interface PdfKeyValueMetric {
  label: string;
  value: string;
}

export interface PdfSectionBlock {
  heading: string;
  paragraphs?: string[];
  metrics?: PdfKeyValueMetric[];
  bullets?: string[];
}

export interface StructuredPdfReportData {
  title: string;
  subtitle: string;
  scopeLabel: string;
  generatedAtIso: string;
  executiveSummary: string[];
  sections: PdfSectionBlock[];
}

function cleanPdfText(text: string): string {
  return Array.from(scrubReportText(text), (ch) => {
    const code = ch.charCodeAt(0);
    return code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 126) ? ch : " ";
  }).join("");
}

export async function renderReportPdfBuffer(data: StructuredPdfReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 48,
      info: {
        Title: cleanPdfText(data.title),
        Author: "RepoSentinel Platform",
        Subject: cleanPdfText(data.subtitle),
        Creator: "RepoSentinel Analytics & Reports",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", (err: Error) => reject(err));

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
      }
    };

    // Header banner
    doc.rect(48, 44, doc.page.width - 96, 68).fill("#0f172a");
    doc
      .fillColor("#34d399")
      .fontSize(9)
      .font("Helvetica-Bold")
      .text("REPOSENTINEL · TECHNICAL INTELLIGENCE REPORT", 62, 56);
    doc
      .fillColor("#f8fafc")
      .fontSize(17)
      .font("Helvetica-Bold")
      .text(cleanPdfText(data.title), 62, 71, { width: doc.page.width - 124 });
    doc
      .fillColor("#94a3b8")
      .fontSize(9.5)
      .font("Helvetica")
      .text(cleanPdfText(data.subtitle), 62, 92, { width: doc.page.width - 124 });

    doc.y = 128;
    doc
      .fillColor("#334155")
      .fontSize(9.5)
      .font("Helvetica")
      .text(`Scope: ${cleanPdfText(data.scopeLabel)}`)
      .text(`Generated: ${cleanPdfText(data.generatedAtIso)}`);
    doc.moveDown(0.75);

    // Executive summary
    ensureSpace(80);
    doc.fillColor("#0f172a").fontSize(13).font("Helvetica-Bold").text("Executive Summary");
    doc.moveDown(0.3);
    for (const para of data.executiveSummary) {
      ensureSpace(32);
      doc.fillColor("#1e293b").fontSize(10).font("Helvetica").text(cleanPdfText(para), {
        lineGap: 2,
      });
      doc.moveDown(0.35);
    }

    // Sections
    for (const section of data.sections) {
      ensureSpace(64);
      doc.moveDown(0.4);
      doc
        .fillColor("#0f172a")
        .fontSize(12)
        .font("Helvetica-Bold")
        .text(cleanPdfText(section.heading));
      doc
        .moveTo(48, doc.y + 2)
        .lineTo(doc.page.width - 48, doc.y + 2)
        .strokeColor("#cbd5e1")
        .lineWidth(0.75)
        .stroke();
      doc.moveDown(0.5);

      if (section.paragraphs) {
        for (const p of section.paragraphs) {
          ensureSpace(26);
          doc.fillColor("#1e293b").fontSize(9.5).font("Helvetica").text(cleanPdfText(p), {
            lineGap: 2,
          });
          doc.moveDown(0.25);
        }
      }

      if (section.metrics && section.metrics.length > 0) {
        for (const m of section.metrics) {
          ensureSpace(18);
          doc
            .fillColor("#334155")
            .fontSize(9.5)
            .font("Helvetica-Bold")
            .text(`${cleanPdfText(m.label)}: `, { continued: true })
            .font("Helvetica")
            .fillColor("#0f172a")
            .text(cleanPdfText(m.value));
        }
        doc.moveDown(0.35);
      }

      if (section.bullets && section.bullets.length > 0) {
        for (const bullet of section.bullets) {
          ensureSpace(24);
          doc
            .fillColor("#1e293b")
            .fontSize(9.5)
            .font("Helvetica")
            .text(`• ${cleanPdfText(bullet)}`, {
              indent: 10,
              lineGap: 2,
            });
          doc.moveDown(0.2);
        }
      }
    }

    doc.end();
  });
}
