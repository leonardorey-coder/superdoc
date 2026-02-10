import { useState, useRef, useEffect, useCallback } from 'react';
import { SuperDocEditor } from '@superdoc-dev/react';
import type { SuperDocRef } from '@superdoc-dev/react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import '@superdoc-dev/react/style.css';

const COLLAB_WS_BASE = import.meta.env.VITE_COLLAB_WS || 'ws://localhost:3050';
const API_BASE = import.meta.env.VITE_API_BASE || (import.meta.env.DEV ? '/api' : 'http://localhost:3050');

type Mode = 'local' | 'collab';

function getInitialDocId() {
  return new URLSearchParams(window.location.search).get('doc') || 'doc-1';
}

function getInitialMode(): Mode {
  return new URLSearchParams(window.location.search).has('doc') ? 'collab' : 'local';
}

export default function App() {
  const [mode, setMode] = useState<Mode>(getInitialMode);
  const [file, setFile] = useState<File | null>(null);
  const [docId, setDocId] = useState(getInitialDocId);
  const [collabConnected, setCollabConnected] = useState(false);
  const [collabKey, setCollabKey] = useState(0);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [remoteLoadError, setRemoteLoadError] = useState<string | null>(null);
  const fetchedForDocRef = useRef<string | null>(null);
  const editorRef = useRef<SuperDocRef>(null);
  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);

  const uploadFile = useCallback(async (f: File, id: string) => {
    const form = new FormData();
    form.append('file', f);
    const res = await fetch(`${API_BASE}/doc/${encodeURIComponent(id)}/file`, { method: 'POST', body: form });
    if (!res.ok) throw new Error('Upload failed');
  }, []);

  const fetchRemoteFile = useCallback(async (id: string): Promise<File | null> => {
    const checkRes = await fetch(`${API_BASE}/doc/${encodeURIComponent(id)}/file/exists`);
    if (!checkRes.ok) return null;
    const { exists } = await checkRes.json();
    if (!exists) return null;
    const res = await fetch(`${API_BASE}/doc/${encodeURIComponent(id)}/file`);
    if (!res.ok) return null;
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="(.+?)"/);
    const name = match?.[1] || `${id}.docx`;
    return new File([blob], name, { type: blob.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }, []);

  const tryLoadRemoteDoc = useCallback(() => {
    const docFromUrl = new URLSearchParams(window.location.search).get('doc');
    if (!docFromUrl || file) return;
    setRemoteLoadError(null);
    setLoadingFile(true);
    fetchRemoteFile(docFromUrl)
      .then((remote) => {
        setLoadingFile(false);
        if (remote) {
          setFile(remote);
          setDocId(docFromUrl);
          setCollabConnected(true);
          setRemoteLoadError(null);
        } else {
          setRemoteLoadError('waiting');
        }
      })
      .catch(() => {
        setLoadingFile(false);
        setRemoteLoadError('error');
      });
  }, [file, fetchRemoteFile]);

  useEffect(() => {
    const docFromUrl = new URLSearchParams(window.location.search).get('doc');
    if (!docFromUrl || file) return;
    let cancelled = false;
    fetchedForDocRef.current = docFromUrl;
    setRemoteLoadError(null);
    setLoadingFile(true);
    const timeout = new Promise<null>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), 15000)
    );
    Promise.race([fetchRemoteFile(docFromUrl), timeout])
      .then((remote) => {
        if (cancelled) return;
        setLoadingFile(false);
        if (remote) {
          setFile(remote);
          setDocId(docFromUrl);
          setCollabConnected(true);
          setRemoteLoadError(null);
        } else {
          setRemoteLoadError('waiting');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setLoadingFile(false);
        setRemoteLoadError('error');
      });
    return () => {
      cancelled = true;
      fetchedForDocRef.current = null;
    };
  }, [docId, file, fetchRemoteFile]);

  useEffect(() => {
    if (remoteLoadError !== 'waiting') return;
    const t = setInterval(tryLoadRemoteDoc, 3000);
    return () => clearInterval(t);
  }, [remoteLoadError, tryLoadRemoteDoc]);

  useEffect(() => {
    if (!collabConnected) {
      providerRef.current?.destroy();
      providerRef.current = null;
      ydocRef.current?.destroy();
      ydocRef.current = null;
      return;
    }
    setConnectionFailed(false);
    const room = `doc/${docId}`;
    const ydoc = new Y.Doc();
    const provider = new WebsocketProvider(COLLAB_WS_BASE, room, ydoc);
    ydocRef.current = ydoc;
    providerRef.current = provider;
    setCollabKey((k) => k + 1);

    const failTimer = setTimeout(() => {
      if (!providerRef.current) return;
      const synced = (providerRef.current as { synced?: boolean }).synced ?? false;
      if (!synced) {
        setConnectionFailed(true);
        setCollabConnected(false);
      }
    }, 8000);

    const onSync = (synced: boolean) => {
      if (synced) setConnectionFailed(false);
    };
    provider.on('sync', onSync);

    return () => {
      clearTimeout(failTimer);
      provider.off('sync', onSync);
      provider.destroy();
      ydoc.destroy();
      ydocRef.current = null;
      providerRef.current = null;
    };
  }, [collabConnected, docId]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (mode === 'collab') {
      url.searchParams.set('doc', docId);
    } else {
      url.searchParams.delete('doc');
    }
    window.history.replaceState({}, '', url.toString());
  }, [mode, docId]);

  const copyLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('doc', docId);
    navigator.clipboard.writeText(url.toString());
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected?.name.endsWith('.docx')) {
      setFile(selected);
    }
  };

  const handleConnect = async () => {
    if (collabConnected) {
      setCollabConnected(false);
      return;
    }
    if (file) {
      try {
        await uploadFile(file, docId);
      } catch {
        setConnectionFailed(true);
        return;
      }
    }
    setCollabConnected(true);
  };

  const handleExport = async () => {
    await editorRef.current?.getInstance()?.export({ triggerDownload: true });
  };

  const ydoc = ydocRef.current;
  const provider = providerRef.current;
  const collabReady = collabConnected && ydoc && provider;

  return (
    <div style={{ padding: 24, maxWidth: 900, margin: '0 auto' }}>
      <header style={{ marginBottom: 24, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>SuperDoc</h1>
        <nav style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => setMode('local')}
            style={{
              padding: '8px 16px',
              border: mode === 'local' ? '2px solid #333' : '1px solid #ccc',
              background: mode === 'local' ? '#eee' : 'transparent',
              cursor: 'pointer',
            }}
          >
            Local
          </button>
          <button
            type="button"
            onClick={() => setMode('collab')}
            style={{
              padding: '8px 16px',
              border: mode === 'collab' ? '2px solid #333' : '1px solid #ccc',
              background: mode === 'collab' ? '#eee' : 'transparent',
              cursor: 'pointer',
            }}
          >
            Colaborativo
          </button>
        </nav>
      </header>

      {!(mode === 'collab' && (loadingFile || collabConnected)) && (
        <section style={{ marginBottom: 16 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>DOCX:</span>
            <input type="file" accept=".docx" onChange={handleFileChange} style={{ padding: 4 }} />
            {file && mode === 'local' && (
              <button type="button" onClick={handleExport} style={{ padding: '8px 16px', cursor: 'pointer' }}>
                Exportar DOCX
              </button>
            )}
          </label>
        </section>
      )}

      {mode === 'local' && file && (
        <div style={{ marginTop: 8, border: '1px solid #ddd', borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
          <SuperDocEditor
            ref={editorRef}
            document={file}
            documentMode="editing"
            user={{ name: 'Usuario local', email: 'local@ejemplo.com' }}
            onReady={() => {}}
          />
        </div>
      )}

      {mode === 'collab' && (
        <section style={{ marginBottom: 24 }}>
          {loadingFile && (
            <p style={{ color: '#666' }}>Cargando documento...</p>
          )}

          {remoteLoadError === 'waiting' && !loadingFile && (
            <div style={{ padding: 16, background: '#fff9e6', border: '1px solid #e6d98a', borderRadius: 8, marginBottom: 16 }}>
              <p style={{ margin: '0 0 8px' }}>Aun no hay documento. Quien te paso el enlace debe subir un DOCX y pulsar Conectar.</p>
              <p style={{ margin: 0, fontSize: 14, color: '#666' }}>Reintentando cada 3 s...</p>
              <button type="button" onClick={() => { fetchedForDocRef.current = null; tryLoadRemoteDoc(); }} style={{ marginTop: 8, padding: '6px 12px', cursor: 'pointer' }}>
                Reintentar ahora
              </button>
            </div>
          )}

          {remoteLoadError === 'error' && !loadingFile && (
            <div style={{ padding: 16, background: '#fff5f5', border: '1px solid #e6a0a0', borderRadius: 8, marginBottom: 16 }}>
              <p style={{ margin: '0 0 8px' }}>No se pudo cargar el documento. Comprueba que el servidor este en marcha.</p>
              <button type="button" onClick={() => { fetchedForDocRef.current = null; tryLoadRemoteDoc(); }} style={{ padding: '6px 12px', cursor: 'pointer' }}>
                Reintentar
              </button>
            </div>
          )}

          {!loadingFile && (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>ID:</span>
                <input
                  type="text"
                  value={docId}
                  onChange={(e) => setDocId(e.target.value)}
                  disabled={collabConnected}
                  style={{ padding: '8px 12px', width: 180 }}
                />
              </label>
              <button
                type="button"
                onClick={handleConnect}
                disabled={!file && !collabConnected}
                style={{
                  padding: '8px 16px',
                  cursor: file || collabConnected ? 'pointer' : 'not-allowed',
                  background: collabConnected ? '#c00' : '#0a0',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 4,
                  opacity: file || collabConnected ? 1 : 0.6,
                }}
              >
                {collabConnected ? 'Desconectar' : 'Conectar'}
              </button>
              {!file && !collabConnected && (
                <span style={{ color: '#666', fontSize: 14 }}>Sube un DOCX para iniciar.</span>
              )}
              {file && collabConnected && (
                <>
                  <span style={{ color: '#0a0', fontSize: 14 }}>Conectado.</span>
                  <button
                    type="button"
                    onClick={copyLink}
                    style={{
                      padding: '6px 12px',
                      cursor: 'pointer',
                      fontSize: 13,
                      background: linkCopied ? '#d4edda' : '#eee',
                      border: `1px solid ${linkCopied ? '#28a745' : '#ccc'}`,
                      borderRadius: 4,
                      transition: 'all 0.2s',
                    }}
                  >
                    {linkCopied ? 'Enlace copiado' : 'Copiar enlace'}
                  </button>
                </>
              )}
            </div>
          )}

          {connectionFailed && (
            <div style={{ padding: 24, border: '1px solid #c00', borderRadius: 8, background: '#fff5f5', marginTop: 8 }}>
              <p style={{ margin: '0 0 12px', color: '#c00' }}>No se pudo conectar al servidor.</p>
              <p style={{ margin: '0 0 12px', fontSize: 14, color: '#333' }}>
                Ejecuta: <code style={{ background: '#eee', padding: '2px 6px' }}>npm run dev</code> desde la raiz del proyecto.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => { setConnectionFailed(false); }} style={{ padding: '8px 16px', cursor: 'pointer' }}>
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => { setConnectionFailed(false); setTimeout(() => setCollabConnected(true), 0); }}
                  style={{ padding: '8px 16px', cursor: 'pointer', background: '#0a0', color: '#fff', border: 'none', borderRadius: 4 }}
                >
                  Reintentar
                </button>
                <button
                  type="button"
                  onClick={() => { setConnectionFailed(false); setCollabConnected(false); setMode('local'); }}
                  style={{ padding: '8px 16px', cursor: 'pointer', background: '#333', color: '#fff', border: 'none', borderRadius: 4 }}
                >
                  Abrir en modo local
                </button>
              </div>
            </div>
          )}

          {collabReady && file && !connectionFailed && (
            <div style={{ border: '1px solid #ddd', borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
              <SuperDocEditor
                key={collabKey}
                ref={editorRef}
                document={file}
                documentMode="editing"
                user={{
                  name: `Usuario ${Math.floor(Math.random() * 1000)}`,
                  email: 'colab@ejemplo.com',
                }}
                modules={{
                  collaboration: { ydoc, provider: provider as any },
                }}
                onReady={() => {}}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
