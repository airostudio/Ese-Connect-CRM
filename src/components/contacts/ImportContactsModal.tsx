"use client";
import { useRef, useState } from "react";
import { Upload, FileSpreadsheet } from "lucide-react";
import toast from "react-hot-toast";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import {
  ContactField,
  contactFieldLabels,
  detectMapping,
  parseCsv,
  rowsToContacts,
} from "@/lib/csv";

const BATCH_SIZE = 500;
const MAX_ROWS = 20000;

const fieldOptions = [
  { value: "", label: "— Skip this column —" },
  ...(Object.keys(contactFieldLabels) as ContactField[]).map((f) => ({
    value: f,
    label: contactFieldLabels[f],
  })),
];

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function ImportContactsModal({ isOpen, onClose, onImported }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<number, ContactField | "">>({});
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{ imported: number; duplicates: number; skipped: number } | null>(null);

  const reset = () => {
    setFileName("");
    setHeaders([]);
    setRows([]);
    setMapping({});
    setProgress(0);
    setResult(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const close = () => {
    if (importing) return;
    reset();
    onClose();
  };

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".csv")) {
      toast.error("Please choose a .csv file");
      return;
    }
    const parsed = parseCsv(await file.text());
    if (parsed.length < 2) {
      toast.error("That file has no data rows");
      return;
    }
    if (parsed.length - 1 > MAX_ROWS) {
      toast.error(`Too many rows (max ${MAX_ROWS.toLocaleString()}). Split the file and import in parts.`);
      return;
    }
    setResult(null);
    setFileName(file.name);
    setHeaders(parsed[0]);
    setRows(parsed.slice(1));
    setMapping(detectMapping(parsed[0]));
  };

  const contacts = rows.length ? rowsToContacts(rows, mapping) : [];
  const skipped = rows.length - contacts.length;

  const handleImport = async () => {
    setImporting(true);
    setProgress(0);
    let imported = 0;
    let duplicates = 0;
    try {
      for (let i = 0; i < contacts.length; i += BATCH_SIZE) {
        const res = await fetch("/api/contacts/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contacts: contacts.slice(i, i + BATCH_SIZE) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Import failed");
        imported += data.imported;
        duplicates += data.duplicates;
        setProgress(Math.min(100, Math.round(((i + BATCH_SIZE) / contacts.length) * 100)));
      }
      setResult({ imported, duplicates, skipped });
      toast.success(`Imported ${imported} contacts`);
      onImported();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed");
      if (imported > 0) onImported();
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={close} title="Import Contacts from CSV" size="xl">
      {result ? (
        <div className="space-y-4 text-center py-4">
          <p className="text-lg font-semibold text-slate-900">{result.imported} contacts imported</p>
          <p className="text-sm text-slate-500">
            {result.duplicates} duplicates skipped (email already in CRM or repeated in file) ·{" "}
            {result.skipped} rows skipped (no name or email)
          </p>
          <Button onClick={close}>Done</Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full border-2 border-dashed border-slate-300 rounded-xl p-6 text-center hover:border-slate-400 transition-colors"
            >
              {fileName ? (
                <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-900">
                  <FileSpreadsheet className="h-5 w-5" /> {fileName} · {rows.length.toLocaleString()} rows
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 text-sm text-slate-600">
                  <Upload className="h-5 w-5" /> Choose a CSV file
                </span>
              )}
            </button>
            <p className="text-xs text-slate-500 mt-2">
              Google Contacts, Outlook, HubSpot and Salesforce exports are detected automatically. Download the
              CSV from Google Drive first, then pick it here.
            </p>
          </div>

          {headers.length > 0 && (
            <>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">Match your columns</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                  {headers.map((h, i) => (
                    <div key={i}>
                      <p className="text-xs text-slate-500 mb-1 truncate" title={h}>
                        {h || `Column ${i + 1}`} · e.g. {rows[0]?.[i]?.slice(0, 30) || "—"}
                      </p>
                      <Select
                        options={fieldOptions}
                        value={mapping[i] ?? ""}
                        onChange={(e) => setMapping({ ...mapping, [i]: e.target.value as ContactField | "" })}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">
                  Preview ({contacts.length.toLocaleString()} importable
                  {skipped > 0 && `, ${skipped} without a name or email will be skipped`})
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        {["Name", "Email", "Phone", "Company", "Title"].map((c) => (
                          <th key={c} className="text-left px-3 py-2 font-medium">{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {contacts.slice(0, 5).map((c, i) => (
                        <tr key={i} className="border-t border-slate-100">
                          <td className="px-3 py-2">{`${c.firstName} ${c.lastName}`.trim()}</td>
                          <td className="px-3 py-2">{c.email ?? "—"}</td>
                          <td className="px-3 py-2">{c.phone ?? "—"}</td>
                          <td className="px-3 py-2">{c.company ?? "—"}</td>
                          <td className="px-3 py-2">{c.title ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {importing && (
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-600 transition-all" style={{ width: `${progress}%` }} />
                </div>
              )}

              <div className="flex gap-3">
                <Button variant="outline" onClick={close} disabled={importing} className="flex-1">
                  Cancel
                </Button>
                <Button
                  onClick={handleImport}
                  loading={importing}
                  disabled={contacts.length === 0}
                  className="flex-1"
                >
                  Import {contacts.length.toLocaleString()} contacts
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
