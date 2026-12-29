import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import L from 'leaflet';
import { Crosshair, Eye, EyeOff, History, Layers, Map as MapIcon, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type {
  MapDto,
  MapMarkerDto,
  MapPoint,
  MarkerHistoryDto,
  MarkerKind,
  MarkerStatus,
  MonumentDto,
  Priority,
  TeamMemberDto,
  ZoneTier,
} from '@shared/types';
import type { PageProps } from './types';
import type { MarkerPayload } from '../lib/client';
import { Badge, Card, Field, Modal, btnGhost, btnPrimary, formatDateTime, inputCls, Spinner, cx } from '../components/ui';

interface FormState {
  kind: MarkerKind;
  title: string;
  description: string;
  color: string;
  icon: string;
  tier: '' | ZoneTier;
  activity: '' | Priority;
  status: '' | MarkerStatus;
  clanSize: string;
  photoUrl: string;
  lootTags: string;
  x: number | null;
  y: number | null;
  polygon: MapPoint[];
}

const emptyForm = (x: number | null = null, y: number | null = null): FormState => ({
  kind: 'pin',
  title: '',
  description: '',
  color: '#f97316',
  icon: 'pin',
  tier: '',
  activity: '',
  status: 'active',
  clanSize: '',
  photoUrl: '',
  lootTags: '',
  x,
  y,
  polygon: [],
});

const KIND_META: Record<MarkerKind, { label: string; short: string; color: string }> = {
  zone: { label: 'Зона (полигон)', short: 'Зона', color: '#f59e0b' },
  base: { label: 'База (своя или чужая)', short: 'База', color: '#f97316' },
  shop: { label: 'Магазин / вендинг', short: 'Магазин', color: '#38bdf8' },
  monument: { label: 'Монумент (своя метка)', short: 'Монумент', color: '#a78bfa' },
  pin: { label: 'Просто метка', short: 'Метка', color: '#22c55e' },
};

const TIER_META: Record<ZoneTier, { label: string; color: string }> = {
  tier1: { label: 'Тир 1', color: '#38bdf8' },
  tier2: { label: 'Тир 2 (приоритет)', color: '#facc15' },
  tier3: { label: 'Тир 3', color: '#a78bfa' },
};

const PRIORITY_LABEL: Record<Priority, string> = { high: 'высокий', medium: 'средний', low: 'низкий' };
const PRIORITY_COLOR: Record<Priority, string> = { high: '#fb923c', medium: '#38bdf8', low: '#94a3b8' };
const STATUS_LABEL: Record<MarkerStatus, string> = { active: 'активна', raided: 'отрейджена', abandoned: 'заброшена' };
const STATUS_TONE: Record<MarkerStatus, string> = { active: 'green', raided: 'red', abandoned: 'slate' };

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

function tagsOf(input: string): string[] {
  return input
    .split(/[,\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function markerCenter(m: MapMarkerDto): { x: number; y: number } {
  if (m.polygon && m.polygon.length) {
    const sx = m.polygon.reduce((s, p) => s + p.x, 0);
    const sy = m.polygon.reduce((s, p) => s + p.y, 0);
    return { x: sx / m.polygon.length, y: sy / m.polygon.length };
  }
  return { x: m.x, y: m.y };
}

export function MapPage({ client, user, server, notify, reloadKey }: PageProps) {
  const isAdmin = user.role === 'admin';
  const [mapData, setMapData] = useState<MapDto | null>(null);
  const [markers, setMarkers] = useState<MapMarkerDto[]>([]);
  const [team, setTeam] = useState<TeamMemberDto[]>([]);
  const [history, setHistory] = useState<MarkerHistoryDto[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [layers, setLayers] = useState({ zones: true, monuments: true, bases: true, shops: true, team: true, pins: true });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [picking, setPicking] = useState<'point' | 'zone' | null>(null);
  const [draftPolygon, setDraftPolygon] = useState<MapPoint[]>([]);
  const [monEdit, setMonEdit] = useState<(MonumentDto & { note: string }) | null>(null);

  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const imageRef = useRef<L.ImageOverlay | null>(null);
  const fittedRef = useRef(false);
  const pickModeRef = useRef<'point' | 'zone' | null>(null);
  const pointPickedRef = useRef<((x: number, y: number) => void) | null>(null);
  const editMarkerRef = useRef<((id: string) => void) | null>(null);
  const deleteMarkerRef = useRef<((id: string) => void) | null>(null);
  const editMonumentRef = useRef<((token: string) => void) | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, mk, tm] = await Promise.all([client.getMap(server.id), client.listMarkers(server.id), client.getTeam(server.id)]);
      setMapData(m);
      setMarkers(mk);
      setTeam(tm);
      if (showHistory) setHistory(await client.listMarkerHistory(server.id));
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось загрузить карту.');
    } finally {
      setLoading(false);
    }
  }, [client, server.id, notify, showHistory]);

  useEffect(() => {
    fittedRef.current = false;
    setLoading(true);
    setModalOpen(false);
    setPicking(null);
    setShowHistory(false);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id, reloadKey]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void client
        .getTeam(server.id)
        .then(setTeam)
        .catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [client, server.id]);

  // Init Leaflet map once per server (after loading finishes so the map container exists).
  useEffect(() => {
    if (loading || !mapElRef.current) return;
    const map = L.map(mapElRef.current, { crs: L.CRS.Simple, minZoom: -3, maxZoom: 3, zoomSnap: 0.25, attributionControl: false, zoomControl: true });
    map.setView([0, 0], 0);
    mapRef.current = map;
    overlayRef.current = L.layerGroup().addTo(map);
    fittedRef.current = false;
    setMapReady(true);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!pickModeRef.current) return;
      const x = Math.round(e.latlng.lng);
      const y = Math.round(e.latlng.lat);
      pointPickedRef.current?.(x, y);
    });

    map.on('popupopen', (e: L.PopupEvent) => {
      const root = e.popup.getElement();
      if (!root) return;
      root.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.dataset.act;
          if (act === 'edit' && btn.dataset.id) editMarkerRef.current?.(btn.dataset.id);
          if (act === 'del' && btn.dataset.id) deleteMarkerRef.current?.(btn.dataset.id);
          if (act === 'mon' && btn.dataset.token) editMonumentRef.current?.(btn.dataset.token);
        });
      });
    });

    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      imageRef.current = null;
      setMapReady(false);
    };
  }, [loading, server.id]);

  // Map image.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapData || mapData.width <= 0 || mapData.height <= 0) return;
    if (imageRef.current) {
      imageRef.current.remove();
      imageRef.current = null;
    }
    if (mapData.image) {
      const bounds: L.LatLngBoundsExpression = [
        [0, 0],
        [mapData.height, mapData.width],
      ];
      const overlay = L.imageOverlay(mapData.image, bounds, { interactive: false });
      overlay.addTo(map);
      imageRef.current = overlay;
      if (!fittedRef.current) {
        map.fitBounds(bounds);
        map.setMaxBounds([
          [-mapData.height * 0.05, -mapData.width * 0.05],
          [mapData.height * 1.05, mapData.width * 1.05],
        ]);
        fittedRef.current = true;
      }
    }
  }, [mapData, mapReady]);

  // Redraw overlay.
  useEffect(() => {
    const group = overlayRef.current;
    const map = mapRef.current;
    if (!group || !map || !mapData) return;
    group.clearLayers();

    // Draft polygon while picking a zone.
    if (picking === 'zone' && draftPolygon.length) {
      const pts = draftPolygon.map((p) => [p.y, p.x] as [number, number]);
      if (pts.length >= 2) {
        L.polygon(pts, { color: '#facc15', weight: 2, dashArray: '6 4', fillOpacity: 0.12, interactive: false }).addTo(group);
      }
      draftPolygon.forEach((p, i) => {
        L.circleMarker([p.y, p.x], { radius: 5, color: '#facc15', fillColor: '#facc15', fillOpacity: 1, interactive: false }).addTo(group);
        L.tooltip({ permanent: true, direction: 'top', className: 'map-label', offset: [0, -6] }).setLatLng([p.y, p.x]).setContent(String(i + 1)).addTo(group);
      });
    }

    // Zones.
    if (layers.zones) {
      for (const m of markers) {
        if (m.kind !== 'zone' || !m.polygon || m.polygon.length < 3) continue;
        const tierColor = m.tier ? TIER_META[m.tier].color : m.color || '#94a3b8';
        const isT2 = m.tier === 'tier2';
        const poly = L.polygon(
          m.polygon.map((p) => [p.y, p.x] as [number, number]),
          {
            color: tierColor,
            weight: isT2 ? 3.5 : 2,
            fillColor: tierColor,
            fillOpacity: isT2 ? 0.22 : 0.12,
            dashArray: isT2 ? undefined : m.tier === 'tier1' ? '4 4' : '2 6',
          },
        ).addTo(group);
        poly.bindPopup(zonePopup(m, isAdmin));
      }
    }

    // Monuments (auto from Rust+ map, with tags).
    if (layers.monuments) {
      for (const mon of mapData.monuments) {
        if (mon.x <= 0 || mon.y <= 0) continue;
        const border = PRIORITY_COLOR[mon.priority];
        const tags = `${mon.recycler ? ' ♻' : ''}${mon.loot ? ' 💰' : ''}${mon.risk === 'high' ? ' ☠' : ''}`;
        const html = `<div class="map-label" style="border-color:${border};color:${mon.custom ? '#c4b5fd' : '#e2e8f0'}">${esc(mon.name)}${tags}</div>`;
        const icon = L.divIcon({ html, className: '', iconSize: undefined, iconAnchor: [0, 0] });
        L.marker([mon.y, mon.x], { icon, interactive: true, zIndexOffset: mon.priority === 'high' ? 300 : 100 })
          .bindPopup(monumentPopup(mon))
          .addTo(group);
      }
    }

    // Markers: bases, shops, pins, custom monuments.
    for (const m of markers) {
      if (m.kind === 'zone') continue;
      if (m.kind === 'base' && !layers.bases) continue;
      if (m.kind === 'shop' && !layers.shops) continue;
      if (m.kind === 'pin' && !layers.pins) continue;
      if (m.kind === 'monument' && !layers.monuments) continue;
      const c = markerCenter(m);
      const color = m.color || KIND_META[m.kind].color;
      const symbol = m.kind === 'base' ? '⌂' : m.kind === 'shop' ? '$' : m.kind === 'monument' ? '★' : '●';
      const size = m.kind === 'shop' ? 22 : 24;
      const html = `<div class="map-pin" style="background:${esc(color)};display:flex;align-items:center;justify-content:center;color:#0c0f14;font-weight:900;font-size:12px;width:${size}px;height:${size}px">${symbol}</div>`;
      const icon = L.divIcon({ html, className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2] });
      const marker = L.marker([c.y, c.x], { icon, zIndexOffset: 400 }).addTo(group);
      marker.bindPopup(markerPopup(m, isAdmin));
      if (m.title) {
        marker.bindTooltip(m.kind === 'shop' ? `$${m.title}` : m.title, { permanent: true, direction: 'right', offset: [12, 0], className: 'map-label' });
      }
    }

    // Live team.
    if (layers.team) {
      for (const member of team) {
        if (!member.online || (member.x === 0 && member.y === 0)) continue;
        const color = member.color || '#34d399';
        const initial = esc((member.name || '?').slice(0, 1).toUpperCase());
        const html = `<div style="width:22px;height:22px;border-radius:999px;background:${esc(color)};border:2px solid #0c0f14;box-shadow:0 0 0 2px rgba(255,255,255,.5);display:flex;align-items:center;justify-content:center;color:#0c0f14;font-weight:900;font-size:11px">${initial}</div>`;
        const icon = L.divIcon({ html, className: '', iconSize: [22, 22], iconAnchor: [11, 11] });
        L.marker([member.y, member.x], { icon, interactive: false, zIndexOffset: 700 })
          .bindTooltip(`${member.name}${member.alive ? '' : ' (мёртв)'}`, { permanent: true, direction: 'bottom', offset: [0, 10], className: 'map-label' })
          .addTo(group);
      }
    }
  }, [mapData, markers, team, layers, picking, draftPolygon, isAdmin, mapReady]);

  // Keep refs in sync for map handlers.
  useEffect(() => {
    editMarkerRef.current = (id) => openEdit(id);
    deleteMarkerRef.current = (id) => void removeMarker(id);
    editMonumentRef.current = (token) => {
      const mon = mapData?.monuments.find((x) => x.token === token);
      if (mon) setMonEdit({ ...mon });
    };
  });

  const openEdit = (id: string) => {
    const m = markers.find((x) => x.id === id);
    if (!m) return;
    setEditingId(m.id);
    setForm({
      kind: m.kind,
      title: m.title,
      description: m.description || '',
      color: m.color || KIND_META[m.kind].color,
      icon: m.icon || 'pin',
      tier: m.tier || '',
      activity: m.activity || '',
      status: m.status || 'active',
      clanSize: m.clanSize != null ? String(m.clanSize) : '',
      photoUrl: m.photoUrl || '',
      lootTags: (m.lootTags || []).join(', '),
      x: m.x,
      y: m.y,
      polygon: m.polygon || [],
    });
    setDraftPolygon(m.polygon || []);
    setPicking(null);
    setModalOpen(true);
  };

  const removeMarker = async (id: string) => {
    if (!window.confirm('Удалить метку? Запись останется в истории изменений.')) return;
    setBusy(`del-${id}`);
    try {
      await client.deleteMarker(server.id, id);
      mapRef.current?.closePopup();
      notify('ok', 'Метка удалена.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось удалить метку.');
    } finally {
      setBusy(null);
    }
  };

  const resetForm = (x: number | null = null, y: number | null = null) => {
    setEditingId(null);
    setForm(emptyForm(x, y));
    setDraftPolygon([]);
    setPicking(null);
  };

  const onPointPicked = useCallback((x: number, y: number) => {
    pointPickedRef.current = null;
    pickModeRef.current = null;
    setPicking(null);
    setForm((f) => ({ ...f, x, y }));
    setModalOpen(true);
  }, []);
  pointPickedRef.current = onPointPicked;

  const onZonePicked = useCallback((x: number, y: number) => {
    setDraftPolygon((pts) => [...pts, { x, y }]);
  }, []);
  // While in point mode use point handler, otherwise zone handler.
  useEffect(() => {
    if (picking === 'zone') {
      pointPickedRef.current = (x, y) => onZonePicked(x, y);
    } else if (picking === 'point') {
      pointPickedRef.current = (x, y) => onPointPicked(x, y);
    } else {
      pointPickedRef.current = null;
    }
    pickModeRef.current = picking;
    if (mapElRef.current) mapElRef.current.style.cursor = picking ? 'crosshair' : '';
  }, [picking, onPointPicked, onZonePicked]);

  const startPick = (mode: 'point' | 'zone') => {
    setModalOpen(false);
    setPicking(mode);
  };

  const saveMarker = async (e: FormEvent) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      notify('error', 'Нужно название метки.');
      return;
    }
    const isZone = form.kind === 'zone';
    if (isZone && form.polygon.length < 3) {
      notify('error', 'Для зоны нужно минимум 3 точки. Нажми «Перерисовать зону».');
      return;
    }
    if (!isZone && (form.x == null || form.y == null)) {
      notify('error', 'Укажи точку на карте.');
      return;
    }
    const center = isZone ? markerCenter({ ...(markers.find((m) => m.id === editingId) || ({} as MapMarkerDto)), polygon: form.polygon, x: 0, y: 0 }) : { x: form.x as number, y: form.y as number };
    const payload: MarkerPayload = {
      kind: form.kind,
      title,
      description: form.description.trim(),
      x: Math.round(center.x),
      y: Math.round(center.y),
      color: form.color,
      icon: form.icon,
      tier: form.kind === 'zone' && form.tier ? form.tier : null,
      activity: form.activity || null,
      status: form.status || null,
      clanSize: form.clanSize.trim() ? Number(form.clanSize) : null,
      photoUrl: form.photoUrl.trim() || null,
      lootTags: tagsOf(form.lootTags),
      polygon: isZone ? form.polygon : null,
    };
    setBusy('save');
    try {
      if (editingId) {
        await client.updateMarker(server.id, editingId, payload);
        notify('ok', 'Метка обновлена.');
      } else {
        await client.createMarker(server.id, payload);
        notify('ok', 'Метка добавлена.');
      }
      setModalOpen(false);
      resetForm();
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось сохранить метку.');
    } finally {
      setBusy(null);
    }
  };

  const saveMonument = async (e: FormEvent) => {
    e.preventDefault();
    if (!monEdit) return;
    setBusy('mon');
    try {
      await client.patchMonument(server.id, monEdit.token, {
        priority: monEdit.priority,
        activity: monEdit.activity,
        loot: monEdit.loot,
        recycler: monEdit.recycler,
        risk: monEdit.risk,
        note: monEdit.note,
      });
      notify('ok', 'Теги монумента сохранены.');
      setMonEdit(null);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось сохранить теги.');
    } finally {
      setBusy(null);
    }
  };

  const refreshMap = async () => {
    setBusy('refresh');
    try {
      await client.refreshMap(server.id);
      notify('ok', 'Карта запрошена у Rust+. Обновление может занять пару секунд.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось обновить карту.');
    } finally {
      setBusy(null);
    }
  };

  const toggleHistory = async () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next) {
      try {
        setHistory(await client.listMarkerHistory(server.id));
      } catch (error) {
        notify('error', error instanceof Error ? error.message : 'Не удалось загрузить историю.');
      }
    }
  };

  const finishZone = () => {
    if (draftPolygon.length < 3) {
      notify('error', 'Нужно минимум 3 точки зоны.');
      return;
    }
    setForm((f) => ({ ...f, kind: 'zone', polygon: draftPolygon }));
    setPicking(null);
    setModalOpen(true);
  };

  const zoneCount = markers.filter((m) => m.kind === 'zone').length;
  const baseCount = markers.filter((m) => m.kind === 'base').length;
  const shopCount = markers.filter((m) => m.kind === 'shop').length;
  const onlineTeam = useMemo(() => team.filter((t) => t.online).length, [team]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-slate-400">
        <Spinner /> Загружаю карту, метки и команду…
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
      <div className="space-y-3">
        <Card
          title={
            <>
              <MapIcon size={18} className="text-rust-accent" /> Карта сервера «{server.name}»
            </>
          }
          actions={
            <>
              <Badge tone="slate">{mapData?.width || 0}×{mapData?.height || 0}</Badge>
              <button type="button" className={btnGhost} onClick={() => void load()} disabled={busy !== null}>
                <RefreshCw size={14} /> Обновить
              </button>
              {isAdmin ? (
                <button type="button" className={btnGhost} onClick={() => void refreshMap()} disabled={busy !== null} title="Запросить карту и монументы у Rust+ (getMap)">
                  {busy === 'refresh' ? <Spinner size={13} /> : <RefreshCw size={14} />} Из Rust+
                </button>
              ) : null}
            </>
          }
          className="!p-3"
        >
          <div className="relative overflow-hidden rounded-xl border border-rust-line">
            <div ref={mapElRef} className="h-[560px] w-full bg-[#0a1a2b] xl:h-[calc(100vh-230px)] xl:min-h-[540px]" />

            {picking ? (
              <div className="absolute left-1/2 top-3 z-[900] flex max-w-[92%] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-500/50 bg-[#141923]/95 px-4 py-2.5 text-xs text-amber-100 shadow-xl backdrop-blur">
                {picking === 'point' ? (
                  <>
                    <Crosshair size={14} /> Кликни по карте — точка для метки.
                    <button type="button" className={btnGhost} onClick={() => setPicking(null)}>
                      Отмена
                    </button>
                  </>
                ) : (
                  <>
                    <Crosshair size={14} /> Кликай по углам зоны: точек {draftPolygon.length}.
                    <button type="button" className={btnPrimary} onClick={finishZone} disabled={draftPolygon.length < 3}>
                      Завершить зону
                    </button>
                    <button type="button" className={btnGhost} onClick={() => setDraftPolygon([])} disabled={!draftPolygon.length}>
                      Сбросить
                    </button>
                    <button type="button" className={btnGhost} onClick={() => setPicking(null)}>
                      Отмена
                    </button>
                  </>
                )}
              </div>
            ) : null}

            {!mapData?.image ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-slate-400">
                Карта ещё не загружена с Rust+. {isAdmin ? 'Нажми «Из Rust+».' : 'Попроси админа обновить карту.'} Метки можно ставить и без картинки.
              </div>
            ) : null}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Координаты — в системе карты Rust+ (x вправо, y вниз). Метки синхронизируются между участниками через WebSocket, история изменений хранится в БД. Позиции команды опрашиваются через <span className="font-mono">getTeamInfo</span> не чаще раза в 10 секунд.
          </p>
        </Card>
      </div>

      <div className="space-y-4">
        <Card
          title={
            <>
              <Layers size={18} className="text-rust-accent" /> Слои
            </>
          }
          actions={
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                resetForm();
                setModalOpen(true);
              }}
            >
              <Plus size={15} /> Метка
            </button>
          }
        >
          <div className="space-y-1.5 text-sm">
            <LayerToggle label="Зоны и тиры" count={zoneCount} checked={layers.zones} onChange={(v) => setLayers({ ...layers, zones: v })} />
            <LayerToggle label="Монументы (Rust+)" count={mapData?.monuments.length || 0} checked={layers.monuments} onChange={(v) => setLayers({ ...layers, monuments: v })} />
            <LayerToggle label="Базы и укрытия" count={baseCount} checked={layers.bases} onChange={(v) => setLayers({ ...layers, bases: v })} />
            <LayerToggle label="Магазины и вендинги" count={shopCount} checked={layers.shops} onChange={(v) => setLayers({ ...layers, shops: v })} />
            <LayerToggle label="Прочие метки" count={markers.filter((m) => m.kind === 'pin' || m.kind === 'monument').length} checked={layers.pins} onChange={(v) => setLayers({ ...layers, pins: v })} />
            <LayerToggle label={`Команда онлайн (${onlineTeam}/${team.length})`} count={team.length} checked={layers.team} onChange={(v) => setLayers({ ...layers, team: v })} />
          </div>
        </Card>

        <Card title={<>Легенда</>}>
          <div className="space-y-2 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <span className="inline-block h-3 w-6 rounded-sm border-2 border-yellow-400 bg-yellow-400/25" /> Тир 2 — приоритетная зона
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-3 w-6 rounded-sm border-2 border-sky-400 bg-sky-400/15" style={{ borderStyle: 'dashed' }} /> Тир 1
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-3 w-6 rounded-sm border-2 border-violet-400 bg-violet-400/15" style={{ borderStyle: 'dotted' }} /> Тир 3
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Монументы:</span> рамка = приоритет <span className="text-orange-400">высокий</span> / <span className="text-sky-400">средний</span> / <span className="text-slate-400">низкий</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Badge tone="green">♻ переработчик</Badge>
              <Badge tone="yellow">💰 лут</Badge>
              <Badge tone="red">☠ опасно</Badge>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400 text-[10px] font-black text-slate-900">A</span> тиммейт онлайн (обновление ~5–10 с)
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-[11px] font-black text-slate-900">⌂</span> база · <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-400 text-[11px] font-black text-slate-900">$</span> магазин
            </div>
            <div className="pt-1 text-[11px] text-slate-500">
              Статусы баз: активна / отрейджена / заброшена, размер клана, заметки, фото по ссылке и теги лута — в попапе метки.
            </div>
          </div>
        </Card>

        <Card
          title={
            <>
              <History size={18} className="text-rust-accent" /> История изменений
            </>
          }
          actions={
            <button type="button" className={btnGhost} onClick={() => void toggleHistory()}>
              {showHistory ? <EyeOff size={14} /> : <Eye size={14} />} {showHistory ? 'Скрыть' : 'Показать'}
            </button>
          }
        >
          {!showHistory ? (
            <p className="text-xs text-slate-500">Кто создал, изменил или удалил метку — последние 50 записей.</p>
          ) : history.length === 0 ? (
            <p className="text-xs text-slate-500">История пуста.</p>
          ) : (
            <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
              {history.map((h) => (
                <div key={h.id} className="rounded-lg border border-rust-line bg-black/20 px-2.5 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={h.action === 'create' ? 'green' : h.action === 'delete' ? 'red' : 'blue'}>
                      {h.action === 'create' ? 'создал' : h.action === 'delete' ? 'удалил' : 'изменил'}
                    </Badge>
                    <span className="text-[11px] text-slate-500">{formatDateTime(h.createdAt)}</span>
                  </div>
                  <div className="mt-1 font-semibold text-slate-200">{h.snapshot.title || 'Без названия'}</div>
                  <div className="text-[11px] text-slate-400">
                    {h.actor} · {h.snapshot.kind ? KIND_META[h.snapshot.kind]?.short || h.snapshot.kind : '—'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Marker form modal */}
      <Modal
        open={modalOpen}
        title={editingId ? 'Изменить метку' : 'Новая метка'}
        onClose={() => {
          setModalOpen(false);
          resetForm();
        }}
        wide
        footer={
          <>
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                setModalOpen(false);
                resetForm();
              }}
            >
              Отмена
            </button>
            <button type="submit" form="marker-form" className={btnPrimary} disabled={busy !== null}>
              {busy === 'save' ? <Spinner size={14} /> : null} Сохранить метку
            </button>
          </>
        }
      >
        <form id="marker-form" onSubmit={saveMarker} className="grid gap-4 md:grid-cols-2">
          <Field label="Тип метки">
            <select
              className={inputCls}
              value={form.kind}
              onChange={(e) => {
                const kind = e.target.value as MarkerKind;
                setForm((f) => ({ ...f, kind, color: f.color === KIND_META[f.kind].color ? KIND_META[kind].color : f.color }));
              }}
            >
              {(Object.keys(KIND_META) as MarkerKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_META[k].label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Название">
            <input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="База соседей / Аирфилд / Тир-2 зона" autoFocus />
          </Field>

          <div className="md:col-span-2 rounded-xl border border-rust-line bg-black/20 p-3">
            {form.kind === 'zone' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                  <span>
                    Точек полигона: <b>{form.polygon.length}</b>
                  </span>
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => {
                      setDraftPolygon([]);
                      setForm((f) => ({ ...f, polygon: [] }));
                      setModalOpen(false);
                      setPicking('zone');
                    }}
                  >
                    <Crosshair size={14} /> Перерисовать зону на карте
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">Кликай по углам зоны на карте. Минимум 3 точки. Потом нажми «Завершить зону».</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span>
                  Точка на карте: {form.x != null && form.y != null ? <b className="font-mono">x {form.x} · y {form.y}</b> : <span className="text-amber-300">не выбрана</span>}
                </span>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => {
                    setModalOpen(false);
                    setPicking('point');
                  }}
                >
                  <Crosshair size={14} /> Указать на карте
                </button>
              </div>
            )}
          </div>

          <Field label="Цвет">
            <div className="flex items-center gap-2">
              <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-10 w-14 cursor-pointer rounded-lg border border-rust-line bg-black/30" />
              <span className="font-mono text-xs text-slate-400">{form.color}</span>
            </div>
          </Field>
          <Field label="Описание / заметка">
            <input className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Что внутри, где вход, кто хозяин" />
          </Field>

          {form.kind === 'zone' ? (
            <>
              <Field label="Тир зоны" hint="Тир 2 подсвечивается жёлтым и рисуется толстой линией.">
                <select className={inputCls} value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value as '' | ZoneTier })}>
                  <option value="">Без тира</option>
                  <option value="tier1">Тир 1</option>
                  <option value="tier2">Тир 2 — приоритет</option>
                  <option value="tier3">Тир 3</option>
                </select>
              </Field>
              <Field label="Активность">
                <PrioritySelect value={form.activity} onChange={(v) => setForm({ ...form, activity: v })} />
              </Field>
            </>
          ) : null}

          {form.kind === 'base' ? (
            <>
              <Field label="Статус базы">
                <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as '' | MarkerStatus })}>
                  <option value="active">Активна</option>
                  <option value="raided">Отрейджена</option>
                  <option value="abandoned">Заброшена</option>
                </select>
              </Field>
              <Field label="Размер клана (человек)">
                <input className={inputCls} inputMode="numeric" value={form.clanSize} onChange={(e) => setForm({ ...form, clanSize: e.target.value })} placeholder="3" />
              </Field>
              <Field label="Теги лута" hint="Через запятую: HQM, склад, турели, автомобили…">
                <input className={inputCls} value={form.lootTags} onChange={(e) => setForm({ ...form, lootTags: e.target.value })} placeholder="HQM, турели, авто" />
              </Field>
              <Field label="Фото (ссылка)" hint="Любая ссылка на скриншот. Показывается в попапе метки.">
                <input className={inputCls} value={form.photoUrl} onChange={(e) => setForm({ ...form, photoUrl: e.target.value })} placeholder="https://…" />
              </Field>
            </>
          ) : null}

          {form.kind === 'shop' || form.kind === 'monument' || form.kind === 'pin' ? (
            <>
              <Field label="Активность">
                <PrioritySelect value={form.activity} onChange={(v) => setForm({ ...form, activity: v })} />
              </Field>
              <Field label="Заметка / теги" hint="Для магазина: что продаёт. Для монумента: лут и опасности.">
                <input className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Продаёт HQM, продаёт скрап" />
              </Field>
            </>
          ) : null}
        </form>
      </Modal>

      {/* Monument edit modal */}
      <Modal
        open={monEdit !== null}
        title={monEdit ? `Монумент: ${monEdit.name}` : 'Монумент'}
        onClose={() => setMonEdit(null)}
        footer={
          <>
            <button type="button" className={btnGhost} onClick={() => setMonEdit(null)}>
              Отмена
            </button>
            <button type="submit" form="mon-form" className={btnPrimary} disabled={busy !== null}>
              {busy === 'mon' ? <Spinner size={14} /> : null} Сохранить теги
            </button>
          </>
        }
      >
        {monEdit ? (
          <form id="mon-form" onSubmit={saveMonument} className="grid gap-3 sm:grid-cols-2">
            <Field label="Приоритет для клана">
              <select className={inputCls} value={monEdit.priority} onChange={(e) => setMonEdit({ ...monEdit, priority: e.target.value as Priority })}>
                <option value="high">Высокий</option>
                <option value="medium">Средний</option>
                <option value="low">Низкий</option>
              </select>
            </Field>
            <Field label="Активность (обычно там люди)">
              <select className={inputCls} value={monEdit.activity} onChange={(e) => setMonEdit({ ...monEdit, activity: e.target.value as Priority })}>
                <option value="high">Высокая</option>
                <option value="medium">Средняя</option>
                <option value="low">Низкая</option>
              </select>
            </Field>
            <Field label="Риск">
              <select className={inputCls} value={monEdit.risk} onChange={(e) => setMonEdit({ ...monEdit, risk: e.target.value as Priority })}>
                <option value="high">Высокий</option>
                <option value="medium">Средний</option>
                <option value="low">Низкий</option>
              </select>
            </Field>
            <div className="flex items-end gap-4 pb-1">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={monEdit.loot} onChange={(e) => setMonEdit({ ...monEdit, loot: e.target.checked })} className="accent-orange-500" /> Есть лут
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={monEdit.recycler} onChange={(e) => setMonEdit({ ...monEdit, recycler: e.target.checked })} className="accent-orange-500" /> Переработчик
              </label>
            </div>
            <div className="sm:col-span-2">
              <Field label="Заметка">
                <textarea className={cx(inputCls, 'min-h-[74px]')} value={monEdit.note} onChange={(e) => setMonEdit({ ...monEdit, note: e.target.value })} placeholder="Например: приходить с 3+ людьми, много дверей, рядом патронный" />
              </Field>
            </div>
            <p className="sm:col-span-2 text-[11px] text-slate-500">
              Это ручные теги поверх автоматических монументов из Rust+ (getMap). Теги общие для всего клана и попадают в историю.
            </p>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}

function LayerToggle({ label, count, checked, onChange }: { label: string; count: number; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2 hover:border-slate-600">
      <span className="flex items-center gap-2">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-orange-500" />
        {label}
      </span>
      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-slate-400">{count}</span>
    </label>
  );
}

function PrioritySelect({ value, onChange }: { value: '' | Priority; onChange: (v: '' | Priority) => void }) {
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value as '' | Priority)}>
      <option value="">Не задано</option>
      <option value="high">Высокая</option>
      <option value="medium">Средняя</option>
      <option value="low">Низкая</option>
    </select>
  );
}

