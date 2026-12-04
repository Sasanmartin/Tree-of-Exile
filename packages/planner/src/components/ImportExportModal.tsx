import React, { useId, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Pob2CodecError,
  decodePob2Build,
  encodePob2Build,
  parsePob2Xml,
  serializePob2Xml,
} from '@poe2/pob2';
import { AlertCircle, Check, ClipboardPaste, Copy, Download, Loader2, Upload, X } from 'lucide-react';
import type { Platform } from '../platform';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface ImportExportModalProps {
  platform: Platform;
}

export function ImportExportModal({ platform }: ImportExportModalProps) {
  const build = useBuildStore((s) => s.build);
  const setBuild = useBuildStore((s) => s.setBuild);

  const importModalOpen = useUiStore((s) => s.importModalOpen);
  const setImportModalOpen = useUiStore((s) => s.setImportModalOpen);

  const [importInput, setImportInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'code' | 'xml' | 'link' | null>(null);

  const importTextareaId = useId();
  const exportCodeId = useId();
  const exportXmlId = useId();

  const exportedData = useMemo(() => {
    if (!importModalOpen) {
      return { shareCode: '', xml: '', error: null as string | null };
    }
    try {
      const xml = serializePob2Xml(build);
      const shareCode = encodePob2Build(build);
      return { shareCode, xml, error: null as string | null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to encode current build.';
      return { shareCode: '', xml: '', error: msg };
    }
  }, [build, importModalOpen]);

  const handleImport = async () => {
    setImportError(null);
    const trimmed = importInput.trim();
    if (!trimmed) {
      setImportError(
        'Please paste a PoB 2 Share Code, share URL (pobb.in / pastebin), or raw PathOfBuilding2 XML.',
      );
      return;
    }

    setIsImporting(true);
    try {
      let payload = trimmed;
      if (/^https?:\/\//i.test(trimmed)) {
        if (!platform.fetchShareLink) {
          throw new Error('Share-link fetching is not supported in this platform.');
        }
        payload = (await platform.fetchShareLink(trimmed)).trim();
      }

      const importedBuild = payload.startsWith('<')
        ? parsePob2Xml(payload)
        : decodePob2Build(payload);
      setBuild(importedBuild, `imported-${Date.now()}`);
      setImportInput('');
      setImportError(null);
      setImportModalOpen(false);
    } catch (err) {
      if (err instanceof Pob2CodecError) {
        setImportError(`[${err.code}] ${err.message}`);
      } else if (err instanceof Error) {
        setImportError(err.message);
      } else {
        setImportError('Unknown error while decoding PoB 2 build.');
      }
    } finally {
      setIsImporting(false);
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await platform.clipboard.readText();
      if (text) {
        setImportInput(text);
        setImportError(null);
      }
    } catch {
      setImportError('Unable to read from system clipboard. Please paste manually.');
    }
  };

  const handleCopyShareCode = async () => {
    if (!exportedData.shareCode) return;
    await platform.clipboard.writeText(exportedData.shareCode);
    setCopiedTarget('code');
    setTimeout(() => {
      setCopiedTarget((prev) => (prev === 'code' ? null : prev));
    }, 2000);
  };

  const handleCopyWebLink = async () => {
    if (!exportedData.shareCode || !platform.getShareableWebUrl) return;
    const url = platform.getShareableWebUrl(exportedData.shareCode);
    await platform.clipboard.writeText(url);
    setCopiedTarget('link');
    setTimeout(() => {
      setCopiedTarget((prev) => (prev === 'link' ? null : prev));
    }, 2000);
  };

  const handleCopyRawXml = async () => {
    if (!exportedData.xml) return;
    await platform.clipboard.writeText(exportedData.xml);
    setCopiedTarget('xml');
    setTimeout(() => {
      setCopiedTarget((prev) => (prev === 'xml' ? null : prev));
    }, 2000);
  };

  return (
    <Dialog.Root
      open={importModalOpen}
      onOpenChange={(open) => {
        setImportModalOpen(open);
        if (!open) {
          setImportError(null);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-5 text-xs text-zinc-200 shadow-2xl focus:outline-none">
          <div className="mb-4 flex items-start justify-between gap-4 border-b border-zinc-800 pb-3">
            <div>
              <Dialog.Title className="text-sm font-semibold text-amber-200">
                Import / Export Path of Building 2
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] text-zinc-400">
                Losslessly import or export builds as PoB 2 Share Codes (Base64URL + zlib) or raw
                PoB 2 XML.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close modal"
                className="inline-flex min-h-6 min-w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <div className="space-y-5">
            {/* Import Section */}
            <section aria-labelledby="import-section-heading" className="space-y-2">
              <div className="flex items-center justify-between">
                <h3
                  id="import-section-heading"
                  className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100"
                >
                  <Download className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span>Import Build (Share Code or Raw XML)</span>
                </h3>
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="inline-flex min-h-6 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
                  <span>Paste from Clipboard</span>
                </button>
              </div>

              <label htmlFor={importTextareaId} className="sr-only">
                PoB 2 Share Code or Raw XML to import
              </label>
              <textarea
                id={importTextareaId}
                rows={4}
                value={importInput}
                onChange={(e) => {
                  setImportInput(e.target.value);
                  if (importError) setImportError(null);
                }}
                placeholder="Paste a PoB 2 share code (eNrt...), share URL (https://pobb.in/...), or raw <PathOfBuilding2> XML..."
                className="w-full rounded border border-zinc-800 bg-zinc-900 p-2.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
              />

              {importError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded border border-red-500/50 bg-red-950/40 p-2.5 text-[11px] text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                  <span>{importError}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => void handleImport()}
                  className="inline-flex min-h-6 items-center gap-1.5 rounded border border-amber-500/60 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/30 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                >
                  {isImporting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Importing...</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Import Build</span>
                    </>
                  )}
                </button>
              </div>
            </section>

            <hr className="border-zinc-800" />

            {/* Export Section */}
            <section aria-labelledby="export-section-heading" className="space-y-3">
              <h3
                id="export-section-heading"
                className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100"
              >
                <Upload className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Export Current Build ({build.name})</span>
              </h3>

              {exportedData.error ? (
                <div
                  role="alert"
                  className="rounded border border-red-500/50 bg-red-950/40 p-2.5 text-[11px] text-red-200"
                >
                  {exportedData.error}
                </div>
              ) : (
                <>
                  {/* Share Code */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label htmlFor={exportCodeId} className="text-[11px] font-medium text-zinc-300">
                        PoB 2 Share Code
                      </label>
                      <div className="flex items-center gap-1.5">
                        {platform.getShareableWebUrl && (
                          <button
                            type="button"
                            onClick={handleCopyWebLink}
                            className="inline-flex min-h-6 items-center gap-1 rounded border border-sky-500/50 bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                          >
                            {copiedTarget === 'link' ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                                <span>Copied Link!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copy Web Link</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleCopyShareCode}
                          className="inline-flex min-h-6 items-center gap-1.5 rounded border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                        >
                          {copiedTarget === 'code' ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                              <span>Copied Share Code!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy Share Code</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <input
                      id={exportCodeId}
                      type="text"
                      readOnly
                      value={exportedData.shareCode}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                    />
                  </div>

                  {/* Raw XML */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label htmlFor={exportXmlId} className="text-[11px] font-medium text-zinc-300">
                        Raw PoB 2 XML
                      </label>
                      <button
                        type="button"
                        onClick={handleCopyRawXml}
                        className="inline-flex min-h-6 items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 transition hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                      >
                        {copiedTarget === 'xml' ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                            <span>Copied XML!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>Copy XML</span>
                          </>
                        )}
                      </button>
                    </div>
                    <textarea
                      id={exportXmlId}
                      rows={5}
                      readOnly
                      value={exportedData.xml}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full rounded border border-zinc-800 bg-zinc-900 p-2 font-mono text-[10px] text-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                    />
                  </div>
                </>
              )}

              <span aria-live="polite" className="sr-only">
                {copiedTarget === 'code'
                  ? 'Copied PoB 2 Share Code to clipboard'
                  : copiedTarget === 'xml'
                    ? 'Copied raw PoB 2 XML to clipboard'
                    : ''}
              </span>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
