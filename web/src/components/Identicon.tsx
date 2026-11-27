/**
 * A canvas's pixel face: a symmetric 5 × 5 pattern on a pale tile, picked from a string, the same drawing ExaSpark gives
 * a project without an icon. It names a canvas at a glance in the tabs and on the project list.
 */
export function identiconPixels(seed: string) {
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  const hue = hash % 360;
  const cells = Array.from({ length: 15 }, () => {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    return (hash >>> 24) % 3;
  });
  return { hue, cells: Array.from({ length: 25 }, (_, i) => cells[Math.floor(i / 5) * 3 + Math.min(i % 5, 4 - (i % 5))]!) };
}

export function Identicon({ seed, size = 18, className = "spark-identicon" }: { seed: string; size?: number; className?: string }) {
  const { hue, cells } = identiconPixels(seed);
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 7 7" aria-hidden="true" shapeRendering="crispEdges">
      <rect width="7" height="7" fill={`hsl(${hue} 54% 90%)`} />
      {cells.map((tone, index) => tone > 0 && (
        <rect key={index} x={1 + (index % 5)} y={1 + Math.floor(index / 5)} width="1" height="1" fill={`hsl(${(hue + (tone === 2 ? 38 : 0)) % 360} 62% ${tone === 2 ? 65 : 44}%)`} />
      ))}
    </svg>
  );
}