function zonePopup(m: MapMarkerDto, isAdmin: boolean): string {
  const tier = m.tier ? `<div>Тир: <b style="color:${TIER_META[m.tier].color}">${TIER_META[m.tier].label}</b></div>` : '';
  const act = m.activity ? `<div>Активность: <b>${PRIORITY_LABEL[m.activity]}</b></div>` : '';
  const buttons = `<div><button data-act="edit" data-id="${esc(m.id)}">✎ Изменить</button>${isAdmin ? `<button data-act="del" data-id="${esc(m.id)}">Удалить</button>` : ''}</div>`;
  return `<div style="min-width:170px"><div style="font-weight:800;font-size:14px;margin-bottom:4px">${esc(m.title || 'Зона')}</div>${tier}${act}${m.description ? `<div style="color:#94a3b8;margin-top:4px">${esc(m.description)}</div>` : ''}${buttons}</div>`;
}

function monumentPopup(mon: MonumentDto): string {
  const row = (label: string, value: string) => `<div style="display:flex;justify-content:space-between;gap:12px"><span style="color:#94a3b8">${label}</span><b>${value}</b></div>`;
  return `<div style="min-width:200px">
    <div style="font-weight:800;font-size:14px;margin-bottom:4px">${esc(mon.name)}${mon.custom ? ' <span style="color:#c4b5fd;font-weight:600;font-size:11px">свои теги</span>' : ''}</div>
    ${row('Приоритет', `<span style="color:${PRIORITY_COLOR[mon.priority]}">${PRIORITY_LABEL[mon.priority]}</span>`)}
    ${row('Активность', PRIORITY_LABEL[mon.activity])}
    ${row('Риск', `<span style="color:${PRIORITY_COLOR[mon.risk]}">${PRIORITY_LABEL[mon.risk]}</span>`)}
    ${row('Лут', mon.loot ? 'есть' : 'нет')}
    ${row('Переработчик', mon.recycler ? 'есть' : 'нет')}
    ${mon.note ? `<div style="color:#cbd5e1;margin-top:6px">${esc(mon.note)}</div>` : ''}
    <div><button data-act="mon" data-token="${esc(mon.token)}">✎ Теги монумента</button></div>
  </div>`;
}

