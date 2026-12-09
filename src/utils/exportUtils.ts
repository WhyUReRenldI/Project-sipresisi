import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export interface ExportColumn {
  id: string;
  label: string;
  sourceInfo?: string;
}

export interface ExportOptions {
  title: string;
  subtitle: string;
  columns: ExportColumn[];
  rows: Record<string, any>[];
  filename: string;
  operatorName?: string;
}

/**
 * Generates an official, beautifully structured Excel (.xlsx) file
 */
export const exportToExcel = ({
  title,
  subtitle,
  columns,
  rows,
  filename,
  operatorName = 'Admin System',
}: ExportOptions) => {
  const dateStr = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // Construct structured rows for Excel
  const worksheetData: any[][] = [
    ['KEPOLISIAN NEGARA REPUBLIK INDONESIA'],
    [title.toUpperCase()],
    [subtitle],
    [`Tanggal Cetak: ${dateStr}`, '', `Operator: ${operatorName}`],
    [], // Blank separator
    ['NO', ...columns.map((c) => c.label.toUpperCase())],
  ];

  rows.forEach((row, idx) => {
    const rowValues = columns.map((col) => {
      const val = row[col.id];
      return val !== undefined && val !== null && String(val).trim() !== ''
        ? String(val)
        : '-';
    });
    worksheetData.push([idx + 1, ...rowValues]);
  });

  // Footer summary
  worksheetData.push([]);
  worksheetData.push([`TOTAL RECORD DATA: ${rows.length} BARIS`]);

  // Create workbook & worksheet
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(worksheetData);

  // Auto-fit column widths
  const colWidths = [{ wch: 6 }]; // No column
  columns.forEach((col) => {
    let maxLen = col.label.length;
    rows.forEach((r) => {
      const len = String(r[col.id] || '').length;
      if (len > maxLen) maxLen = len;
    });
    colWidths.push({ wch: Math.min(Math.max(maxLen + 4, 15), 45) });
  });
  ws['!cols'] = colWidths;

  XLSX.utils.book_append_sheet(wb, ws, 'Rekapitulasi');
  XLSX.writeFile(wb, `${filename}.xlsx`);
};

/**
 * Generates a high-quality PDF document with official Kop Surat, Table, and Signature Blocks
 */
export const exportToPDF = ({
  title,
  subtitle,
  columns,
  rows,
  filename,
  operatorName = 'Admin System',
}: ExportOptions) => {
  // Use landscape if more than 4 columns
  const isLandscape = columns.length > 4;
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Official Header / Kop Dokumen
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(40, 40, 40);
  doc.text('KEPOLISIAN NEGARA REPUBLIK INDONESIA', pageWidth / 2, 12, { align: 'center' });

  doc.setFontSize(14);
  doc.setTextColor(20, 20, 20);
  doc.text(title.toUpperCase(), pageWidth / 2, 18, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 100, 100);
  doc.text(subtitle, pageWidth / 2, 23, { align: 'center' });

  // Line divider
  doc.setDrawColor(30, 30, 30);
  doc.setLineWidth(0.5);
  doc.line(14, 26, pageWidth - 14, 26);
  doc.setLineWidth(0.1);
  doc.line(14, 27, pageWidth - 14, 27);

  // Metadata Info Bar
  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 80);
  doc.text(`Tanggal Cetak: ${dateStr}`, 14, 32);
  doc.text(`Total Data: ${rows.length} Record`, pageWidth / 2, 32, { align: 'center' });
  doc.text(`Operator: ${operatorName}`, pageWidth - 14, 32, { align: 'right' });

  // Prepare table headers & data
  const tableHeaders = ['NO', ...columns.map((c) => c.label.toUpperCase())];
  const tableData = rows.map((r, idx) => {
    return [
      idx + 1,
      ...columns.map((c) => {
        const val = r[c.id];
        return val !== undefined && val !== null && String(val).trim() !== ''
          ? String(val)
          : '-';
      }),
    ];
  });

  // Render autoTable
  autoTable(doc, {
    startY: 36,
    head: [tableHeaders],
    body: tableData,
    theme: 'grid',
    headStyles: {
      fillColor: [26, 28, 30],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [30, 30, 30],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14, bottom: 35 },
    didDrawPage: (data) => {
      // Footer page numbering
      const currentPage = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(150, 150, 150);
      doc.text(
        `Halaman ${currentPage}`,
        pageWidth - 14,
        pageHeight - 10,
        { align: 'right' }
      );
      doc.text(
        `Dokumen ini dicetak otomatis dari SISBINOPS — Sistem Informasi Pembinaan Operasi`,
        14,
        pageHeight - 10
      );
    },
  });

  // Add Signature Block at end of document
  const finalY = (doc as any).lastAutoTable ? (doc as any).lastAutoTable.finalY + 12 : 100;

  // Check if enough space on current page for signature
  if (finalY + 35 > pageHeight - 15) {
    doc.addPage();
  }

  const sigY = finalY + 35 > pageHeight - 15 ? 20 : finalY;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 30, 30);

  // Left signature (Operator)
  doc.text('Petugas Operator,', 25, sigY);
  doc.text('_______________________', 25, sigY + 20);
  doc.text(`(${operatorName})`, 25, sigY + 25);

  // Right signature (Supervisor / Mengetahui)
  doc.text('Mengetahui,', pageWidth - 65, sigY);
  doc.text('Kepala Satuan / Penyidik Utama', pageWidth - 65, sigY + 5);
  doc.text('_______________________', pageWidth - 65, sigY + 20);
  doc.text('(                                         )', pageWidth - 65, sigY + 25);

  doc.save(`${filename}.pdf`);
};
