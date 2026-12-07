import React, { useRef } from 'react';
import {
  X,
  Printer,
  FileSpreadsheet,
  FileText,
  CheckCircle,
  Shield,
  Download,
} from 'lucide-react';
import { ExportColumn, exportToExcel, exportToPDF } from '../utils/exportUtils';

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl bg-white shadow-2xl border border-gray-200 overflow-hidden">
        {/* Modal Toolbar Header */}
        <div className="p-4 bg-[#141414] text-white flex items-center justify-between border-b border-[#2d2d2d] shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded bg-blue-600/20 text-blue-400 font-bold border border-blue-500/30">
              <Printer className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight text-white flex items-center gap-2">
                <span>PRATINJAU DOKUMEN DENGAN KOP RESMI</span>
                <span className="bg-blue-500/20 text-blue-400 text-[10px] font-mono px-2 py-0.5 rounded border border-blue-500/30">
                  EXPORT & PRINT READY
                </span>
              </h2>
              <p className="text-xs text-gray-400 font-mono">
                Pilih format ekspor Excel (.xlsx), PDF (.pdf), atau Cetak Langsung.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white hover:bg-[#2a2a2a] rounded transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Export Options Quick Bar */}
        <div className="p-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3 shrink-0 font-mono text-xs">
          <div className="flex items-center gap-2 text-gray-700">
            <Shield className="h-4 w-4 text-blue-600" />
            <span className="font-bold">Total Record Data: {rows.length} Baris</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDownloadExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs transition shadow-2xs"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>EXPORT EXCEL (.XLSX)</span>
            </button>

            <button
              onClick={handleDownloadPDF}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-red-700 hover:bg-red-600 text-white font-bold text-xs transition shadow-2xs"
            >
              <FileText className="h-4 w-4" />
              <span>EXPORT PDF (.PDF)</span>
            </button>

            <button
              onClick={handleDirectPrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition shadow-2xs"
            >
              <Printer className="h-4 w-4" />
              <span>CETAK LANGSUNG / PRINT</span>
            </button>
          </div>
        </div>

        {/* Printable Document Body Scroll Container */}
        <div className="p-6 overflow-y-auto bg-gray-100/80 flex-1">
          <div
            ref={printContentRef}
            className="max-w-4xl mx-auto bg-white p-8 rounded shadow-sm border border-gray-300 space-y-6 text-[#1a1c1e] printable-area"
          >
            {/* Official Kop Surat Header */}
            <div className="kop-header text-center border-b-2 border-gray-900 pb-3">
              <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wider font-mono">
                KEPOLISIAN NEGARA REPUBLIK INDONESIA
              </h3>
              <h1 className="text-xl font-bold text-[#1a1c1e] uppercase tracking-wide my-1 font-serif">
                {title}
              </h1>
              <p className="text-xs text-gray-600 font-medium italic">{subtitle}</p>
            </div>

            {/* Document Metadata Bar */}
            <div className="meta-bar flex justify-between text-xs text-gray-600 font-mono border-b border-gray-200 pb-2">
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
                  <tr className="bg-[#141414] text-white border border-gray-900 font-mono uppercase text-[10px]">
                    <th className="w-10 p-2 text-center border border-gray-800">NO</th>
                    {columns.map((col) => (
                      <th key={col.id} className="p-2 border border-gray-800">
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 text-[11px] font-mono">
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
            <div className="signature-block flex justify-between pt-8 font-mono text-xs border-t border-gray-200">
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

        {/* Modal Footer Controls */}
        <div className="p-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between shrink-0 font-mono text-xs">
          <span className="text-gray-500 flex items-center gap-1.5">
            <CheckCircle className="h-4 w-4 text-emerald-600" />
            <span>Format Cetak Sesuai Standar Resmi</span>
          </span>

          <button
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 bg-white hover:bg-gray-100 rounded text-gray-800 font-bold transition shadow-2xs"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