function markerPopup(m: MapMarkerDto, isAdmin: boolean): string {
  const meta = KIND_META[m.kind];
  const rows: string[] = [];
  if (m.kind === 'base') {
    if (m.status) rows.push(`<div>Статус: <b style="color:${m.status === 'active' ? '#34d399' : m.status === 'raided' ? '#f87171' : '#94a3b8'}">${STATUS_LABEL[m.status]}</b></div>`);
    if (m.clanSize != null) rows.push(`<div>Клан: <b>${m.clanSize} чел.</b></div>`);
  }
  if (m.kind === 'shop' || m.kind === 'monument' || m.kind === 'pin') rows.push(`<div>Тип: <b>${meta.short}</b></div>`);
  if (m.activity) rows.push(`<div>Активность: <b>${PRIORITY_LABEL[m.activity]}</b></div>`);
  const tags = (m.lootTags || []).map((t) => `<span style="display:inline-block;border:1px solid #334155;border-radius:999px;padding:1px 7px;font-size:11px;margin:2px 3px 0 0;color:#fcd34d">${esc(t)}</span>`).join('');
  const photo = m.photoUrl ? `<a href="${esc(m.photoUrl)}" target="_blank" rel="noreferrer"><img src="${esc(m.photoUrl)}" alt="" style="margin-top:6px;max-width:220px;max-height:130px;border-radius:8px;border:1px solid #334155;display:block" /></a>` : '';
  const by = `<div style="color:#64748b;font-size:11px;margin-top:4px">${esc(m.createdBy || '—')} · ${formatDateTime(m.updatedAt || m.createdAt)}</div>`;
  return `<div style="min-width:180px;max-width:240px">
    <div style="font-weight:800;font-size:14px;margin-bottom:2px">${esc(m.title)}</div>
    <div style="color:${meta.color};font-size:11px;font-weight:700;margin-bottom:4px">${meta.short}</div>
    ${rows.join('')}
    ${m.description ? `<div style="color:#cbd5e1;margin-top:5px">${esc(m.description)}</div>` : ''}
    ${tags ? `<div style="margin-top:5px">${tags}</div>` : ''}
    ${photo}
    ${by}
    <div><button data-act="edit" data-id="${esc(m.id)}">✎ Изменить</button>${isAdmin ? `<button data-act="del" data-id="${esc(m.id)}">Удалить</button>` : ''}</div>
  </div>`;
}
