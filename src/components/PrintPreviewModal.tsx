import React, { useRef } from 'react';
import { ExportColumn, exportToExcel, exportToPDF } from '../utils/exportUtils';
import { Dialog, formatCount } from './ui';

interface PrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  columns: ExportColumn[];
  rows: Record<string, any>[];
  filename: string;
  operatorName?: string;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  columns,
  rows,
  filename,
  operatorName = 'Petugas Operator',
}) => {
  const printContentRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const dateStr = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const handleDirectPrint = () => {
    if (!printContentRef.current) return;

    const printHtml = printContentRef.current.innerHTML;
    const printWindow = window.open('', '_blank', 'width=1000,height=800');

    if (printWindow) {
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>${title} - CETAK DOKUMEN</title>
            <style>
              @page {
                size: A4 landscape;
                margin: 15mm;
              }
              body {
                font-family: Arial, sans-serif;
                font-size: 11px;
                color: #111;
                margin: 0;
                padding: 10px;
                background: #fff;
              }
              .kop-header {
                text-align: center;
                border-bottom: 2px solid #000;
                padding-bottom: 8px;
                margin-bottom: 12px;
              }
              .kop-header h3 {
                margin: 0;
                font-size: 11px;
                font-weight: bold;
                letter-spacing: 0.5px;
              }
              .kop-header h1 {
                margin: 4px 0;
                font-size: 16px;
                font-weight: bold;
                text-transform: uppercase;
              }
              .kop-header p {
                margin: 0;
                font-size: 10px;
                color: #555;
              }
              .meta-bar {
                display: flex;
                justify-content: space-between;
                font-size: 10px;
                color: #444;
                margin-bottom: 12px;
              }
              table {
                width: 100%;
                border-collapse: collapse;
                margin-bottom: 20px;
              }
              th, td {
                border: 1px solid #222;
                padding: 6px 8px;
                text-align: left;
                font-size: 10px;
              }
              th {
                background-color: #1a1c1e;
                color: #ffffff;
                font-weight: bold;
                text-align: center;
                text-transform: uppercase;
              }
              tr:nth-child(even) {
                background-color: #f9fafb;
              }
              .signature-block {
                display: flex;
                justify-content: space-between;
                margin-top: 40px;
                font-size: 10px;
                page-break-inside: avoid;
              }
              .sig-box {
                width: 200px;
                text-align: center;
              }
              .sig-line {
                margin-top: 50px;
                border-top: 1px solid #000;
                font-weight: bold;
              }
            </style>
          </head>
          <body>
            ${printHtml}
            <script>
              window.onload = function() {
                window.print();
                setTimeout(function() { window.close(); }, 500);
              };
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    } else {
      // Fallback: Trigger standard browser print with print CSS override
      window.print();
    }
  };

  const handleDownloadExcel = () => {
    exportToExcel({
      title,
      subtitle,
      columns,
      rows,
      filename,
      operatorName,
    });
  };

  const handleDownloadPDF = () => {
    exportToPDF({
      title,
      subtitle,
      columns,
      rows,
      filename,
      operatorName,
    });
  };

  return (
    <Dialog title="Cetak atau ekspor" size="full" flush onClose={onClose}>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-5 py-3.5">
        <div>
          <p className="dialog-title" aria-hidden="true">
            Cetak atau ekspor
          </p>
          <p className="muted text-[13px]">{formatCount(rows.length)} baris</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className="btn" onClick={handleDownloadExcel}>
            Unduh Excel
          </button>
          <button type="button" className="btn" onClick={handleDownloadPDF}>
            Unduh PDF
          </button>
          <button type="button" className="btn btn-primary" onClick={handleDirectPrint}>
            Cetak
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
      <div className="bg-canvas p-4 sm:p-6">
        <div
          ref={printContentRef}
          className="max-w-4xl mx-auto bg-white p-8 rounded shadow-sm border border-gray-300 space-y-6 text-[#1a1c1e] printable-area font-[Arial,sans-serif]"
        >
          {/* Official Kop Surat Header */}
          <div className="kop-header text-center border-b-2 border-gray-900 pb-3">
            <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
              KEPOLISIAN NEGARA REPUBLIK INDONESIA
            </h3>
            <h1 className="text-xl font-bold text-[#1a1c1e] uppercase tracking-wide my-1">
              {title}
            </h1>
            <p className="text-xs text-gray-600 font-medium italic">{subtitle}</p>
          </div>

          {/* Document Metadata Bar */}
          <div className="meta-bar flex justify-between text-xs text-gray-600 border-b border-gray-200 pb-2">
            <div>
              <strong>Tanggal Cetak:</strong> {dateStr}
            </div>
            <div>
              <strong>Total Data:</strong> {rows.length} Record
            </div>
            <div>
              <strong>Operator:</strong> {operatorName}
            </div>
          </div>

          {/* Official Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#141414] text-white border border-gray-900 uppercase text-[10px]">
                  <th className="w-10 p-2 text-center border border-gray-800">NO</th>
                  {columns.map((col) => (
                    <th key={col.id} className="p-2 border border-gray-800">
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-[11px]">
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length + 1}
                      className="p-6 text-center text-gray-400 italic"
                    >
                      Tidak ada data untuk ditampilkan.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, idx) => (
                    <tr key={idx} className="border border-gray-300 hover:bg-gray-50">
                      <td className="p-2 text-center text-gray-500 border border-gray-300 font-bold">
                        {idx + 1}
                      </td>
                      {columns.map((col) => {
                        const val = r[col.id];
                        return (
                          <td key={col.id} className="p-2 border border-gray-300 font-medium">
                            {val !== undefined && val !== null && String(val).trim() !== ''
                              ? String(val)
                              : '-'}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Signature Block (Lembar Pengesahan) */}
          <div className="signature-block flex justify-between pt-8 text-xs border-t border-gray-200">
            <div className="sig-box text-center space-y-12">
              <p className="font-bold">Petugas Operator,</p>
              <div>
                <p className="font-bold underline text-gray-900">({operatorName})</p>
                <p className="text-[10px] text-gray-500">NIP / NRP Operator</p>
              </div>
            </div>

            <div className="sig-box text-center space-y-12">
              <div>
                <p className="font-bold">Mengetahui,</p>
                <p className="text-gray-600">Kepala Satuan / Penyidik Utama</p>
              </div>
              <div>
                <p className="font-bold underline text-gray-900">(                                       )</p>
                <p className="text-[10px] text-gray-500">NIP / NRP Pejabat Mengetahui</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
};
