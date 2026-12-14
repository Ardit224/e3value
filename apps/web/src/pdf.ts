import { jsPDF } from "jspdf";
import "svg2pdf.js";

/**
 * Speichert das Diagramm als Vektor-PDF (A4, Ausrichtung nach Seitenverhältnis, auf die Seite eingepasst)
 * mit dem Titel als Überschrift. Schrift: Arial → Helvetica (Standardschrift im PDF).
 */
export async function makePdf(svg: string, title: string): Promise<jsPDF> {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;visibility:hidden";
  host.innerHTML = svg;
  document.body.appendChild(host);
  try {
    const el = host.querySelector("svg");
    if (!el) throw new Error("Kein Diagramm vorhanden.");
    for (const hit of el.querySelectorAll(".exchange-hit")) hit.remove();
    const [, , w, h] = (el.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
    if (!w || !h) throw new Error("Diagrammgröße unbekannt.");

    const doc = new jsPDF({ orientation: w >= h ? "landscape" : "portrait", unit: "pt", format: "a4" });
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const margin = 28;
    const titleH = 26;
    const scale = Math.min((pw - 2 * margin) / w, (ph - 2 * margin - titleH) / h);

    doc.setProperties({ title, creator: "Fallbeschreibung → e³value-Modell" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(title, margin, margin + 12);
    doc.setFont("helvetica", "normal"); // sonst übernimmt svg2pdf die fette Überschrift für alle Texte
    await doc.svg(el, { x: margin + (pw - 2 * margin - w * scale) / 2, y: margin + titleH, width: w * scale, height: h * scale });
    return doc;
  } finally {
    host.remove();
  }
}

export async function downloadPdf(svg: string, title: string, filename: string): Promise<void> {
  (await makePdf(svg, title)).save(filename);
}
