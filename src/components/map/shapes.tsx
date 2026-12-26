import { landingDepth, stairDirection } from "@/lib/map/stairs";
import { colors as blockColors } from "@/lib/map/block-layout";
import type { MapObject, ObjType } from "@/lib/map/types";

export const FILL: Record<ObjType, string> = {
  outline: "var(--map-outline)",
  room: "var(--map-room)",
  lab: "var(--map-lab)",
  corridor: "var(--map-corridor)",
  lobby: "var(--map-lobby)",
  restroom: "var(--map-restroom)",
  stairs: "var(--map-stairs)",
  elevator: "var(--map-elevator)",
  escalator: "var(--map-escalator)",
  ramp: "var(--map-ramp)",
  entrance: "var(--map-entrance)",
  window: "#8cd3e1", urinal: "#e1ecee",
  wall: "none",
  glass_wall: "none",
  door: "var(--map-door)",
  obstacle: "var(--map-obstacle)",
  poi: "var(--map-poi)",
  label: "none",
  grounds: "#38693b",
  road: "#2c3742",
  court: "#2d547a",
  building: "#7f2c4a",
  tree: "#386f38",
};

const ORDER: Record<ObjType, number> = { grounds: -4, road: -3, court: -2, building: -1, outline: 0, lobby: 1, corridor: 1, room: 2, lab: 2, restroom: 2, stairs: 3, elevator: 3, escalator: 3, ramp: 3, entrance: 3, obstacle: 4, urinal: 5, door: 5, window: 6, glass_wall: 6, wall: 6, poi: 7, label: 8, tree: 9 };
export const sortForRender = (objs: MapObject[]) => [...objs].sort((a, b) => ORDER[a.type] - ORDER[b.type]);

export function GridPattern() {
  return (
    <defs>
      <pattern id="grid-minor" width="1" height="1" patternUnits="userSpaceOnUse">
        <path d="M 1 0 L 0 0 0 1" fill="none" stroke="var(--map-grid)" strokeWidth="0.03" />
      </pattern>
      <pattern id="grid-major" width="5" height="5" patternUnits="userSpaceOnUse">
        <rect width="5" height="5" fill="url(#grid-minor)" />
        <path d="M 5 0 L 0 0 0 5" fill="none" stroke="var(--map-grid-major)" strokeWidth="0.06" />
      </pattern>
      <pattern id="stairs-hatch" width="0.8" height="0.8" patternUnits="userSpaceOnUse">
        <rect width="0.8" height="0.8" fill="var(--map-stairs)" />
        <path d="M0 0.4 H0.8" stroke="var(--map-stairs-line)" strokeWidth="0.12" />
      </pattern>
      <pattern id="obstacle-hatch" width="1" height="1" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="1" height="1" fill="var(--map-obstacle)" />
        <path d="M0 0 V1" stroke="var(--map-wall)" strokeWidth="0.15" opacity="0.5" />
      </pattern>
    </defs>
  );
}

