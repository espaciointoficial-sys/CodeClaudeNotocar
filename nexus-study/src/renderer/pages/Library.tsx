import { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentFileType, DocumentItem, DocumentUpdateInput, Folder, SubjectWithStats } from '@shared/types';
import { ALLOWED_DOCUMENT_EXTENSIONS } from '@shared/types';
import { PageHeader } from '../components/layout/PageHeader';
import { EmptyState } from '../components/ui/EmptyState';
import { Spinner } from '../components/ui/Spinner';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Icon } from '../components/ui/Icon';
import { DocumentListItem } from '../components/documents/DocumentListItem';
import { DocumentMetaForm } from '../components/documents/DocumentMetaForm';
import { useToast } from '../contexts/ToastContext';
import { useViewer } from '../contexts/ViewerContext';
import { daysAgoTimestamp, pluralize } from '../lib/format';
import styles from './Library.module.css';

type SortKey = 'relevance' | 'lastOpenedAt' | 'importedAt' | 'name';
type DateFilter = 'any' | 'week' | 'month';

// Cada búsqueda recorre también el texto extraído de los PDF, así que sale cara. Esperar a que
// el usuario deje de escribir convierte una consulta por tecla en una por palabra.
const SEARCH_DEBOUNCE_MS = 250;

export function Library({ focusSearch }: { focusSearch?: boolean }) {
  const [subjects, setSubjects] = useState<SubjectWithStats[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[] | null>(null);
  const [foldersById, setFoldersById] = useState<Map<string, Folder>>(new Map());
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const loadedSubjectsRef = useRef(new Set<string>());
  const [subjectId, setSubjectId] = useState('');
  const [fileType, setFileType] = useState<DocumentFileType | ''>('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [dateFilter, setDateFilter] = useState<DateFilter>('any');
  const [sortBy, setSortBy] = useState<SortKey>('relevance');
  const [editingDoc, setEditingDoc] = useState<DocumentItem | null>(null);
  const [deletingDoc, setDeletingDoc] = useState<DocumentItem | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();
  const { openViewer } = useViewer();

  useEffect(() => {
    window.api.subjects.list(true).then(setSubjects);
  }, []);

  useEffect(() => {
    if (focusSearch) searchRef.current?.focus();
  }, [focusSearch]);

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [search]);

  const load = () => setReloadToken((token) => token + 1);

  useEffect(() => {
    let cancelled = false;
    window.api.documents
      .listLibrary({
        subjectId: subjectId || undefined,
        fileType: fileType || undefined,
        favoritesOnly: favoritesOnly || undefined,
        search: debouncedSearch || undefined,
        sortBy,
      })
      .then(async (docs) => {
        // cancelled evita que una respuesta lenta de una búsqueda anterior pise a la actual.
        if (cancelled) return;
        setDocuments(docs);
        // Los temas de una asignatura no cambian mientras la Biblioteca está abierta: basta con
        // pedir los de las asignaturas que aún no se hayan cargado en esta visita.
        const pending = Array.from(new Set(docs.map((d) => d.subjectId))).filter(
          (id) => !loadedSubjectsRef.current.has(id),
        );
        if (pending.length === 0) return;
        const folderLists = await Promise.all(pending.map((id) => window.api.folders.listBySubject(id)));
        if (cancelled) return;
        pending.forEach((id) => loadedSubjectsRef.current.add(id));
        setFoldersById((previous) => {
          const next = new Map(previous);
          folderLists.flat().forEach((folder) => next.set(folder.id, folder));
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, subjectId, fileType, favoritesOnly, sortBy, reloadToken]);

  const subjectNameById = useMemo(() => new Map(subjects.map((s) => [s.id, s.name])), [subjects]);
  const hasActiveFilters = Boolean(search || subjectId || fileType || favoritesOnly || dateFilter !== 'any');

  const visibleDocuments = useMemo(() => {
    if (!documents) return null;
    if (dateFilter === 'any') return documents;
    const cutoff = daysAgoTimestamp(dateFilter === 'week' ? 7 : 30);
    return documents.filter((d) => new Date(d.importedAt).getTime() >= cutoff);
  }, [documents, dateFilter]);

  const handleToggleFavorite = async (doc: DocumentItem) => {
    await window.api.documents.update(doc.id, { isFavorite: !doc.isFavorite });
    load();
  };

  const handleMetaSubmit = async (input: DocumentUpdateInput) => {
    if (!editingDoc) return;
    await window.api.documents.update(editingDoc.id, input);
    setEditingDoc(null);
    showToast('Apunte actualizado.', 'success');
    load();
  };

  const handleDelete = async () => {
    if (!deletingDoc) return;
    await window.api.documents.remove(deletingDoc.id);
    setDeletingDoc(null);
    showToast('Apunte eliminado.', 'success');
    load();
  };

  const handleOpen = async (doc: DocumentItem) => {
    await window.api.documents.registerOpen(doc.id);
    openViewer(doc.id);
  };

  return (
    <div>
      <PageHeader title="Biblioteca" description="Busca entre todos tus apuntes, sin importar la asignatura." />
      <div className="page-body">
        {/* Dos niveles: la búsqueda ocupa toda la anchura porque es lo principal de la pantalla,
            y los filtros quedan debajo, agrupados, con el número de resultados al final. */}
        <div className={styles.toolbar}>
          <div className={styles.search}>
            <Icon name="search" size={16} />
            <input
              ref={searchRef}
              className="input"
              placeholder="Buscar por título, etiqueta, nombre de archivo o contenido del PDF…"
              aria-label="Buscar en la biblioteca"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className={styles.filters}>
            <select
              className="select"
              aria-label="Filtrar por asignatura"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
            >
              <option value="">Todas las asignaturas</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              aria-label="Filtrar por tipo de archivo"
              value={fileType}
              onChange={(e) => setFileType(e.target.value as DocumentFileType | '')}
            >
              <option value="">Todos los tipos</option>
              {ALLOWED_DOCUMENT_EXTENSIONS.map((ext) => (
                <option key={ext} value={ext}>
                  {ext.toUpperCase()}
                </option>
              ))}
            </select>
            <select
              className="select"
              aria-label="Filtrar por fecha de importación"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as DateFilter)}
            >
              <option value="any">Cualquier fecha</option>
              <option value="week">Última semana</option>
              <option value="month">Último mes</option>
            </select>
            <select className="select" aria-label="Ordenar por" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)}>
              <option value="relevance">Relevancia</option>
              <option value="lastOpenedAt">Última apertura</option>
              <option value="importedAt">Importación</option>
              <option value="name">Nombre</option>
            </select>
            <label className={styles.favToggle} data-checked={favoritesOnly}>
              <input
                type="checkbox"
                className="visually-hidden"
                checked={favoritesOnly}
                onChange={(e) => setFavoritesOnly(e.target.checked)}
              />
              <Icon name="star" size={14} filled={favoritesOnly} />
              Solo favoritos
            </label>
            {visibleDocuments && (
              <span className={styles.count}>
                {visibleDocuments.length} {pluralize(visibleDocuments.length, 'apunte', 'apuntes')}
              </span>
            )}
          </div>
        </div>

        {!visibleDocuments ? (
          <Spinner />
        ) : visibleDocuments.length === 0 ? (
          hasActiveFilters ? (
            <EmptyState
              icon="search"
              title="Sin resultados"
              description="Prueba con otros términos de búsqueda o cambia los filtros. La búsqueda incluye el texto dentro de los PDF, no solo el título."
            />
          ) : (
            <EmptyState
              icon="paperclip"
              title="Todavía no has importado ningún apunte"
              description="Entra en una asignatura para importar tus primeros documentos."
            />
          )
        ) : (
          <div className={styles.list}>
            {visibleDocuments.map((doc) => (
              <DocumentListItem
                key={doc.id}
                document={doc}
                subjectLabel={subjectNameById.get(doc.subjectId)}
                folderLabel={doc.folderId ? foldersById.get(doc.folderId)?.name ?? 'Tema eliminado' : 'Sin tema'}
                onOpen={() => handleOpen(doc)}
                onToggleFavorite={() => handleToggleFavorite(doc)}
                onEdit={() => setEditingDoc(doc)}
                onDelete={() => setDeletingDoc(doc)}
              />
            ))}
          </div>
        )}
      </div>

      {editingDoc && (
        <DocumentMetaForm
          document={editingDoc}
          folders={Array.from(foldersById.values()).filter((f) => f.subjectId === editingDoc.subjectId)}
          onSubmit={handleMetaSubmit}
          onClose={() => setEditingDoc(null)}
        />
      )}
      {deletingDoc && (
        <ConfirmDialog
          title="Eliminar apunte"
          message={`Se eliminará "${deletingDoc.title}" y su archivo local. Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          onConfirm={handleDelete}
          onCancel={() => setDeletingDoc(null)}
        />
      )}
    </div>
  );
}
