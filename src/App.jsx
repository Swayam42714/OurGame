import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  geoCentroid,
  geoDistance,
  geoGraticule10,
  geoMercator,
  geoNaturalEarth1,
  geoOrthographic,
  geoPath,
} from "d3-geo";
import {
  Eye,
  EyeOff,
  Globe2,
  Map as MapIcon,
  Minus,
  Plus,
  RefreshCcw,
  RotateCcw,
} from "lucide-react";
import { CONTINENTS, GLOBE_VIEWS, getCountriesForRegion } from "./geoData.js";

const BOARD_HEIGHT = 530;
const TRAY_ROW_HEIGHT = 86;
const MIN_TRAY_HEIGHT = 190;
const MIN_WIDTH = 360;
const MAX_WIDTH = 1120;
const SNAP_DISTANCE = 28;
const COLORS = [
  "#f06f5f",
  "#f4b84a",
  "#38a983",
  "#4997d0",
  "#b981d6",
  "#e26f99",
  "#6bbf59",
  "#e3903f",
];
const ROUND_SIZES = [12, 24, "all"];
const INSET_COUNTRIES = {
  europe: ["Iceland"],
  oceania: ["New Zealand", "Fiji", "New Caledonia", "Solomon Is.", "Vanuatu"],
};

function seededRandom(seed) {
  let value = seed % 2147483647;
  if (value <= 0) value += 2147483646;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function shuffle(items, seed) {
  const random = seededRandom(seed);
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function useBoardWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(920);

  useEffect(() => {
    if (!ref.current) return undefined;

    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = Math.round(entry.contentRect.width);
      setWidth(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, nextWidth)));
    });

    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return [ref, width];
}

function getInsetRect(regionId, width) {
  if (!INSET_COUNTRIES[regionId]) return null;

  const insetWidth = Math.min(width < 620 ? 128 : 178, width * 0.34);
  const insetHeight = regionId === "oceania" ? 142 : 118;

  return {
    x: width - insetWidth - 22,
    y: 24,
    width: insetWidth,
    height: insetHeight,
  };
}

function makeMainProjection(regionId, globeViewId, width, focusCountries) {
  const mapExtent = [
    [28, 24],
    [width - 28, BOARD_HEIGHT - 24],
  ];

  if (regionId === "world") {
    const globeView = GLOBE_VIEWS.find((view) => view.id === globeViewId) || GLOBE_VIEWS[0];
    return geoOrthographic()
      .rotate([-globeView.center[0], -globeView.center[1]])
      .clipAngle(90)
      .precision(0.6)
      .fitExtent(mapExtent, { type: "Sphere" });
  }

  const collection = { type: "FeatureCollection", features: focusCountries };
  const projection = regionId === "oceania" ? geoNaturalEarth1() : geoMercator();
  return projection.precision(0.45).fitExtent(mapExtent, collection);
}

function makeMapLayout(regionId, globeViewId, width, regionCountries) {
  const insetNames = new Set(INSET_COUNTRIES[regionId] || []);
  const focusCountries = regionCountries.filter((country) => !insetNames.has(country.name));
  const mainProjection = makeMainProjection(
    regionId,
    globeViewId,
    width,
    focusCountries.length > 0 ? focusCountries : regionCountries,
  );
  const mainPath = geoPath(mainProjection);
  const insetRect = getInsetRect(regionId, width);

  if (!insetRect) {
    return {
      focusCountries: regionCountries,
      insets: [],
      insetByName: new Map(),
      mainPath,
    };
  }

  const insetCountries = regionCountries.filter((country) => insetNames.has(country.name));
  const insetProjection = geoNaturalEarth1()
    .precision(0.45)
    .fitExtent(
      [
        [insetRect.x + 14, insetRect.y + 14],
        [insetRect.x + insetRect.width - 14, insetRect.y + insetRect.height - 14],
      ],
      { type: "FeatureCollection", features: insetCountries },
    );
  const inset = {
    id: `${regionId}-inset`,
    countries: insetCountries,
    path: geoPath(insetProjection),
    rect: insetRect,
  };
  const insetByName = new Map(insetCountries.map((country) => [country.name, inset]));

  return {
    focusCountries,
    insets: [inset],
    insetByName,
    mainPath,
  };
}

