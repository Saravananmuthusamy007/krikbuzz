import { useCallback, useEffect, useRef, useState } from 'react';
import './GlowingMoons.css';

const STORAGE_KEY = 'krikbuzz-glowing-moons-v1';
const DEFAULT_POSITIONS = [
  { x: 0.14, y: 0.24 },
  { x: 0.83, y: 0.32 },
  { x: 0.7, y: 0.78 },
];
const MOON_IDS = ['moon-1', 'moon-2', 'moon-3'];

function validPositions(value) {
  return (
    Array.isArray(value) &&
    value.length === MOON_IDS.length &&
    value.every(
      (position) =>
        position &&
        Number.isFinite(position.x) &&
        Number.isFinite(position.y) &&
        position.x >= 0 &&
        position.x <= 1 &&
        position.y >= 0 &&
        position.y <= 1
    )
  );
}

function readSavedPositions() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    return validPositions(saved) ? saved : DEFAULT_POSITIONS;
  } catch {
    return DEFAULT_POSITIONS;
  }
}

function clampPosition(position, width, height, radius) {
  const minX = Math.min(radius / width, 0.5);
  const minY = Math.min(radius / height, 0.5);
  return {
    x: Math.max(minX, Math.min(1 - minX, position.x)),
    y: Math.max(minY, Math.min(1 - minY, position.y)),
  };
}

function storePositions(positions) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
  } catch {
    // Keep dragging usable when browser storage is unavailable.
  }
}

export function GlowingMoons() {
  const [positions, setPositions] = useState(readSavedPositions);
  const [draggingId, setDraggingId] = useState(null);
  const [droppedIds, setDroppedIds] = useState([]);
  const positionsRef = useRef(positions);
  const moonRefs = useRef([]);
  const dragRef = useRef(null);
  const rippleTimers = useRef(new Map());

  const updatePosition = useCallback((index, nextPosition) => {
    const nextPositions = positionsRef.current.map((position, positionIndex) =>
      positionIndex === index ? nextPosition : position
    );
    positionsRef.current = nextPositions;
    setPositions(nextPositions);
  }, []);

  const finishDrag = useCallback((event, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (!cancelled) {
      const index = MOON_IDS.indexOf(drag.id);
      const width = window.innerWidth;
      const height = window.innerHeight;
      const radius = (moonRefs.current[index]?.getBoundingClientRect().width || 48) / 2;
      updatePosition(
        index,
        clampPosition(
          { x: event.clientX / width, y: event.clientY / height },
          width,
          height,
          radius
        )
      );
    }

    storePositions(positionsRef.current);
    dragRef.current = null;
    setDraggingId(null);

    if (!cancelled) {
      setDroppedIds((current) => [...current, drag.id]);
      const existingTimer = rippleTimers.current.get(drag.id);
      if (existingTimer) clearTimeout(existingTimer);
      rippleTimers.current.set(
        drag.id,
        setTimeout(() => {
          setDroppedIds((current) => current.filter((id) => id !== drag.id));
          rippleTimers.current.delete(drag.id);
        }, 700)
      );
    }
  }, [updatePosition]);

  useEffect(() => {
    const resize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const nextPositions = positionsRef.current.map((position, index) => {
        const radius = (moonRefs.current[index]?.getBoundingClientRect().width || 48) / 2;
        return clampPosition(position, width, height, radius);
      });
      positionsRef.current = nextPositions;
      setPositions(nextPositions);
      storePositions(nextPositions);
    };

    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(
    () => () => {
      for (const timer of rippleTimers.current.values()) clearTimeout(timer);
    },
    []
  );

  const handlePointerDown = (event, id) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id, pointerId: event.pointerId };
    setDraggingId(id);
  };

  const handlePointerMove = (event, id) => {
    if (dragRef.current?.id !== id || dragRef.current.pointerId !== event.pointerId) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const index = MOON_IDS.indexOf(id);
    const radius = (moonRefs.current[index]?.getBoundingClientRect().width || 48) / 2;
    updatePosition(
      index,
      clampPosition(
        { x: event.clientX / width, y: event.clientY / height },
        width,
        height,
        radius
      )
    );
  };

  return (
    <div className="glowing-moons" aria-label="Draggable decorative moons">
      {MOON_IDS.map((id, index) => (
        <button
          key={id}
          ref={(element) => {
            moonRefs.current[index] = element;
          }}
          type="button"
          className={`glowing-moon${draggingId === id ? ' is-dragging' : ''}${droppedIds.includes(id) ? ' is-dropped' : ''}`}
          style={{ left: `${positions[index].x * 100}%`, top: `${positions[index].y * 100}%` }}
          aria-label={`Drag glowing moon ${index + 1}`}
          onPointerDown={(event) => handlePointerDown(event, id)}
          onPointerMove={(event) => handlePointerMove(event, id)}
          onPointerUp={(event) => finishDrag(event)}
          onPointerCancel={(event) => finishDrag(event, true)}
          onLostPointerCapture={(event) => finishDrag(event, true)}
        >
          <span className={`glowing-moon__surface glowing-moon__surface--${index + 1}`} />
          {droppedIds.includes(id) && <span className="glowing-moon__ripple" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}
