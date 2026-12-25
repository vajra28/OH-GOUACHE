import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderInput,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_ALBUM_ID,
  SKETCHBOOK_COVER_SWATCHES,
  SketchbookAlbum,
  SketchbookPageMeta,
  formatRelativeDate,
  getSketchbookPaperTileUrl,
} from '../utils/sketchbookStorage';

interface SketchbookLibraryProps {
  open: boolean;
  albums: SketchbookAlbum[];
  pages: SketchbookPageMeta[];
  activeAlbumId: string;
  currentDocId: string | null;
  savingState: 'idle' | 'saving' | 'saved';
  loadingPageId: string | null;
  isPhonePortrait: boolean;
  isPhoneLandscape: boolean;
  defaultDocSize: { w: number; h: number };
  onClose: () => void;
  onSelectAlbum: (albumId: string) => void;
  onOpenPage: (pageId: string) => void;
  onCreatePage: (albumId: string, w: number, h: number, title?: string) => void;
  onSaveCurrentNow: () => void;
  onRenamePage: (pageId: string, title: string) => void;
  onDuplicatePage: (pageId: string) => void;
  onMovePage: (pageId: string, targetAlbumId: string) => void;
  onDeletePage: (pageId: string) => void;
  onCreateAlbum: (name: string, coverColor: string, accentColor: string) => void;
  onUpdateAlbum: (album: SketchbookAlbum) => void;
  onDeleteAlbum: (albumId: string) => void;
}

type ViewMode = 'book' | 'grid';

const QUICK_SIZES: Array<{ label: string; w: number; h: number }> = [
  { label: 'Widescreen', w: 2200, h: 1240 },
  { label: 'Landscape', w: 2200, h: 1570 },
  { label: 'Portrait', w: 1570, h: 2200 },
  { label: 'Square', w: 1800, h: 1800 },
  { label: 'Phone Fast', w: 1600, h: 1140 },
];