function isVisibleOnGlobe(country, globeViewId) {
  const globeView = GLOBE_VIEWS.find((view) => view.id === globeViewId) || GLOBE_VIEWS[0];
  return geoDistance(geoCentroid(country), globeView.center) < 1.42;
}

function trayMetrics(count, width) {
  const maxColumns = width < 620 ? 4 : width < 900 ? 6 : 8;
  const columns = Math.max(1, Math.min(count, maxColumns));
  const rows = Math.ceil(count / columns);
  const height = Math.max(MIN_TRAY_HEIGHT, rows * TRAY_ROW_HEIGHT + 44);

  return { columns, rows, height };
}

function slotPosition(index, count, width) {
  const { columns, height } = trayMetrics(count, width);
  const column = index % columns;
  const row = Math.floor(index / columns);
  const trayTop = BOARD_HEIGHT + 22;
  const cellWidth = width / columns;
  const cellHeight = (height - 34) / Math.ceil(count / columns);

  return {
    x: cellWidth * column + cellWidth / 2,
    y: trayTop + cellHeight * row + cellHeight / 2,
  };
}

function trayScale(country, path, count, width) {
  const bounds = path.bounds(country);
  const pieceWidth = Math.max(1, bounds[1][0] - bounds[0][0]);
  const pieceHeight = Math.max(1, bounds[1][1] - bounds[0][1]);
  const { columns } = trayMetrics(count, width);
  const cellWidth = width / columns;
  const scaleX = (cellWidth * 0.72) / pieceWidth;
  const scaleY = (TRAY_ROW_HEIGHT * 0.68) / pieceHeight;

  return Math.min(1, scaleX, scaleY);
}

function pieceTransform(country, path, position, scale) {
  const centroid = path.centroid(country);
  return `translate(${position.x} ${position.y}) scale(${scale}) translate(${-centroid[0]} ${-centroid[1]})`;
}

function zoomTransform(width, zoom) {
  const centerX = width / 2;
  const centerY = BOARD_HEIGHT / 2;
  return `translate(${centerX} ${centerY}) scale(${zoom}) translate(${-centerX} ${-centerY})`;
}

function zoomPoint(point, width, zoom) {
  const centerX = width / 2;
  const centerY = BOARD_HEIGHT / 2;
  return {
    x: centerX + (point[0] - centerX) * zoom,
    y: centerY + (point[1] - centerY) * zoom,
  };
}

function toSvgPoint(svg, event) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  return point.matrixTransform(svg.getScreenCTM().inverse());
}

