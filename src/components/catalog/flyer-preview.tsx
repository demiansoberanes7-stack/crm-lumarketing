"use client";

import { useId, useMemo } from "react";
import { FLYER_H, FLYER_W, layoutFlyer, SHEET_H, SHEET_W, type FlyerArt, type FlyerOp } from "@/lib/flyer/layout";

function Op({ op, photoUrl, clipId }: { op: FlyerOp; photoUrl: (id: string) => string | undefined; clipId: string }) {
  switch (op.kind) {
    case "rect":
      return <rect x={op.x} y={op.y} width={op.w} height={op.h} rx={op.r} fill={op.fill ?? "none"} stroke={op.stroke} strokeWidth={op.strokeWidth} />;
    case "text":
      // textLength fija el ancho del PDF aunque el equipo no tenga Helvetica ni Arial.
      return <text x={op.x} y={op.y} fontSize={op.size} fontWeight={op.bold ? 700 : 400} fill={op.fill} letterSpacing={op.spacing || undefined} textLength={op.width + op.spacing} lengthAdjust="spacingAndGlyphs">{op.text}</text>;
    case "icon":
      return <path d={op.d} transform={`translate(${op.x} ${op.y}) scale(${op.size / 24})`} fill="none" stroke={op.stroke} strokeWidth={op.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />;
    case "qr":
      return <path d={op.d} transform={`translate(${op.x} ${op.y}) scale(${op.size / op.modules})`} fill="#000000" shapeRendering="crispEdges" />;
    case "logo":
      return <image href={`/api/volantes/logos/${op.logoId}`} data-flyer-logo={op.logoId} x={op.x} y={op.y} width={op.w} height={op.h} preserveAspectRatio="xMidYMid meet" />;
    case "photo":
      return <>
        <clipPath id={clipId}><rect x={op.x} y={op.y} width={op.w} height={op.h} rx={op.r} /></clipPath>
        <rect x={op.x} y={op.y} width={op.w} height={op.h} rx={op.r} fill="#e9ecf3" />
        <image href={photoUrl(op.photoId)} x={op.x} y={op.y} width={op.w} height={op.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clipId})`} />
      </>;
  }
}

function Flyer({ art, photoUrl }: { art: FlyerArt; photoUrl: (id: string) => string | undefined }) {
  const id = useId().replace(/:/g, "");
  const { ops } = useMemo(() => layoutFlyer(art), [art]);
  return <>
    <rect width={FLYER_W} height={FLYER_H} fill={art.background} />
    {ops.map((op, index) => <Op key={index} op={op} photoUrl={photoUrl} clipId={`${id}-${index}`} />)}
  </>;
}

/** La hoja carta completa o, con `only`, un volante en grande. */
export function FlyerPreview({ arts, selected, only, thumbnail = false, onSelect, photoUrl, className }: {
  arts: FlyerArt[];
  selected: number;
  only: boolean;
  /** Miniatura decorativa dentro de un botón que ya tiene nombre. */
  thumbnail?: boolean;
  onSelect: (index: number) => void;
  photoUrl: (id: string) => string | undefined;
  className?: string;
}) {
  const current = arts[selected];
  return <svg
    viewBox={only ? `0 0 ${FLYER_W} ${FLYER_H}` : `0 0 ${SHEET_W} ${SHEET_H}`}
    fontFamily="Helvetica, Arial, 'Liberation Sans', sans-serif"
    className={className}
    {...(thumbnail ? { "aria-hidden": true } : { "data-flyer-preview": "" })}
  >
    {only ? current && <Flyer art={current} photoUrl={photoUrl} /> : <>
      {arts.map((art, index) => <g
        key={index}
        transform={`translate(${(index % 2) * FLYER_W} ${Math.floor(index / 2) * FLYER_H})`}
        onClick={() => onSelect(index)}
        className="cursor-pointer"
      >
        <Flyer art={art} photoUrl={photoUrl} />
        {index === selected && <rect x={3} y={3} width={FLYER_W - 6} height={FLYER_H - 6} fill="none" stroke="#f59e0b" strokeWidth={3} />}
      </g>)}
      <path d={`M${FLYER_W} 19V${SHEET_H - 19}M19 ${FLYER_H}H${SHEET_W - 19}`} stroke="#b8bdcb" strokeDasharray="4 4" fill="none" />
    </>}
  </svg>;
}
