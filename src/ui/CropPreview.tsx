// Visual crop preview for image-crop: the chosen image with a draggable
// rectangle over it. The rectangle maps the Left/Top/Width/Height number
// fields (natural pixels) onto the displayed size, so the fields and the
// overlay always agree. The rectangle cannot leave the image: every update
// is clamped by fitCrop (src/lib/crop.ts, unit-tested).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { fitCrop, type CropValues } from "../lib/crop.ts";




type Drag =
  | { kind: "move"; startX: number; startY: number; origin: CropValues }
  | { kind: "resize"; startX: number; startY: number; origin: CropValues };

export function CropPreview({ file, values, fallbacks, onChange }: {
  file: File | null;
  values: { left: number | string; top: number | string; width: number | string; height: number | string };
  fallbacks?: { width?: number; height?: number };
  onChange: (next: CropValues) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  useEffect(() => {
    if (!file) { setUrl(null); setNatural(null); return; }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    const image = new Image();
    image.onload = () => setNatural({ width: image.naturalWidth, height: image.naturalHeight });
    image.src = objectUrl;
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  if (!file || !url) return null;
  const crop = natural ? fitCrop(values, natural, fallbacks) : null;
  // The image is shown fitted into 420 css pixels of width.
  const scale = natural ? Math.min(1, 420 / natural.width) : 1;
  const shownWidth = natural ? Math.round(natural.width * scale) : 0;
  const shownHeight = natural ? Math.round(natural.height * scale) : 0;

  const localPoint = (event: ReactPointerEvent) => {
    const frame = frameRef.current!.getBoundingClientRect();
    return { x: event.clientX - frame.left, y: event.clientY - frame.top };
  };
  const apply = (next: CropValues) => onChange(fitCrop(next, natural!, fallbacks));

  const startDrag = (kind: "move" | "resize") => (event: ReactPointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!crop) return;
    drag.current = { kind, startX: localPoint(event).x, startY: localPoint(event).y, origin: crop };
    (event.target as Element).setPointerCapture(event.pointerId);
  };
  const onMove = (event: ReactPointerEvent) => {
    if (!drag.current || !natural || !crop) return;
    const { x, y } = localPoint(event);
    const dx = (x - drag.current.startX) / scale;
    const dy = (y - drag.current.startY) / scale;
    const o = drag.current.origin;
    if (drag.current.kind === "move") {
      apply({ ...o, left: o.left + dx, top: o.top + dy });
    } else {
      apply({ ...o, width: o.width + dx, height: o.height + dy });
    }
  };
  const endDrag = () => { drag.current = null; };

  return (
    <div className="crop-preview">
      <div ref={frameRef} className="crop-frame" style={{ width: shownWidth, height: shownHeight }}
        onPointerMove={onMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <img src={url} alt="" draggable={false} width={shownWidth} height={shownHeight} />
        {crop && (
          <div className="crop-box" role="img" aria-label="Crop selection"
            style={{
              left: crop.left * scale, top: crop.top * scale,
              width: crop.width * scale, height: crop.height * scale,
            }}
            onPointerDown={startDrag("move")}>
            <span className="crop-handle" onPointerDown={startDrag("resize")} />
          </div>
        )}
      </div>
      <p className="crop-hint">Drag the box to move it; drag the corner to resize. The fields below stay in sync.</p>
    </div>
  );
}