export default function App() {
  const [activeRegion, setActiveRegion] = useState("africa");
  const [globeView, setGlobeView] = useState("americas");
  const [pieceCount, setPieceCount] = useState("all");
  const [showHints, setShowHints] = useState(false);
  const [mapZoom, setMapZoom] = useState(1);
  const [seed, setSeed] = useState(2407);
  const [resetTick, setResetTick] = useState(0);
  const [positions, setPositions] = useState({});
  const [placed, setPlaced] = useState({});
  const [activePiece, setActivePiece] = useState(null);
  const [boardRef, width] = useBoardWidth();
  const svgRef = useRef(null);
  const dragRef = useRef(null);

  const regionCountries = useMemo(() => {
    const candidates = getCountriesForRegion(activeRegion);
    if (activeRegion !== "world") return candidates;
    return candidates.filter((country) => isVisibleOnGlobe(country, globeView));
  }, [activeRegion, globeView]);

  const mapLayout = useMemo(
    () => makeMapLayout(activeRegion, globeView, width, regionCountries),
    [activeRegion, globeView, regionCountries, width],
  );

  const countryPath = useCallback(
    (country) => mapLayout.insetByName.get(country.name)?.path || mapLayout.mainPath,
    [mapLayout],
  );

  const countryTarget = useCallback(
    (country) => {
      const targetPath = countryPath(country);
      const centroid = targetPath.centroid(country);
      if (mapLayout.insetByName.has(country.name)) {
        return { x: centroid[0], y: centroid[1] };
      }

      return zoomPoint(centroid, width, mapZoom);
    },
    [countryPath, mapLayout, mapZoom, width],
  );

  useEffect(() => {
    setMapZoom(1);
  }, [activeRegion, globeView]);

  const selectedCountries = useMemo(() => {
    const playable = regionCountries.filter((country) => {
      const centroid = countryPath(country).centroid(country);
      return Number.isFinite(centroid[0]) && Number.isFinite(centroid[1]);
    });
    const limit = pieceCount === "all" ? playable.length : Math.min(pieceCount, playable.length);
    return shuffle(playable, seed).slice(0, limit);
  }, [countryPath, pieceCount, regionCountries, seed]);

  useEffect(() => {
    const nextPositions = {};
    const nextPlaced = {};

    selectedCountries.forEach((country, index) => {
      const slot = slotPosition(index, selectedCountries.length, width);
      nextPositions[country.gameId] = slot;
      nextPlaced[country.gameId] = false;
    });

    setPositions(nextPositions);
    setPlaced(nextPlaced);
    setActivePiece(null);
  }, [countryPath, resetTick, selectedCountries, width]);

  const placedCount = useMemo(
    () => Object.values(placed).filter(Boolean).length,
    [placed],
  );

  const resetPuzzle = useCallback(() => {
    setSeed((current) => current + 97);
  }, []);

  const resetPieces = useCallback(() => {
    setResetTick((current) => current + 1);
  }, []);

  const handlePointerDown = useCallback(
    (event, country) => {
      if (placed[country.gameId]) return;
      const svg = svgRef.current;
      if (!svg) return;

      event.currentTarget.setPointerCapture(event.pointerId);
      const point = toSvgPoint(svg, event);
      const currentPosition = positions[country.gameId] || {
        x: countryTarget(country).x,
        y: countryTarget(country).y,
      };
      dragRef.current = {
        id: country.gameId,
        pointerId: event.pointerId,
        startPoint: point,
        startPosition: currentPosition,
      };
      setActivePiece(country.gameId);
    },
    [countryTarget, placed, positions],
  );

  const handlePointerMove = useCallback((event) => {
    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || !svg) return;

    const point = toSvgPoint(svg, event);
    const dx = point.x - drag.startPoint.x;
    const dy = point.y - drag.startPoint.y;
    const nextPosition = {
      x: drag.startPosition.x + dx,
      y: drag.startPosition.y + dy,
    };
    dragRef.current = {
      ...drag,
      latestPosition: nextPosition,
    };
    setPositions((current) => ({
      ...current,
      [drag.id]: nextPosition,
    }));
  }, []);

  const finishDrag = useCallback((event) => {
    const drag = dragRef.current;
    if (!drag) return;

    const country = selectedCountries.find((candidate) => candidate.gameId === drag.id);
    const target = country ? countryTarget(country) : { x: 0, y: 0 };
    const finalPosition = drag.latestPosition || positions[drag.id] || { x: 0, y: 0 };
    const distance = Math.hypot(finalPosition.x - target.x, finalPosition.y - target.y);
    if (distance <= SNAP_DISTANCE) {
      setPositions((current) => ({
        ...current,
        [drag.id]: target,
      }));
      setPlaced((current) => ({
        ...current,
        [drag.id]: true,
      }));
    }

    if (event.currentTarget?.releasePointerCapture) {
      try {
        event.currentTarget.releasePointerCapture(drag.pointerId);
      } catch {
        // Browsers can release capture automatically when a pointer ends.
      }
    }

    dragRef.current = null;
    setActivePiece(null);
  }, [countryTarget, positions, selectedCountries]);

  const currentRegion = CONTINENTS.find((region) => region.id === activeRegion);
  const isGlobe = activeRegion === "world";
  const trayHeight = trayMetrics(selectedCountries.length, width).height;
  const totalHeight = BOARD_HEIGHT + trayHeight;

  const orderedPieces = useMemo(() => {
    const base = [...selectedCountries];
    if (!activePiece) return base;
    return [...base.filter((country) => country.gameId !== activePiece), base.find((country) => country.gameId === activePiece)].filter(Boolean);
  }, [activePiece, selectedCountries]);

  const colorById = useMemo(
    () =>
      Object.fromEntries(
        selectedCountries.map((country, index) => [
          country.gameId,
          COLORS[index % COLORS.length],
        ]),
      ),
    [selectedCountries],
  );
  const mainMapTransform = zoomTransform(width, mapZoom);

  return (
    <main className="app-shell">
      <section className="topbar">
        <div>
          <div className="brand-row">
            {isGlobe ? <Globe2 size={24} /> : <MapIcon size={24} />}
            <h1>GeoFit</h1>
          </div>
          <p>{currentRegion.label}</p>
        </div>

        <div className="score-panel" aria-live="polite">
          <strong>
            {placedCount}/{selectedCountries.length}
          </strong>
          <span>placed</span>
        </div>
      </section>

      <section className="control-band" aria-label="Puzzle controls">
        <div className="segmented region-tabs">
          {CONTINENTS.map((region) => (
            <button
              className={region.id === activeRegion ? "active" : ""}
              key={region.id}
              onClick={() => setActiveRegion(region.id)}
              type="button"
            >
              {region.label}
            </button>
          ))}
        </div>

        <div className="control-row">
          <div className="segmented compact">
            {ROUND_SIZES.map((count) => (
              <button
                className={pieceCount === count ? "active" : ""}
                key={count}
                onClick={() => setPieceCount(count)}
                type="button"
              >
                {count === "all" ? "All" : count}
              </button>
            ))}
          </div>

          <button
            aria-pressed={showHints}
            className={`toggle-button ${showHints ? "active" : ""}`}
            onClick={() => setShowHints((current) => !current)}
            type="button"
          >
            {showHints ? <Eye size={17} /> : <EyeOff size={17} />}
            Hints
          </button>

          <button
            className="icon-button"
            disabled={mapZoom <= 0.76}
            onClick={() => setMapZoom((current) => Math.max(0.75, current - 0.15))}
            title="Zoom out"
            type="button"
          >
            <Minus size={18} />
          </button>
          <button
            className="icon-button"
            disabled={mapZoom >= 1.9}
            onClick={() => setMapZoom((current) => Math.min(1.9, current + 0.15))}
            title="Zoom in"
            type="button"
          >
            <Plus size={18} />
          </button>

          {isGlobe && (
            <div className="segmented globe-tabs">
              {GLOBE_VIEWS.map((view) => (
                <button
                  className={globeView === view.id ? "active" : ""}
                  key={view.id}
                  onClick={() => setGlobeView(view.id)}
                  type="button"
                >
                  {view.label}
                </button>
              ))}
            </div>
          )}

          <button className="icon-button" onClick={resetPieces} title="Reset" type="button">
            <RotateCcw size={18} />
          </button>
          <button className="primary-button" onClick={resetPuzzle} type="button">
            <RefreshCcw size={17} />
            New puzzle
          </button>
        </div>
      </section>

      <section className="game-wrap" ref={boardRef}>
        <svg
          aria-label={`${currentRegion.label} country puzzle`}
          className={isGlobe ? "game-board globe-board" : "game-board"}
          onPointerMove={handlePointerMove}
          ref={svgRef}
          role="img"
          viewBox={`0 0 ${width} ${totalHeight}`}
        >
          <defs>
            <filter id="pieceShadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="6" floodColor="#12333a" floodOpacity="0.22" stdDeviation="7" />
            </filter>
            <clipPath id="boardClip">
              <rect width={width} height={BOARD_HEIGHT} rx="8" />
            </clipPath>
          </defs>

          <rect className="ocean" width={width} height={BOARD_HEIGHT} rx="8" />
          <g clipPath="url(#boardClip)">
            <g transform={mainMapTransform}>
              {isGlobe && (
                <>
                  <path className="sphere" d={mapLayout.mainPath({ type: "Sphere" }) || ""} />
                  <path className="graticule" d={mapLayout.mainPath(geoGraticule10()) || ""} />
                </>
              )}

              <g className={showHints ? "target-map hints-on" : "target-map"}>
                {mapLayout.focusCountries.map((country) => (
                  <path d={mapLayout.mainPath(country) || ""} key={country.gameId} />
                ))}
              </g>

              {showHints && (
                <g className="target-slots">
                  {selectedCountries
                    .filter((country) => !mapLayout.insetByName.has(country.name))
                    .map((country) => (
                      <path d={mapLayout.mainPath(country) || ""} key={country.gameId} />
                    ))}
                </g>
              )}
            </g>
          </g>

          {mapLayout.insets.map((inset) => (
            <g className="inset-map" key={inset.id}>
              <rect
                height={inset.rect.height}
                rx="8"
                width={inset.rect.width}
                x={inset.rect.x}
                y={inset.rect.y}
              />
              <g className={showHints ? "target-map hints-on" : "target-map"}>
                {inset.countries.map((country) => (
                  <path d={inset.path(country) || ""} key={country.gameId} />
                ))}
              </g>
              {showHints && (
                <g className="target-slots">
                  {selectedCountries
                    .filter((country) => mapLayout.insetByName.get(country.name)?.id === inset.id)
                    .map((country) => (
                      <path d={inset.path(country) || ""} key={country.gameId} />
                    ))}
                </g>
              )}
            </g>
          ))}

          <line className="tray-divider" x1="18" x2={width - 18} y1={BOARD_HEIGHT} y2={BOARD_HEIGHT} />
          <rect className="tray-zone" x="0" y={BOARD_HEIGHT} width={width} height={trayHeight} />

          <g className="pieces">
            {orderedPieces.map((country) => {
              const isPlaced = placed[country.gameId];
              const path = countryPath(country);
              const position =
                isPlaced ? countryTarget(country) : positions[country.gameId] || countryTarget(country);
              const isDragging = activePiece === country.gameId;
              const isInsetPiece = mapLayout.insetByName.has(country.name);
              const scale = isPlaced || isDragging
                ? isInsetPiece ? 1 : mapZoom
                : trayScale(country, path, selectedCountries.length, width);
              const color = colorById[country.gameId] || COLORS[0];

              return (
                <g
                  className={`piece ${isPlaced ? "placed" : ""} ${isDragging ? "dragging" : ""}`}
                  key={country.gameId}
                  onPointerCancel={finishDrag}
                  onPointerDown={(event) => handlePointerDown(event, country)}
                  onPointerUp={finishDrag}
                  style={{ "--piece-color": color }}
                  transform={pieceTransform(country, path, position, scale)}
                >
                  <path d={path(country) || ""} filter={isPlaced ? undefined : "url(#pieceShadow)"} />
                  <title>{country.name}</title>
                </g>
              );
            })}
          </g>
        </svg>

        {placedCount === selectedCountries.length && selectedCountries.length > 0 && (
          <div className="win-banner">
            <strong>Map complete</strong>
            <button onClick={resetPuzzle} type="button">Next</button>
          </div>
        )}
      </section>
    </main>
  );
}
