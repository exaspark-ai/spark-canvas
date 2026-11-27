import { useId, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { useLocale } from "../../locale";
import type { DesignCamera } from "../core/designEditor";
import { designMinimapCameraAt, designMinimapGeometry, designMinimapPanCamera, type DesignMinimapGeometry, type DesignMinimapObject, type DesignMinimapViewport } from "../core/designMinimap";
import "./design-scene-minimap.css";

export type { DesignMinimapObject } from "../core/designMinimap";
export interface DesignSceneMinimapProps {
  objects: readonly DesignMinimapObject[];
  camera: DesignCamera;
  viewport: DesignMinimapViewport;
  onCamera: (camera: DesignCamera) => void;
}

export function DesignSceneMinimap({ objects, camera, viewport, onCamera }: DesignSceneMinimapProps) {
  const { text } = useLocale();
  const descriptionId = useId();
  const gesture = useRef<{ pointerId: number; map: DesignMinimapGeometry; camera: DesignCamera; viewport: DesignMinimapViewport }>();
  const map = gesture.current?.map ?? designMinimapGeometry(objects, camera, viewport);
  if (!map) return null;
  const viewportOutline = {
    x: map.offset.x + (-camera.x / camera.scale - map.world.x) * map.scale,
    y: map.offset.y + (-camera.y / camera.scale - map.world.y) * map.scale,
    w: viewport.width / camera.scale * map.scale,
    h: viewport.height / camera.scale * map.scale,
  };
  const pan = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = gesture.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    onCamera(designMinimapCameraAt(active.map, {
      x: (event.clientX - bounds.left) / bounds.width * active.map.width,
      y: (event.clientY - bounds.top) / bounds.height * active.map.height,
    }, active.camera, active.viewport));
  };
  const finish = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (gesture.current?.pointerId !== event.pointerId) return;
    gesture.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return <div className="spark-scene-minimap">
    <button type="button" aria-label={text("画布导航图", "Canvas minimap")} aria-describedby={descriptionId}
      title={text("点击或拖动定位，方向键移动，Shift 加速", "Click or drag to navigate; arrow keys to pan, Shift to move farther")}
      onPointerDown={event => {
        event.stopPropagation();
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        // Freeze the coordinate mapping for this drag: changing the camera can
        // otherwise change the overview extent underneath the pointer.
        gesture.current = { pointerId: event.pointerId, map, camera, viewport };
        pan(event);
      }}
      onPointerMove={event => { event.stopPropagation(); pan(event); }}
      onPointerUp={event => { event.stopPropagation(); pan(event); finish(event); }}
      onPointerCancel={event => { event.stopPropagation(); finish(event); }}
      onLostPointerCapture={() => { gesture.current = undefined; }}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        if (event.detail === 0) onCamera(designMinimapCameraAt(map, { x: map.width / 2, y: map.height / 2 }, camera, viewport));
      }}
      onKeyDown={event => {
        event.stopPropagation();
        const next = designMinimapPanCamera(camera, viewport, event.key, event.shiftKey);
        if (next !== camera) { event.preventDefault(); onCamera(next); }
      }}
    >
      <svg viewBox={`0 0 ${map.width} ${map.height}`} aria-hidden="true" focusable="false">
        {map.objects.map(object => <rect key={object.id} x={object.x} y={object.y} width={Math.max(1, object.w)} height={Math.max(1, object.h)} rx={object.kind === "media" ? 2 : 0}
          className={`spark-scene-minimap-object is-${object.kind ?? "design"}${object.selected ? " is-selected" : ""}`} />)}
        <rect className="spark-scene-minimap-viewport" x={viewportOutline.x} y={viewportOutline.y} width={Math.max(1, viewportOutline.w)} height={Math.max(1, viewportOutline.h)} rx={1} />
      </svg>
    </button>
    <span className="spark-scene-minimap-description" id={descriptionId}>{text("点击或拖动定位画布。方向键平移，按住 Shift 移动更远，Enter 返回导航图中心。", "Click or drag to navigate. Arrow keys pan; hold Shift to move farther. Enter returns to the minimap center.")}</span>
  </div>;
}