export function ObjectShape({ o, k, selected, highlight, dim, locked }: { o: MapObject; k: number; selected?: boolean; highlight?: boolean; dim?: boolean; locked?: boolean }) {
  const stroke = selected ? "var(--map-selected)" : highlight ? "var(--map-route)" : o.block && (o.blockHeight ?? 1) <= 0.3 ? "none" : "var(--map-stroke)";
  const sw = selected || highlight ? 2.5 : 1;
  const opacity = dim ? 0.35 : 1;

  // Determine restroom gender designation for automatic subtle tinting and badges
  const isBoys = o.type === "restroom" && (o.gender === "boys" || /boy|men|gents/i.test(o.name) || /boy|men|gents/i.test(o.category ?? ""));
  const isGirls = o.type === "restroom" && (o.gender === "girls" || /girl|women|ladies/i.test(o.name) || /girl|women|ladies/i.test(o.category ?? ""));
  const isAccessible = o.type === "restroom" && (o.gender === "accessible" || /accessible|handicap|disabled/i.test(o.name) || /accessible|handicap|disabled/i.test(o.category ?? ""));
  const isUnisex = o.type === "restroom" && (o.gender === "unisex" || /unisex|all.?gender/i.test(o.name) || /unisex|all.?gender/i.test(o.category ?? ""));

  const switchback = o.type === "stairs" && (o.connector === "S-SOUTH" || o.connector === "S-EAST");
  let defaultFill = switchback || o.stairFlights?.length ? FILL.stairs : o.type === "stairs" || o.type === "escalator"
    ? "url(#stairs-hatch)"
    : o.openToSky ? "oklch(0.25 0.035 174)"
    : o.type === "obstacle"
    ? "url(#obstacle-hatch)"
    : FILL[o.type];

  if (!o.color && o.type === "restroom") {
    if (isBoys) defaultFill = "oklch(0.34 0.08 245)";
    else if (isGirls) defaultFill = "oklch(0.36 0.09 320)";
    else if (isAccessible) defaultFill = "oklch(0.36 0.08 175)";
  }

  const fill = o.color || (o.block ? blockColors[o.type] : defaultFill);
  let shape;

  if (o.type === "tree") {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, r = Math.max(0.8, Math.min(o.w, o.h) / 2);
    const palm = o.category === "palm" || /palm/i.test(o.name);
    return (
      <g data-id={locked ? undefined : o.id} opacity={opacity} style={{ cursor: locked ? "default" : "pointer", pointerEvents: locked ? "none" : undefined }}>
        {palm ? (
          <>
            <circle cx={cx} cy={cy} r={r} fill="transparent" stroke={selected ? "var(--map-selected)" : "none"} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <path d={`M ${cx - r * 0.9} ${cy} L ${cx + r * 0.9} ${cy} M ${cx} ${cy - r * 0.9} L ${cx} ${cy + r * 0.9} M ${cx - r * 0.65} ${cy - r * 0.65} L ${cx + r * 0.65} ${cy + r * 0.65} M ${cx + r * 0.65} ${cy - r * 0.65} L ${cx - r * 0.65} ${cy + r * 0.65}`} stroke={o.color || "#4d8a42"} strokeWidth={r * 0.28} strokeLinecap="round" opacity={0.92} />
            <circle cx={cx} cy={cy} r={r * 0.24} fill="#6b5033" />
          </>
        ) : (
          <>
            <circle cx={cx} cy={cy} r={r} fill="#254c29" stroke={selected ? "var(--map-selected)" : "none"} strokeWidth={2} vectorEffect="non-scaling-stroke" />
            <circle cx={cx + r * 0.2} cy={cy - r * 0.18} r={r * 0.68} fill={o.color || "#3d733c"} />
            <circle cx={cx - r * 0.18} cy={cy + r * 0.2} r={r * 0.5} fill="#538f47" opacity={0.85} />
          </>
        )}
      </g>
    );
  }

  if (o.type === "road") {
    const alongX = o.w >= o.h;
    const roadFill = o.color || "#26313d";
    const roadStroke = selected ? "var(--map-selected)" : "#52616f";
    const rsw = selected ? 2.5 : 0.25;
    return (
      <g data-id={locked ? undefined : o.id} opacity={opacity} style={{ cursor: locked ? "default" : "pointer", pointerEvents: locked ? "none" : undefined }}>
        {o.points && o.points.length >= 3 ? (
          <polygon points={o.points.map((p) => p.join(",")).join(" ")} fill={roadFill} stroke={roadStroke} strokeWidth={rsw} vectorEffect={selected ? "non-scaling-stroke" : undefined} />
        ) : (
          <>
            <rect x={o.x} y={o.y} width={o.w} height={o.h} fill={roadFill} stroke={roadStroke} strokeWidth={rsw} vectorEffect={selected ? "non-scaling-stroke" : undefined} />
            <line
              x1={alongX ? o.x + 2.5 : o.x + o.w / 2}
              y1={alongX ? o.y + o.h / 2 : o.y + 2.5}
              x2={alongX ? o.x + o.w - 2.5 : o.x + o.w / 2}
              y2={alongX ? o.y + o.h / 2 : o.y + o.h - 2.5}
              stroke="#9fb0c0"
              strokeWidth={0.22}
              strokeDasharray="2.6 3.4"
              opacity={0.62}
              pointerEvents="none"
            />
          </>
        )}
      </g>
    );
  }

  if (o.type === "court") {
    const alongX = o.w >= o.h;
    const len = alongX ? o.w : o.h;
    const wid = alongX ? o.h : o.w;
    const keyL = Math.min(5.8, len * 0.22);
    const keyW = Math.min(4.9, wid * 0.34);
    const rMid = Math.min(1.8, wid * 0.12);
    const arcR = Math.min(6.7, wid * 0.44);
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    return (
      <g data-id={locked ? undefined : o.id} opacity={opacity} style={{ cursor: locked ? "default" : "pointer", pointerEvents: locked ? "none" : undefined }}>
        <rect x={o.x - 1.1} y={o.y - 1.1} width={o.w + 2.2} height={o.h + 2.2} fill="#8a908d" opacity={0.35} rx={0.3} />
        <rect x={o.x} y={o.y} width={o.w} height={o.h} fill={o.color || "#2d547a"} stroke={selected ? "var(--map-selected)" : "#e2e8f0"} strokeWidth={selected ? 2.5 : 0.18} vectorEffect={selected ? "non-scaling-stroke" : undefined} />
        {alongX ? (
          <>
            <rect x={o.x} y={cy - keyW / 2} width={keyL} height={keyW} fill="#9c4f35" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
            <rect x={o.x + o.w - keyL} y={cy - keyW / 2} width={keyL} height={keyW} fill="#9c4f35" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
            <line x1={cx} y1={o.y} x2={cx} y2={o.y + o.h} stroke="#e2e8f0" strokeWidth={0.16} pointerEvents="none" />
            <path d={`M ${o.x + 0.8} ${cy - arcR} A ${arcR} ${arcR} 0 0 1 ${o.x + 0.8} ${cy + arcR}`} fill="none" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
            <path d={`M ${o.x + o.w - 0.8} ${cy - arcR} A ${arcR} ${arcR} 0 0 0 ${o.x + o.w - 0.8} ${cy + arcR}`} fill="none" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
          </>
        ) : (
          <>
            <rect x={cx - keyW / 2} y={o.y} width={keyW} height={keyL} fill="#9c4f35" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
            <rect x={cx - keyW / 2} y={o.y + o.h - keyL} width={keyW} height={keyL} fill="#9c4f35" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
            <line x1={o.x} y1={cy} x2={o.x + o.w} y2={cy} stroke="#e2e8f0" strokeWidth={0.16} pointerEvents="none" />
            <path d={`M ${cx - arcR} ${o.y + 0.8} A ${arcR} ${arcR} 0 0 0 ${cx + arcR} ${o.y + 0.8}`} fill="none" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
            <path d={`M ${cx - arcR} ${o.y + o.h - 0.8} A ${arcR} ${arcR} 0 0 1 ${cx + arcR} ${o.y + o.h - 0.8}`} fill="none" stroke="#e2e8f0" strokeWidth={0.14} pointerEvents="none" />
          </>
        )}
        <circle cx={cx} cy={cy} r={rMid} fill="none" stroke="#e2e8f0" strokeWidth={0.15} pointerEvents="none" />
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(1.1, Math.min(2.2, wid * 0.1))} fill="#cbd5e1" opacity={0.8} fontWeight={600} pointerEvents="none">
          {o.name || "COURT"}
        </text>
      </g>
    );
  }

  if (o.type === "grounds") {
    const isPlay = o.category === "playground" || /play\s*ground/i.test(o.name);
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    return (
      <g data-id={locked ? undefined : o.id} opacity={opacity} style={{ cursor: locked ? "default" : "pointer", pointerEvents: locked ? "none" : undefined }}>
        {o.points && o.points.length >= 3 ? (
          <polygon points={o.points.map((p) => p.join(",")).join(" ")} fill={o.color || "#38693b"} fillOpacity={isPlay ? 0.56 : 0.88} stroke={selected ? "var(--map-selected)" : (isPlay ? "#9fa59f" : "#859089")} strokeWidth={selected ? 2.5 : (isPlay ? 0.6 : 0.9)} vectorEffect={selected ? "non-scaling-stroke" : undefined} />
        ) : (
          <rect x={o.x} y={o.y} width={o.w} height={o.h} fill={o.color || "#38693b"} fillOpacity={isPlay ? 0.56 : 0.88} stroke={selected ? "var(--map-selected)" : (isPlay ? "#9fa59f" : "#859089")} strokeWidth={selected ? 2.5 : (o.w > 20 && o.h > 15 ? 0.9 : 0.25)} vectorEffect={selected ? "non-scaling-stroke" : undefined} rx={0.5} />
        )}
        {isPlay && (
          <>
            <rect x={cx - 11} y={cy - 1.6} width={22} height={3.2} fill="#9ca3a0" opacity={0.55} pointerEvents="none" />
            <text x={cx} y={o.y + Math.min(o.h * 0.35, 22)} textAnchor="middle" dominantBaseline="middle" fontSize={3.6} fill="#efe3c6" fontWeight={700} letterSpacing={0.25} pointerEvents="none">
              {(o.name || "PLAY GROUND").toUpperCase()}
            </text>
          </>
        )}
      </g>
    );
  }

  if (o.type === "building") {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const vertical = o.h > o.w * 1.35;
    const bColor = o.color || "#7f2c4a";
    const isLight = /^#(f|e|d)/i.test(bColor);
    const bStroke = selected ? "var(--map-selected)" : (isLight ? "#ae6839" : "#b8c0c7");
    return (
      <g data-id={locked ? undefined : o.id} opacity={opacity} style={{ cursor: locked ? "default" : "pointer", pointerEvents: locked ? "none" : undefined }}>
        {o.points && o.points.length >= 3 ? (
          <polygon points={o.points.map((p) => p.join(",")).join(" ")} fill={bColor} stroke={bStroke} strokeWidth={selected ? 2.5 : (isLight ? 0.55 : 0.3)} vectorEffect={selected ? "non-scaling-stroke" : undefined} />
        ) : (
          <rect x={o.x} y={o.y} width={o.w} height={o.h} fill={bColor} stroke={bStroke} strokeWidth={selected ? 2.5 : (isLight ? 0.55 : 0.3)} vectorEffect={selected ? "non-scaling-stroke" : undefined} rx={0.45} />
        )}
        {o.name && (
          <text
            x={cx}
            y={cy}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={Math.max(1.8, Math.min(3.1, (vertical ? o.w : o.h) * 0.16))}
            fill={isLight ? "#2a241c" : "#f1eaf0"}
            fontWeight={700}
            transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}
            pointerEvents="none"
          >
            {o.name.toUpperCase()}
          </text>
        )}
      </g>
    );
  }

  if (o.type === "label") {
    return (
      <g data-id={locked ? undefined : o.id} opacity={opacity} style={{ cursor: locked ? "default" : "pointer", pointerEvents: locked ? "none" : undefined }}>
        <rect x={o.x} y={o.y} width={o.w} height={o.h} fill="transparent" stroke={selected ? "var(--map-selected)" : "none"} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <text x={o.x + o.w / 2} y={o.y + o.h / 2} fontSize={Math.max(0.8, o.h * 0.6)} textAnchor="middle" dominantBaseline="middle" fill="var(--map-label)" opacity={0.75} style={{ pointerEvents: "none", fontWeight: 600, letterSpacing: "0.05em" }}>{o.name || "Label"}</text>
      </g>
    );
  }

  if ((o.type === "wall" || o.type === "glass_wall") && o.points) {
    shape = <polyline points={o.points.map((p) => p.join(",")).join(" ")} fill="none" stroke={selected ? "var(--map-selected)" : (o.color || (o.type === "glass_wall" ? "#7ec8db" : "var(--map-wall)"))} strokeWidth={0.3} strokeLinecap="square" />;
  } else if (o.type === "door") {
    // High-visibility architectural preset door
    const isHoriz = o.w >= o.h;
    const doorStroke = selected ? "var(--map-selected)" : o.inferred ? "#ffad42" : "oklch(0.88 0.18 140)";
    shape = (
      <g>
        <rect
          x={o.x}
          y={o.y}
          width={o.w}
          height={o.h}
          fill={fill}
          stroke={doorStroke}
          strokeWidth={selected ? 2.5 : 1.2}
          vectorEffect="non-scaling-stroke"
          rx={0.08}
        />
        {/* Doorway threshold line & frame jamb accents */}
        {isHoriz ? (
          <>
            <line x1={o.x} y1={o.y + o.h / 2} x2={o.x + o.w} y2={o.y + o.h / 2} stroke="rgba(255,255,255,0.75)" strokeWidth={0.08} strokeDasharray="0.25 0.15" />
            <rect x={o.x} y={o.y} width={0.12} height={o.h} fill={doorStroke} />
            <rect x={o.x + o.w - 0.12} y={o.y} width={0.12} height={o.h} fill={doorStroke} />
          </>
        ) : (
          <>
            <line x1={o.x + o.w / 2} y1={o.y} x2={o.x + o.w / 2} y2={o.y + o.h} stroke="rgba(255,255,255,0.75)" strokeWidth={0.08} strokeDasharray="0.25 0.15" />
            <rect x={o.x} y={o.y} width={o.w} height={0.12} fill={doorStroke} />
            <rect x={o.x} y={o.y + o.h - 0.12} width={o.w} height={0.12} fill={doorStroke} />
          </>
        )}
      </g>
    );
  } else if (o.type === "poi") {
    shape = <circle cx={o.x + o.w / 2} cy={o.y + o.h / 2} r={Math.max(0.6, 7 / k)} fill={o.color || FILL.poi} stroke={stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />;
  } else if (o.points && o.points.length >= 3) {
    const pts = o.points.map((p) => p.join(",")).join(" ");
    shape = <>
      <polygon points={pts} fill={fill} stroke={o.type === "outline" && !selected ? "var(--map-outline-stroke)" : stroke} strokeWidth={o.type === "outline" ? 2 : sw} vectorEffect="non-scaling-stroke" pointerEvents={o.type === "outline" ? "none" : undefined} />
      {o.type === "outline" && !locked && <polygon points={pts} fill="none" stroke="transparent" strokeWidth={14} vectorEffect="non-scaling-stroke" pointerEvents="stroke" style={{ cursor: "pointer" }} />}
    </>;
  } else {
    shape = <rect x={o.x} y={o.y} width={o.w} height={o.h} fill={fill} stroke={stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" rx={o.type === "elevator" ? 0.3 : 0} />;
  }

  const compactName = (o.name ?? "").match(/(?:[ABC]-\d{3}|LH-\d{3}|\b\d{3}\b)/)?.[0]
    ?? (o.name ?? "").replace(/Department of |Dept of /, "").split(" ").slice(0, 2).join(" ");
  const label = o.explicitWindows && o.name.length * 6.5 + 8 > o.w * k ? compactName : o.name;
  const showLabel = !(o.block && (o.blockHeight ?? 1) <= 0.3) && o.name && o.type !== "wall" && o.type !== "glass_wall" && o.type !== "outline" && o.type !== "door" && (o.type === "poi" ? k > 4 : o.w * k > (o.explicitWindows ? label.length * 5.6 + 4 : Math.min(o.name.length * 6.5, 120)) && o.h * k > 14);
  const fs = (o.explicitWindows && label !== o.name ? 9 : 11) / k;

  // Restroom icon badge
  const showRestroomBadge = o.type === "restroom" && o.w * k > 18 && o.h * k > 18;
  const badgeGlyph = isBoys ? "🚹" : isGirls ? "🚺" : isAccessible ? "♿" : isUnisex ? "🚻" : "🚻";
  const badgeLabel = isBoys ? "BOYS" : isGirls ? "GIRLS" : isAccessible ? "ACCESSIBLE" : null;

  return (
    <g data-id={locked ? undefined : o.id} opacity={opacity} style={{ cursor: locked ? "default" : "pointer", pointerEvents: locked ? "none" : undefined }}>
      {shape}
      {showRestroomBadge && (
        <g pointerEvents="none">
          <text
            x={o.x + o.w / 2}
            y={showLabel ? o.y + o.h / 2 - Math.max(0.6, 9 / k) : o.y + o.h / 2}
            fontSize={Math.max(1, 14 / k)}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {badgeGlyph}
          </text>
          {badgeLabel && o.w * k > 38 && (
            <text
              x={o.x + o.w / 2}
              y={o.y + o.h / 2 + Math.max(0.7, 10 / k)}
              fontSize={Math.max(0.6, 8 / k)}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="rgba(255, 255, 255, 0.9)"
              fontWeight={700}
              letterSpacing="0.08em"
            >
              {badgeLabel}
            </text>
          )}
        </g>
      )}
      {switchback && (() => {
        const north = stairDirection(o) === "north";
        const span = north ? o.w : o.h, run = north ? o.h : o.w;
        const length = run - landingDepth(run, o.stairLanding);
        const split = span / 4, turn = length + (run - length) / 2;
        return <g pointerEvents="none" transform={north ? `translate(${o.x} ${o.y+o.h}) scale(1 -1)`
          : `translate(${o.x+o.w} ${o.y+o.h}) matrix(0 -1 -1 0 0 0)`}>
          <path d={Array.from({length:12},(_,i)=>`M0 ${length*i/11}h${span}`).join(" ")}
            stroke="var(--map-stairs-line)" strokeWidth={.06}/>
          <path d={`M${span/2} 0V${length} M${split} .35V${turn}H${3*split}V.35 m-.35 .45l.35 -.45 .35 .45`}
            fill="none" stroke="var(--map-label)" strokeWidth={.12} strokeLinejoin="round" />
        </g>;
      })()}
      {o.stairFlights?.map((flight, index) => {
        const across = flight.direction === "east" || flight.direction === "west";
        return <g key={index} pointerEvents="none" stroke="var(--map-label)" strokeWidth={0.06}>
          {Array.from({ length: flight.steps + 1 }, (_, step) => {
            const x = flight.x + (across ? flight.w * step / flight.steps : 0);
            const y = flight.y + (across ? 0 : flight.h * step / flight.steps);
            return <line key={step} x1={x} y1={y} x2={x + (across ? 0 : flight.w)} y2={y + (across ? flight.h : 0)} />;
          })}
        </g>;
      })}
      {showLabel && (
        <text
          x={o.x + o.w / 2}
          y={o.type === "poi" ? o.y - 0.6 : (showRestroomBadge && badgeLabel ? o.y + o.h / 2 + Math.max(1.3, 18 / k) : o.y + o.h / 2)}
          fontSize={fs}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="var(--map-label)"
          style={{ pointerEvents: "none", fontWeight: 500 }}
        >
          {o.explicitWindows ? label : o.type === "lab" && !o.name.includes("🧪") ? `🧪 ${o.name}` : o.name}
        </text>
      )}
    </g>
  );
}