export const SketchbookLibrary: React.FC<SketchbookLibraryProps> = ({
  open,
  albums,
  pages,
  activeAlbumId,
  currentDocId,
  savingState,
  loadingPageId,
  isPhonePortrait,
  isPhoneLandscape,
  defaultDocSize,
  onClose,
  onSelectAlbum,
  onOpenPage,
  onCreatePage,
  onSaveCurrentNow,
  onRenamePage,
  onDuplicatePage,
  onMovePage,
  onDeletePage,
  onCreateAlbum,
  onUpdateAlbum,
  onDeleteAlbum,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('book');
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [turnDir, setTurnDir] = useState<'none' | 'next' | 'prev'>('none');
  const [turnSeq, setTurnSeq] = useState(0);
  const [menuPageId, setMenuPageId] = useState<string | null>(null);
  const [moveSubPageId, setMoveSubPageId] = useState<string | null>(null);
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const [newAlbumOpen, setNewAlbumOpen] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumSwatch, setNewAlbumSwatch] = useState(SKETCHBOOK_COVER_SWATCHES[1]);
  const [editingAlbumId, setEditingAlbumId] = useState<string | null>(null);
  const [confirmDeleteAlbumId, setConfirmDeleteAlbumId] = useState<string | null>(null);

  const [newPagePickerOpen, setNewPagePickerOpen] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const paperTileUrl = useMemo(() => (open ? getSketchbookPaperTileUrl() : ''), [open]);

  const activeAlbum = useMemo(
    () => albums.find((a) => a.id === activeAlbumId) ?? albums[0] ?? null,
    [albums, activeAlbumId]
  );

  const albumPages = useMemo(() => {
    const filtered = pages.filter((p) => p.albumId === (activeAlbum?.id ?? DEFAULT_ALBUM_ID));
    return filtered.sort((a, b) => a.pageNumber - b.pageNumber);
  }, [pages, activeAlbum]);

  // Single page per turn on portrait phones; classic open double-page spread on tablet/landscape/PC
  const pagesPerSpread = isPhonePortrait ? 1 : 2;
  // Append one trailing blank cotton sheet slot so users can flip to a fresh page naturally
  const totalSlots = albumPages.length + 1;
  const maxSpread = Math.max(0, Math.ceil(totalSlots / pagesPerSpread) - 1);

  useEffect(() => {
    setSpreadIndex((prev) => Math.min(prev, maxSpread));
  }, [maxSpread]);

  // On open, jump directly to the spread holding the currently open canvas document
  useEffect(() => {
    if (!open) {
      setMenuPageId(null);
      setMoveSubPageId(null);
      setConfirmDeletePageId(null);
      setEditingPageId(null);
      setNewPagePickerOpen(false);
      return;
    }
    if (currentDocId) {
      const idx = albumPages.findIndex((p) => p.id === currentDocId);
      if (idx >= 0) {
        setSpreadIndex(Math.floor(idx / pagesPerSpread));
      } else {
        setSpreadIndex(0);
      }
    } else {
      setSpreadIndex(0);
    }
    setTurnDir('none');
  }, [open, activeAlbumId]); // eslint-disable-line react-hooks/exhaustive-deps

  const goPrev = useCallback(() => {
    setMenuPageId(null);
    setMoveSubPageId(null);
    setConfirmDeletePageId(null);
    setSpreadIndex((prev) => {
      if (prev <= 0) return prev;
      setTurnDir('prev');
      setTurnSeq((s) => s + 1);
      return prev - 1;
    });
  }, []);

  const goNext = useCallback(() => {
    setMenuPageId(null);
    setMoveSubPageId(null);
    setConfirmDeletePageId(null);
    setSpreadIndex((prev) => {
      if (prev >= maxSpread) return prev;
      setTurnDir('next');
      setTurnSeq((s) => s + 1);
      return prev + 1;
    });
  }, [maxSpread]);

  // Keyboard navigation: Left/Right flip sketchbook pages, Escape closes
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') {
          setEditingPageId(null);
          setNewAlbumOpen(false);
          setEditingAlbumId(null);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (menuPageId || newAlbumOpen || newPagePickerOpen) {
          setMenuPageId(null);
          setNewAlbumOpen(false);
          setNewPagePickerOpen(false);
        } else {
          onClose();
        }
      } else if (viewMode === 'book' && e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (viewMode === 'book' && e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, viewMode, goPrev, goNext, onClose, menuPageId, newAlbumOpen, newPagePickerOpen]);

  if (!open) return null;

  const leftSlotIdx = spreadIndex * pagesPerSpread;
  const rightSlotIdx = leftSlotIdx + 1;
  const leftPage = leftSlotIdx < albumPages.length ? albumPages[leftSlotIdx] : null;
  const rightPage =
    pagesPerSpread === 2 && rightSlotIdx < albumPages.length ? albumPages[rightSlotIdx] : null;
  const showLeftBlank = leftSlotIdx === albumPages.length;
  const showRightBlank = pagesPerSpread === 2 && rightSlotIdx === albumPages.length;

  const spreadLabel =
    pagesPerSpread === 1
      ? `Page ${Math.min(leftSlotIdx + 1, totalSlots)} of ${Math.max(1, albumPages.length)}`
      : `Pages ${leftSlotIdx + 1}–${Math.min(leftSlotIdx + 2, totalSlots)} of ${Math.max(
          1,
          albumPages.length
        )}`;

  const handleBookPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input')) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
  };

  const handleBookPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const dt = Date.now() - start.time;
    if (dt < 600 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const commitRename = (pageId: string) => {
    const clean = editingTitle.trim();
    if (clean) onRenamePage(pageId, clean);
    setEditingPageId(null);
    setEditingTitle('');
  };

  const submitAlbumForm = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newAlbumName.trim();
    if (!clean) return;
    if (editingAlbumId) {
      const existing = albums.find((a) => a.id === editingAlbumId);
      if (existing) {
        onUpdateAlbum({
          ...existing,
          name: clean,
          coverColor: newAlbumSwatch.coverColor,
          accentColor: newAlbumSwatch.accentColor,
        });
      }
      setEditingAlbumId(null);
    } else {
      onCreateAlbum(clean, newAlbumSwatch.coverColor, newAlbumSwatch.accentColor);
    }
    setNewAlbumName('');
    setNewAlbumOpen(false);
  };

  const openEditAlbumModal = (album: SketchbookAlbum) => {
    setEditingAlbumId(album.id);
    setNewAlbumName(album.name);
    const match =
      SKETCHBOOK_COVER_SWATCHES.find((s) => s.coverColor === album.coverColor) ??
      SKETCHBOOK_COVER_SWATCHES[0];
    setNewAlbumSwatch(match);
    setConfirmDeleteAlbumId(null);
    setNewAlbumOpen(true);
  };

  const pagePaperStyle: React.CSSProperties = paperTileUrl
    ? {
        backgroundColor: '#f6f2e8',
        backgroundImage: `url(${paperTileUrl})`,
        backgroundSize: '320px 320px',
      }
    : { backgroundColor: '#f6f2e8' };

  const renderPageFace = (
    page: SketchbookPageMeta | null,
    pageNum: number,
    side: 'left' | 'right' | 'single',
    isBlankSlot: boolean
  ) => {
    const isRight = side === 'right';
    const isCurrent = Boolean(page && currentDocId && page.id === currentDocId);
    const isLoading = Boolean(page && loadingPageId === page.id);
    const isMenuOpen = Boolean(page && menuPageId === page.id);
    const isEditing = Boolean(page && editingPageId === page.id);

    const gutterShadow =
      side === 'left'
        ? 'linear-gradient(to left, rgba(24,18,12,0.22) 0%, rgba(24,18,12,0.06) 8%, rgba(24,18,12,0) 20%)'
        : side === 'right'
        ? 'linear-gradient(to right, rgba(24,18,12,0.22) 0%, rgba(24,18,12,0.06) 8%, rgba(24,18,12,0) 20%)'
        : 'none';

    return (
      <div
        className={`relative flex-1 min-w-0 flex flex-col justify-between overflow-hidden ${
          side === 'left'
            ? 'rounded-l-[6px]'
            : side === 'right'
            ? 'rounded-r-[6px]'
            : 'rounded-[6px]'
        }`}
        style={pagePaperStyle}
      >
        {/* Subtle center-spine paper curvature shadow */}
        {gutterShadow !== 'none' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10"
            style={{ background: gutterShadow }}
          />
        )}

        {/* Active open document bookmark ribbon */}
        {isCurrent && (
          <div
            aria-label="Currently open page"
            className={`absolute top-0 ${
              isRight ? 'right-5' : 'left-5'
            } z-20 w-5 h-7 rounded-b-[3px] shadow-md flex items-end justify-center pb-1`}
            style={{ backgroundColor: activeAlbum?.coverColor ?? '#23314a' }}
          >
            <div
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: activeAlbum?.accentColor ?? '#e6c289' }}
            />
          </div>
        )}

        {page ? (
          <>
            {/* Artwork frame */}
            <div
              className={`relative flex-1 min-h-0 flex items-center justify-center ${
                isPhoneLandscape ? 'px-4 pt-3 pb-1' : isPhonePortrait ? 'px-4 pt-5 pb-2' : 'px-7 pt-7 pb-3'
              }`}
            >
              <button
                type="button"
                onClick={() => onOpenPage(page.id)}
                disabled={isLoading}
                className="group relative w-full h-full flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4584f3] rounded-[3px] cursor-pointer"
                aria-label={`Open ${page.title} on canvas`}
              >
                <div className="relative max-w-full max-h-full flex items-center justify-center shadow-[0_6px_22px_rgba(28,22,16,0.18)] bg-[#f8f5ed] rounded-[2px] overflow-hidden transition-transform duration-200 group-hover:scale-[1.012] group-active:scale-[0.992]">
                  {page.thumbDataUrl ? (
                    <img
                      src={page.thumbDataUrl}
                      alt={page.title}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className={`block object-contain select-none ${
                        isPhoneLandscape
                          ? 'max-h-[42dvh]'
                          : isPhonePortrait
                          ? 'max-h-[52dvh]'
                          : 'max-h-[56dvh]'
                      } max-w-full`}
                    />
                  ) : (
                    <div className="w-[260px] h-[190px] flex items-center justify-center text-[#8f8574] text-sm sketchbook-serif italic">
                      Blank cotton sheet
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-[#1a1510]/0 group-hover:bg-[#1a1510]/10 transition-colors duration-200 flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 transition-opacity duration-200 px-3.5 py-1.5 rounded-md bg-[#18181d]/88 text-[#f5f3ee] text-xs font-medium tracking-wide shadow-lg">
                      {isLoading ? 'Opening...' : isCurrent ? 'Keep Painting' : 'Open Page'}
                    </span>
                  </div>
                </div>
              </button>
            </div>

            {/* Quiet footer margin with title, unboxed metadata, serif page number, and menu */}
            <div
              className={`relative z-20 flex items-end justify-between gap-2 ${
                isPhoneLandscape ? 'px-4 pb-2 pt-1' : 'px-6 pb-3.5 pt-2'
              }`}
            >
              <div className="min-w-0 flex-1">
                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitRename(page.id);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      autoFocus
                      onBlur={() => commitRename(page.id)}
                      className="w-full max-w-[200px] px-2 py-0.5 text-sm text-[#1e1b18] bg-white/85 border border-[#4584f3] rounded focus:outline-none sketchbook-serif"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPageId(page.id);
                      setEditingTitle(page.title);
                    }}
                    title="Click to rename page"
                    className="text-left block truncate max-w-full text-[14px] font-semibold text-[#231f1b] hover:text-[#1d4ed8] transition-colors sketchbook-serif cursor-pointer"
                  >
                    {page.title}
                  </button>
                )}
                <div className="flex items-center gap-1.5 text-[11px] text-[#6d6458] truncate mt-0.5">
                  <span className="font-mono tabular-nums">
                    {page.width}×{page.height}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {page.layerCount} {page.layerCount === 1 ? 'layer' : 'layers'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatRelativeDate(page.updatedAt)}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="sketchbook-serif italic text-[13px] text-[#6e6456] tabular-nums whitespace-nowrap">
                  Page {page.pageNumber}
                </span>
                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMoveSubPageId(null);
                      setConfirmDeletePageId(null);
                      setMenuPageId((cur) => (cur === page.id ? null : page.id));
                    }}
                    aria-label={`More actions for ${page.title}`}
                    className="w-8 h-8 rounded-md flex items-center justify-center text-[#5c5347] hover:bg-[#1e1913]/10 hover:text-[#1e1913] cursor-pointer transition-colors"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {isMenuOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute bottom-full right-0 mb-1.5 z-40 w-[184px] rounded-lg bg-[#1d1d24] border border-[#363643] shadow-[0_14px_34px_rgba(0,0,0,0.6)] py-1 text-[#e8eaf0]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMenuPageId(null);
                          setEditingPageId(page.id);
                          setEditingTitle(page.title);
                        }}
                        className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-[#2a2b36] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#a4a7b5]" />
                        <span>Rename Page</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuPageId(null);
                          onDuplicatePage(page.id);
                        }}
                        className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-[#2a2b36] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#a4a7b5]" />
                        <span>Duplicate Page</span>
                      </button>
                      {albums.length > 1 && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setMoveSubPageId((cur) => (cur === page.id ? null : page.id))
                            }
                            className="w-full px-3 py-2 text-left text-[12px] flex items-center justify-between hover:bg-[#2a2b36] cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <FolderInput className="w-3.5 h-3.5 text-[#a4a7b5]" />
                              <span>Move to Album</span>
                            </span>
                            <ChevronRight className="w-3 h-3 text-[#7b7e8c]" />
                          </button>
                          {moveSubPageId === page.id && (
                            <div className="bg-[#15151b] py-1 border-y border-[#2c2c38]">
                              {albums
                                .filter((a) => a.id !== page.albumId)
                                .map((target) => (
                                  <button
                                    key={target.id}
                                    type="button"
                                    onClick={() => {
                                      setMenuPageId(null);
                                      setMoveSubPageId(null);
                                      onMovePage(page.id, target.id);
                                    }}
                                    className="w-full px-4 py-1.5 text-left text-[11.5px] flex items-center gap-2 hover:bg-[#262733] cursor-pointer"
                                  >
                                    <span
                                      className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                                      style={{ backgroundColor: target.coverColor }}
                                    />
                                    <span className="truncate">{target.name}</span>
                                  </button>
                                ))}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="my-1 border-t border-[#2c2c38]" />
                      {confirmDeletePageId === page.id ? (
                        <div className="px-3 py-1.5 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#fca5a5]">Delete page?</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setMenuPageId(null);
                                setConfirmDeletePageId(null);
                                onDeletePage(page.id);
                              }}
                              className="px-2 py-1 rounded bg-[#dc2626] hover:bg-[#ef4444] text-white text-[10.5px] font-semibold cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePageId(null)}
                              className="px-1.5 py-1 rounded bg-[#2a2b36] text-[#c8cad4] text-[10.5px] cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePageId(page.id)}
                          className="w-full px-3 py-2 text-left text-[12px] text-[#f87171] flex items-center gap-2 hover:bg-[#3a1f24] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Page</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : isBlankSlot ? (
          /* Fresh blank cotton sheet inviting the next painting */
          <div className="flex-1 flex flex-col items-center justify-center px-6 py-8 text-center">
            <button
              type="button"
              onClick={() =>
                onCreatePage(
                  activeAlbum?.id ?? DEFAULT_ALBUM_ID,
                  defaultDocSize.w,
                  defaultDocSize.h
                )
              }
              className="group flex flex-col items-center gap-3 px-7 py-6 rounded-lg border border-dashed border-[#b6ab99] hover:border-[#4584f3] hover:bg-[#4584f3]/[0.05] transition-colors cursor-pointer"
            >
              <div className="w-11 h-11 rounded-full bg-[#241f19]/[0.06] group-hover:bg-[#4584f3]/15 flex items-center justify-center text-[#5c5347] group-hover:text-[#2563eb] transition-colors">
                <Plus className="w-5 h-5" />
              </div>
              <div>
                <div className="sketchbook-serif text-[16px] text-[#2c2620] font-semibold">
                  New Blank Page
                </div>
                <div className="text-[11.5px] text-[#756b5e] mt-0.5 tabular-nums">
                  {defaultDocSize.w}×{defaultDocSize.h} cotton paper
                </div>
              </div>
            </button>
            <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
              {QUICK_SIZES.slice(0, 3).map((sz) => (
                <button
                  key={sz.label}
                  type="button"
                  onClick={() => onCreatePage(activeAlbum?.id ?? DEFAULT_ALBUM_ID, sz.w, sz.h)}
                  className="text-[11px] text-[#6d6458] hover:text-[#1d4ed8] underline-offset-2 hover:underline cursor-pointer px-1.5 py-0.5"
                >
                  {sz.label}
                </button>
              ))}
            </div>
            <div className="mt-auto pt-4 sketchbook-serif italic text-[13px] text-[#8a8072] tabular-nums">
              Page {pageNum}
            </div>
          </div>
        ) : (
          /* Quiet unnumbered end-paper sheet opposite the final blank page */
          <div className="flex-1 flex flex-col items-center justify-center px-6 py-8 text-center">
            <div className="w-16 h-px bg-[#cfc6b6] mb-3" />
            <div className="sketchbook-serif italic text-[13px] text-[#8d8274]">
              {activeAlbum?.name ?? 'Studio Sketchbook'}
            </div>
            <div className="w-16 h-px bg-[#cfc6b6] mt-3" />
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sketchbook Library"
      onClick={() => {
        setMenuPageId(null);
        setMoveSubPageId(null);
        setNewPagePickerOpen(false);
      }}
      className="fixed inset-0 z-50 flex flex-col bg-[#141417] text-[#eceef2] select-none"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Top bar — clean 3-zone contract */}
      <header
        className={`shrink-0 flex items-center justify-between gap-3 border-b border-[#25252e] bg-[#19191f] ${
          isPhoneLandscape ? 'h-[40px] px-3' : 'h-[52px] px-4 sm:px-6'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-[34px] px-2.5 rounded-lg bg-[#24242d] hover:bg-[#2e2f3b] text-[#e4e6ed] inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors"
            aria-label="Back to Canvas"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="hidden xs:inline">Canvas</span>
          </button>
          <span className="sketchbook-serif text-[17px] font-semibold tracking-tight text-[#f4f1ea] whitespace-nowrap truncate">
            {activeAlbum?.name ?? 'Sketchbook'}
          </span>
        </div>

        {/* View switcher */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#121216] border border-[#2a2b36] shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('book')}
            aria-pressed={viewMode === 'book'}
            className={`h-[28px] px-2.5 rounded-md inline-flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
              viewMode === 'book'
                ? 'bg-[#2a2c38] text-white'
                : 'text-[#8e92a2] hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Book</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-pressed={viewMode === 'grid'}
            className={`h-[28px] px-2.5 rounded-md inline-flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
              viewMode === 'grid'
                ? 'bg-[#2a2c38] text-white'
                : 'text-[#8e92a2] hover:text-white'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Grid</span>
          </button>
        </div>

        {/* Primary actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onSaveCurrentNow}
            disabled={savingState === 'saving'}
            title="Save current canvas into sketchbook"
            className="h-[34px] px-2.5 rounded-lg bg-[#24242d] hover:bg-[#2f303c] border border-[#343542] text-[#e4e6ed] inline-flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap cursor-pointer transition-colors disabled:opacity-60"
          >
            {savingState === 'saved' ? (
              <Check className="w-3.5 h-3.5 text-[#86efac]" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {savingState === 'saving'
                ? 'Saving...'
                : savingState === 'saved'
                ? 'Saved'
                : 'Save Page'}
            </span>
          </button>

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setNewPagePickerOpen((v) => !v)}
              className="h-[34px] px-3 rounded-lg bg-[#4584f3] hover:bg-[#5895fb] text-white inline-flex items-center gap-1.5 text-[11.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Page</span>
            </button>
            {newPagePickerOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-40 w-[200px] rounded-lg bg-[#1d1d24] border border-[#363643] shadow-[0_14px_34px_rgba(0,0,0,0.65)] py-1">
                {QUICK_SIZES.map((sz) => (
                  <button
                    key={sz.label}
                    type="button"
                    onClick={() => {
                      setNewPagePickerOpen(false);
                      onCreatePage(activeAlbum?.id ?? DEFAULT_ALBUM_ID, sz.w, sz.h);
                    }}
                    className="w-full px-3 py-2 text-left text-[12px] flex items-center justify-between hover:bg-[#2a2b36] cursor-pointer"
                  >
                    <span className="text-[#eef0f5] font-medium">{sz.label}</span>
                    <span className="font-mono tabular-nums text-[10.5px] text-[#8d91a0]">
                      {sz.w}×{sz.h}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Sketchbook Desk */}
      <main
        className={`flex-1 min-h-0 flex flex-col items-center justify-center relative overflow-hidden ${
          isPhoneLandscape ? 'px-2 py-1.5' : isPhonePortrait ? 'px-3 py-3' : 'px-8 py-5'
        }`}
      >
        {viewMode === 'book' ? (
          <div className="w-full h-full max-w-[1220px] flex flex-col items-center justify-center min-h-0">
            <div className="relative w-full flex-1 min-h-0 flex items-center justify-center gap-2 sm:gap-4">
              {/* Left turn button */}
              <button
                type="button"
                onClick={goPrev}
                disabled={spreadIndex <= 0}
                aria-label="Previous page"
                className={`${
                  isPhonePortrait ? 'w-9 h-12' : 'w-11 h-14'
                } shrink-0 rounded-lg bg-[#202028] hover:bg-[#2b2c36] border border-[#30313d] text-[#d6d8e2] disabled:opacity-25 disabled:cursor-not-allowed inline-flex items-center justify-center cursor-pointer transition-colors`}
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              {/* Linen-bound sketchbook cover frame holding the open cold-press cotton spread */}
              <div
                onPointerDown={handleBookPointerDown}
                onPointerUp={handleBookPointerUp}
                className={`relative flex-1 h-full max-w-[1040px] ${
                  isPhoneLandscape ? 'max-h-[70dvh] p-1.5' : isPhonePortrait ? 'max-h-[68dvh] p-2' : 'max-h-[680px] p-2.5 sm:p-3.5'
                } rounded-[11px] shadow-[0_28px_70px_rgba(0,0,0,0.68),0_2px_0_rgba(255,255,255,0.06)_inset] flex items-stretch transition-colors duration-200 touch-pan-y`}
                style={{
                  backgroundColor: activeAlbum?.coverColor ?? '#3a3630',
                }}
              >
                {/* Stacked paper-block edges giving physical book thickness */}
                <div
                  key={`${activeAlbum?.id}-${spreadIndex}-${turnSeq}`}
                  className={`relative w-full h-full flex items-stretch rounded-[6px] shadow-[0_3px_0_#d6cfc0,0_6px_0_#c2b9a7,0_10px_24px_rgba(0,0,0,0.35)] ${
                    turnDir === 'next'
                      ? 'sketchbook-turn-next'
                      : turnDir === 'prev'
                      ? 'sketchbook-turn-prev'
                      : ''
                  }`}
                >
                  {pagesPerSpread === 1 ? (
                    renderPageFace(leftPage, leftSlotIdx + 1, 'single', showLeftBlank)
                  ) : (
                    <>
                      {renderPageFace(leftPage, leftSlotIdx + 1, 'left', showLeftBlank)}
                      {/* Stitched binding gutter */}
                      <div
                        aria-hidden="true"
                        className="w-[3px] shrink-0 bg-gradient-to-r from-[#2b221a]/45 via-[#18120c]/65 to-[#2b221a]/45 z-20"
                      />
                      {renderPageFace(rightPage, rightSlotIdx + 1, 'right', showRightBlank)}
                    </>
                  )}
                </div>
              </div>

              {/* Right turn button */}
              <button
                type="button"
                onClick={goNext}
                disabled={spreadIndex >= maxSpread}
                aria-label="Next page"
                className={`${
                  isPhonePortrait ? 'w-9 h-12' : 'w-11 h-14'
                } shrink-0 rounded-lg bg-[#202028] hover:bg-[#2b2c36] border border-[#30313d] text-[#d6d8e2] disabled:opacity-25 disabled:cursor-not-allowed inline-flex items-center justify-center cursor-pointer transition-colors`}
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* Quiet spread pagination strip */}
            <div className="shrink-0 mt-2.5 flex items-center justify-center gap-3 text-[12px] text-[#9c9fa9]">
              <span className="sketchbook-serif italic tabular-nums">{spreadLabel}</span>
              <span aria-hidden="true" className="text-[#4a4d59]">
                ·
              </span>
              <span className="text-[11px] text-[#7c808e]">
                {isPhonePortrait ? 'Swipe to flip' : 'Swipe or use arrow keys to flip'}
              </span>
            </div>
          </div>
        ) : (
          /* Album Grid View */
          <div className="w-full h-full max-w-[1220px] overflow-y-auto studio-scroll py-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5 pb-6">
              {albumPages.map((page) => {
                const isCurrent = currentDocId === page.id;
                return (
                  <div
                    key={page.id}
                    className={`group flex flex-col rounded-xl bg-[#1b1b22] border transition-colors overflow-hidden ${
                      isCurrent
                        ? 'border-[#4584f3]/80'
                        : 'border-[#2b2c36] hover:border-[#424454]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPage(page.id)}
                      className="relative aspect-[4/3] w-full flex items-center justify-center p-2.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4584f3]"
                      style={pagePaperStyle}
                    >
                      {page.thumbDataUrl ? (
                        <img
                          src={page.thumbDataUrl}
                          alt={page.title}
                          referrerPolicy="no-referrer"
                          className="max-w-full max-h-full object-contain shadow-[0_3px_12px_rgba(20,16,12,0.2)] rounded-[2px] transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <span className="sketchbook-serif italic text-xs text-[#8a8072]">
                          Blank
                        </span>
                      )}
                    </button>
                    <div className="px-3 py-2.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="sketchbook-serif text-[13px] font-semibold text-[#eceef2] truncate">
                          {page.title}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10.5px] text-[#8d91a0] mt-0.5 tabular-nums">
                          <span>Page {page.pageNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatRelativeDate(page.updatedAt)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSpreadIndex(Math.floor((page.pageNumber - 1) / pagesPerSpread));
                          setViewMode('book');
                        }}
                        title="Open this page in Book view"
                        className="shrink-0 w-7 h-7 rounded-md bg-[#252631] hover:bg-[#313342] text-[#b9bcc9] hover:text-white inline-flex items-center justify-center cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Add new page tile */}
              <button
                type="button"
                onClick={() =>
                  onCreatePage(
                    activeAlbum?.id ?? DEFAULT_ALBUM_ID,
                    defaultDocSize.w,
                    defaultDocSize.h
                  )
                }
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#383a48] hover:border-[#4584f3] bg-[#18181e] hover:bg-[#1e2330] min-h-[168px] text-[#9ea2b1] hover:text-[#bfdbfe] transition-colors cursor-pointer"
              >
                <Plus className="w-6 h-6" />
                <span className="text-[12.5px] font-medium">New Blank Page</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Bottom linen-bound Albums shelf */}
      <footer
        className={`shrink-0 border-t border-[#25252e] bg-[#17171c] flex items-center gap-2.5 overflow-x-auto studio-scroll ${
          isPhoneLandscape ? 'h-[50px] px-3' : 'h-[66px] px-4 sm:px-6'
        }`}
      >
        <span className="text-[11px] font-medium text-[#7e8291] whitespace-nowrap shrink-0 mr-1">
          Albums
        </span>
        {albums.map((alb) => {
          const isSelected = alb.id === activeAlbum?.id;
          const count = pages.filter((p) => p.albumId === alb.id).length;
          return (
            <div key={alb.id} className="relative shrink-0 flex items-center">
              <button
                type="button"
                onClick={() => {
                  onSelectAlbum(alb.id);
                  setSpreadIndex(0);
                }}
                aria-pressed={isSelected}
                className={`h-[38px] pl-2.5 pr-3 rounded-lg inline-flex items-center gap-2.5 border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#252630] border-[#4584f3]/80 text-white'
                    : 'bg-[#1e1e25] border-[#2d2e39] text-[#c0c3cf] hover:border-[#434556]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-3.5 h-6 rounded-[2px] shadow-sm shrink-0 relative overflow-hidden"
                  style={{ backgroundColor: alb.coverColor }}
                >
                  <span
                    className="absolute inset-y-0 left-0 w-[2px]"
                    style={{ backgroundColor: alb.accentColor, opacity: 0.7 }}
                  />
                </span>
                <span className="flex flex-col items-start leading-tight">
                  <span className="sketchbook-serif text-[12px] font-semibold whitespace-nowrap max-w-[140px] truncate">
                    {alb.name}
                  </span>
                  <span className="text-[10px] text-[#868a99] tabular-nums whitespace-nowrap">
                    {count} {count === 1 ? 'page' : 'pages'}
                  </span>
                </span>
              </button>
              {isSelected && (
                <button
                  type="button"
                  onClick={() => openEditAlbumModal(alb)}
                  aria-label={`Edit album ${alb.name}`}
                  title="Edit album cover or name"
                  className="ml-1 w-7 h-7 rounded-md bg-[#23242e] hover:bg-[#303240] text-[#9ea2b1] hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setEditingAlbumId(null);
            setNewAlbumName('');
            setNewAlbumSwatch(SKETCHBOOK_COVER_SWATCHES[(albums.length + 1) % SKETCHBOOK_COVER_SWATCHES.length]);
            setConfirmDeleteAlbumId(null);
            setNewAlbumOpen(true);
          }}
          className="h-[38px] px-3 rounded-lg border border-dashed border-[#383a48] hover:border-[#4584f3] text-[#a6aab9] hover:text-white inline-flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Album</span>
        </button>
      </footer>

      {/* Create / Edit Album Dialog */}
      {newAlbumOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          onClick={() => setNewAlbumOpen(false)}
        >
          <form
            onSubmit={submitAlbumForm}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[360px] rounded-2xl bg-[#1b1b22] border border-[#323340] shadow-[0_24px_60px_rgba(0,0,0,0.75)] p-5"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="sketchbook-serif text-[18px] font-semibold text-[#f4f1ea]">
                {editingAlbumId ? 'Edit Album' : 'New Sketchbook Album'}
              </h2>
              <button
                type="button"
                onClick={() => setNewAlbumOpen(false)}
                aria-label="Close album dialog"
                className="w-8 h-8 rounded-lg bg-[#252631] hover:bg-[#313341] text-[#b4b7c4] inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block text-[11.5px] text-[#9ea2b1] mb-1.5" htmlFor="album-name-input">
              Album Name
            </label>
            <input
              id="album-name-input"
              type="text"
              value={newAlbumName}
              onChange={(e) => setNewAlbumName(e.target.value)}
              placeholder="e.g. Plein Air Studies"
              autoFocus
              className="w-full px-3 py-2 rounded-lg bg-[#121217] border border-[#333544] focus:border-[#4584f3] focus:outline-none text-[13.5px] text-white mb-4"
            />

            <div className="text-[11.5px] text-[#9ea2b1] mb-2">Linen Cover Color</div>
            <div className="grid grid-cols-6 gap-2 mb-5">
              {SKETCHBOOK_COVER_SWATCHES.map((sw) => {
                const active = sw.coverColor === newAlbumSwatch.coverColor;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setNewAlbumSwatch(sw)}
                    title={sw.label}
                    aria-label={sw.label}
                    aria-pressed={active}
                    className={`h-9 rounded-md relative overflow-hidden cursor-pointer border-2 transition-transform ${
                      active ? 'border-white scale-105' : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: sw.coverColor }}
                  >
                    <span
                      className="absolute inset-y-0 left-0 w-1"
                      style={{ backgroundColor: sw.accentColor, opacity: 0.75 }}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2">
              {editingAlbumId && editingAlbumId !== DEFAULT_ALBUM_ID ? (
                confirmDeleteAlbumId === editingAlbumId ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteAlbum(editingAlbumId);
                        setEditingAlbumId(null);
                        setConfirmDeleteAlbumId(null);
                        setNewAlbumOpen(false);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white text-[11.5px] font-semibold cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAlbumId(null)}
                      className="px-2 py-1.5 rounded-lg bg-[#272834] text-[#c8cad4] text-[11.5px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAlbumId(editingAlbumId)}
                    className="px-2.5 py-1.5 rounded-lg text-[#f87171] hover:bg-[#3a1f24] text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNewAlbumOpen(false)}
                  className="px-3.5 py-2 rounded-lg bg-[#252631] hover:bg-[#313341] text-[#d6d8e2] text-[12px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#4584f3] hover:bg-[#5895fb] text-white text-[12px] font-semibold cursor-pointer"
                >
                  {editingAlbumId ? 'Save' : 'Create Album'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
