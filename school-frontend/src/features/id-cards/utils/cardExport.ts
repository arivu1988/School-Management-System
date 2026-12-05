import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';
import type { IDCardTemplate } from '../store/idCardStore';

export type CardExportFormat = 'PDF' | 'PNG';

interface ExportOptions {
  /** DOM ids of the rendered card containers, in the order they should be exported. */
  elementIds: string[];
  template: IDCardTemplate;
  format: CardExportFormat;
  filenamePrefix?: string;
}

export const captureElement = async (elementId: string) => {
  const element = document.getElementById(elementId);
  if (!element) return null;

  return html2canvas(element, {
    scale: 3,
    useCORS: true,
    backgroundColor: null,
    logging: false,
  });
};

const renderCard = async (elementId: string) => captureElement(elementId);

/**
 * Exports already-rendered ID card DOM nodes to a single PDF (A4 grid) or
 * individual PNG downloads. Shared by the bulk-upload wizard and the classic
 * bulk generation screen.
 */
export async function exportCards({
  elementIds,
  template,
  format,
  filenamePrefix = 'ID_Cards',
}: ExportOptions): Promise<number> {
  let exported = 0;

  if (format === 'PDF') {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    const a4Width = 210;
    const a4Height = 297;
    const cardWidthMm = template.orientation === 'landscape' ? 86 : 54;
    const cardHeightMm = template.orientation === 'landscape' ? 54 : 86;
    const marginX = 10;
    const marginY = 10;
    const spacingX = 5;
    const spacingY = 5;

    const cols = Math.max(1, Math.floor((a4Width - marginX * 2 + spacingX) / (cardWidthMm + spacingX)));
    const rows = Math.max(1, Math.floor((a4Height - marginY * 2 + spacingY) / (cardHeightMm + spacingY)));
    const cardsPerPage = Math.max(1, cols * rows);

    for (const elementId of elementIds) {
      const canvas = await renderCard(elementId);
      if (!canvas) continue;

      if (exported > 0 && exported % cardsPerPage === 0) {
        doc.addPage();
      }

      const colIdx = (exported % cardsPerPage) % cols;
      const rowIdx = Math.floor((exported % cardsPerPage) / cols);
      const x = marginX + colIdx * (cardWidthMm + spacingX);
      const y = marginY + rowIdx * (cardHeightMm + spacingY);

      doc.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', x, y, cardWidthMm, cardHeightMm);
      exported += 1;
    }

    if (exported > 0) {
      doc.save(`${filenamePrefix}_${Date.now()}.pdf`);
    }
    return exported;
  }

  for (const elementId of elementIds) {
    const canvas = await renderCard(elementId);
    if (!canvas) continue;
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `${filenamePrefix}_${elementId}.png`;
    link.click();
    exported += 1;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  return exported;
}
