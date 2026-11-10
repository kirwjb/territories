import React, { Component } from "react";
import styled from "styled-components";
import Typography from "@material-ui/core/Typography";
import Paper from "../libs/territories-ui/Paper";
import Chip from "../libs/territories-ui/Chip";
import Button from "../libs/territories-ui/Button";
import IconButton from "../libs/territories-ui/IconButton";

import IconCallSplit from "@material-ui/icons/CallSplit";
import IconCheckCircle from "@material-ui/icons/CheckCircle";
import IconWarning from "@material-ui/icons/Warning";
import IconExpandMore from "@material-ui/icons/ExpandMore";
import IconExpandLess from "@material-ui/icons/ExpandLess";
import IconTimeline from "@material-ui/icons/Timeline";
import IconMemory from "@material-ui/icons/Memory";
import IconShowChart from "@material-ui/icons/ShowChart";
import IconStorage from "@material-ui/icons/Storage";
import IconSearch from "@material-ui/icons/Search";
import IconFlashOn from "@material-ui/icons/FlashOn";
import IconTrendingUp from "@material-ui/icons/TrendingUp";
import IconTrendingDown from "@material-ui/icons/TrendingDown";
import IconTune from "@material-ui/icons/Tune";
import IconLayers from "@material-ui/icons/Layers";

import { PLAYER_1 } from "territories-core";

// --- Styled Components ---

const Container = styled(Paper)`
  padding: 20px;
  background-color: #ffffff;
  border-radius: 8px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.06);
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  box-sizing: border-box;
`;

const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  border-bottom: 1px solid #e2e8f0;
  padding-bottom: 14px;
`;

const TitleGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

const ControlsGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const RootCard = styled.div`
  background: linear-gradient(135deg, #f8fafc 0%, #edf2f7 100%);
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

const RootChipsRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

const TreeGraphContainer = styled.div`
  background-color: #0f172a;
  border-radius: 8px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow-x: auto;
  box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.3);
`;

const ComparisonContainer = styled.div`
  background-color: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const ComparisonRow = styled.div`
  display: grid;
  grid-template-columns: 80px 140px 1fr 100px;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  background-color: ${props => (props.selected ? "#eff6ff" : "transparent")};
  transition: background-color 0.15s ease;

  &:hover {
    background-color: #f1f5f9;
  }

  @media (max-width: 640px) {
    grid-template-columns: 50px 100px 1fr 80px;
    font-size: 11px;
  }
`;

const ProgressBarWrapper = styled.div`
  height: 12px;
  background-color: #e2e8f0;
  border-radius: 6px;
  overflow: hidden;
  position: relative;
  display: flex;
`;

const ProgressBarFill = styled.div`
  height: 100%;
  width: ${props => props.pct}%;
  background-color: ${props => props.color || "#3b82f6"};
  transition: width 0.3s ease;
`;

const ProgressBarPenalty = styled.div`
  height: 100%;
  width: ${props => props.pct}%;
  background-color: #ef4444;
  opacity: 0.8;
  transition: width 0.3s ease;
`;

const CandidatesList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  position: relative;

  &::before {
    content: "";
    position: absolute;
    top: 24px;
    bottom: 24px;
    left: 20px;
    width: 2px;
    background-color: #cbd5e1;
    z-index: 0;
  }
`;

const CandidateCard = styled.div`
  position: relative;
  z-index: 1;
  background-color: #ffffff;
  border: 2px solid
    ${props =>
      props.isPv
        ? "#fbbf24"
        : props.selected
        ? "#10b981"
        : props.hovered
        ? "#3b82f6"
        : "#e2e8f0"};
  border-radius: 8px;
  margin-left: 40px;
  box-shadow: ${props =>
    props.isPv
      ? "0 4px 16px rgba(245, 158, 11, 0.2)"
      : props.selected
      ? "0 4px 16px rgba(16, 185, 129, 0.15)"
      : "0 2px 6px rgba(0, 0, 0, 0.04)"};
  transition: all 0.2s ease;

  &::before {
    content: "";
    position: absolute;
    top: 24px;
    left: -40px;
    width: 38px;
    height: 2px;
    background-color: ${props =>
      props.isPv ? "#fbbf24" : props.selected ? "#10b981" : "#cbd5e1"};
  }
`;

const CandidateHeader = styled.div`
  padding: 12px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  background-color: ${props => (props.selected ? "#f0fdf4" : "#ffffff")};
  border-top-left-radius: 6px;
  border-top-right-radius: 6px;
  cursor: pointer;
`;

const CandidateMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
`;

const CandidateScores = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
`;

const CandidateDetails = styled.div`
  padding: 16px;
  border-top: 1px solid #f1f5f9;
  background-color: #fafbfc;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

const ComponentsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px;
`;

const ComponentBox = styled.div`
  background-color: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const ThreatAlert = styled.div`
  padding: 10px 14px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 10px;
  background-color: ${props => (props.hasThreat ? "#fff7ed" : "#f0fdf4")};
  border: 1px solid ${props => (props.hasThreat ? "#fdba74" : "#86efac")};
  color: ${props => (props.hasThreat ? "#9a3412" : "#166534")};
  font-size: 13px;
`;

const FallbackCard = styled(Paper)`
  padding: 36px 24px;
  text-align: center;
  background-color: #f8fafc;
  border: 2px dashed #cbd5e1;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
`;

// --- Stockfish Engine HUD Styled Components ---

const StockfishHudCard = styled.div`
  background: linear-gradient(135deg, #090e1a 0%, #0f172a 55%, #1e293b 100%);
  border: 1px solid #1e3a8a;
  border-left: 5px solid #06b6d4;
  border-radius: 8px;
  padding: 18px 20px;
  color: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-shadow: 0 6px 20px rgba(2, 6, 23, 0.4);
  position: relative;
  overflow: hidden;

  &::after {
    content: "";
    position: absolute;
    top: -60px;
    right: -60px;
    width: 140px;
    height: 140px;
    background: radial-gradient(circle, rgba(6, 182, 212, 0.15) 0%, transparent 70%);
    pointer-events: none;
  }
`;

const StockfishHudHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  padding-bottom: 12px;
`;

const HudTitleGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

const HudDepthBadge = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
  color: #ffffff;
  font-size: 13px;
  font-weight: 800;
  padding: 6px 14px;
  border-radius: 20px;
  box-shadow: 0 0 12px rgba(14, 165, 233, 0.4);
  letter-spacing: 0.3px;
`;

const HudMetricsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
`;

const HudMetricBox = styled.div`
  background-color: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: transform 0.15s ease, border-color 0.15s ease;

  &:hover {
    border-color: rgba(56, 189, 248, 0.4);
    background-color: rgba(15, 23, 42, 0.85);
  }
`;

const HudMetricLabel = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.5px;
`;

const HudMetricValue = styled.div`
  font-size: 15px;
  font-weight: 800;
  color: #f1f5f9;
  font-family: monospace;
  display: flex;
  align-items: baseline;
  gap: 6px;
`;

const HudMetricSub = styled.div`
  font-size: 11px;
  color: #64748b;
  font-weight: 500;
`;

const PvRibbonWrapper = styled.div`
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(56, 189, 248, 0.25);
  border-radius: 6px;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

const PvStepsRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

const PvPill = styled.div`
  display: flex;
  align-items: center;
  background-color: #1e293b;
  border: 1px solid #334155;
  border-radius: 6px;
  overflow: hidden;
  font-size: 12px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
  transition: border-color 0.15s ease;

  &:hover {
    border-color: #38bdf8;
  }
`;

const PvPlyBadge = styled.span`
  background: ${props =>
    props.isFirst
      ? "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)"
      : "linear-gradient(135deg, #1e293b 0%, #334155 100%)"};
  color: ${props => (props.isFirst ? "#ffffff" : "#94a3b8")};
  font-weight: 800;
  padding: 4px 8px;
  font-size: 11px;
  letter-spacing: 0.3px;
  border-right: 1px solid rgba(255, 255, 255, 0.12);
  font-family: monospace;
`;

const PvMoveText = styled.span`
  padding: 3px 10px;
  font-family: monospace;
  color: #e2e8f0;
  font-weight: 600;
`;

const PvArrow = styled.span`
  color: #38bdf8;
  font-weight: 900;
  font-size: 14px;
`;

// --- Utility Functions for Stockfish Telemetry ---

export function formatNumber(val) {
  if (val === null || val === undefined) return "0";
  if (typeof val === "string") {
    if (val.includes(",") || isNaN(Number(val))) return val;
  }
  const num = Number(val);
  if (isNaN(num)) return "0";
  return num.toLocaleString("en-US");
}

export function formatNps(val) {
  if (val === null || val === undefined) return "0";
  if (typeof val === "string") return val;
  const num = Number(val);
  if (isNaN(num)) return "0";
  if (num >= 1000000) {
    return `${(num / 1000000).toFixed(1)}M`;
  }
  if (num >= 1000) {
    return `${Math.round(num / 1000)}k`;
  }
  return String(num);
}

export function formatTtHitRate(rate, hits, probes) {
  if (rate !== undefined && rate !== null) {
    if (typeof rate === "string") {
      return rate.includes("%") ? rate : `${rate}%`;
    }
    const num = Number(rate);
    if (!isNaN(num)) {
      if (num <= 1.0 && num > 0) {
        return `${(num * 100).toFixed(1)}%`;
      }
      return `${num.toFixed(1)}%`;
    }
  }
  if (hits !== undefined && probes && Number(probes) > 0) {
    return `${((Number(hits) / Number(probes)) * 100).toFixed(1)}%`;
  }
  return "0.0%";
}

export function formatDepth(rawDepth) {
  if (!rawDepth) return "6 plies";
  if (typeof rawDepth === "string") {
    return rawDepth.toLowerCase().includes("pl") ? rawDepth : `${rawDepth} plies`;
  }
  return `${rawDepth} plies`;
}

export function formatAspiration(aspiration, windowVal) {
  if (windowVal !== undefined && windowVal !== null) {
    if (Array.isArray(windowVal)) {
      return `[${windowVal[0]}, ${windowVal[1]}]`;
    }
    if (typeof windowVal === "object") {
      const a = windowVal.alpha !== undefined ? windowVal.alpha : "α";
      const b = windowVal.beta !== undefined ? windowVal.beta : "β";
      return `[${a}, ${b}]`;
    }
    return String(windowVal);
  }
  if (aspiration !== undefined && aspiration !== null) {
    if (typeof aspiration === "string") return aspiration;
    if (Array.isArray(aspiration)) return `[${aspiration[0]}, ${aspiration[1]}]`;
    if (typeof aspiration === "object") {
      const a = aspiration.alpha !== undefined ? aspiration.alpha : "α";
      const b = aspiration.beta !== undefined ? aspiration.beta : "β";
      return `[${a}, ${b}]`;
    }
  }
  return "[α, β]";
}

export function formatSingularExtensions(val) {
  if (val === undefined || val === null) return "0 (+1 ply)";
  if (typeof val === "string") {
    return val.includes("+1 ply") ? val : `${val} (+1 ply)`;
  }
  if (typeof val === "boolean") {
    return val ? "+1 (+1 ply)" : "0 (+1 ply)";
  }
  const num = Number(val);
  if (isNaN(num) || num === 0) return "0 (+1 ply)";
  return `+${num} (+1 ply)`;
}

export function formatScoreWithSign(val) {
  if (val === undefined || val === null) return "+0.0";
  if (typeof val === "string") {
    if (val.startsWith("+") || val.startsWith("-")) return val;
    const num = Number(val);
    if (!isNaN(num)) {
      return num >= 0 ? `+${num.toFixed(1)}` : num.toFixed(1);
    }
    return val;
  }
  const num = Number(val);
  if (isNaN(num)) return "+0.0";
  return num >= 0 ? `+${num.toFixed(1)}` : num.toFixed(1);
}

export function formatNnueScore(val) {
  return formatScoreWithSign(val);
}

export function formatPvSequence(pv, bestCandidate) {
  let list = [];
  if (Array.isArray(pv)) {
    list = pv;
  } else if (pv && Array.isArray(pv.line)) {
    list = pv.line;
  } else if (typeof pv === "string" && pv.trim().length > 0) {
    const parts = pv.split(/->|→/).map(s => s.trim()).filter(Boolean);
    return parts.map((part, idx) => ({
      ply: idx + 1,
      text: part
    }));
  }

  if (list.length > 0) {
    return list.map((item, idx) => {
      if (typeof item === "string") {
        return { ply: idx + 1, text: item };
      }
      const rect = item.rect || item.move || item;
      const r = rect.rowIndex !== undefined ? rect.rowIndex : "?";
      const c = rect.columnIndex !== undefined ? rect.columnIndex : "?";
      const h = rect.rectangleHeight !== undefined ? rect.rectangleHeight : "?";
      const w = rect.rectangleWidth !== undefined ? rect.rectangleWidth : "?";
      const score = item.score !== undefined ? item.score : (item.finalScore !== undefined ? item.finalScore : null);
      const scoreStr = score !== null ? ` (S: ${Number(score).toFixed(1)})` : "";
      return {
        ply: idx + 1,
        text: `[${r}, ${c}] ${h}×${w}${scoreStr}`,
        rect
      };
    });
  }

  if (bestCandidate && (bestCandidate.rect || bestCandidate.move)) {
    const rect = bestCandidate.rect || bestCandidate.move;
    const r = rect.rowIndex !== undefined ? rect.rowIndex : "?";
    const c = rect.columnIndex !== undefined ? rect.columnIndex : "?";
    const h = rect.rectangleHeight !== undefined ? rect.rectangleHeight : "?";
    const w = rect.rectangleWidth !== undefined ? rect.rectangleWidth : "?";
    const score =
      bestCandidate.finalScore !== undefined
        ? bestCandidate.finalScore
        : bestCandidate.score;
    const scoreStr = score !== undefined ? ` (S: ${Number(score).toFixed(1)})` : "";
    return [
      {
        ply: 1,
        text: `[${r}, ${c}] ${h}×${w}${scoreStr}`,
        rect
      }
    ];
  }

  return [];
}

// --- Heuristic definitions for the 9 components ---
const HEURISTIC_DEFS = [
  {
    key: "area",
    aliases: ["area", "rawArea", "WEIGHT_AREA"],
    label: "Площадь (Area)",
    desc: "Базовый вес площади фигуры",
    color: "#3b82f6"
  },
  {
    key: "compactness",
    aliases: ["compactness", "WEIGHT_COMPACTNESS"],
    label: "Компактность",
    desc: "Квадратность и соотношение сторон",
    color: "#8b5cf6"
  },
  {
    key: "voronoiDelta",
    aliases: ["voronoiDelta", "voronoi", "WEIGHT_VORONOI_DELTA"],
    label: "Дельта Вороного",
    desc: "Баланс контролируемой территории",
    color: "#06b6d4"
  },
  {
    key: "safeTerritory",
    aliases: ["safeTerritory", "safe", "WEIGHT_SAFE_TERRITORY"],
    label: "Безопасная территория",
    desc: "Недосягаемые для врага клетки",
    color: "#10b981"
  },
  {
    key: "spatialMatrix",
    aliases: ["spatialMatrix", "matrix", "WEIGHT_SPATIAL_MATRIX"],
    label: "Пространственная матрица",
    desc: "Контроль центра и позиционный вес",
    color: "#f59e0b"
  },
  {
    key: "frontier",
    aliases: ["frontier", "front", "WEIGHT_FRONTIER"],
    label: "Фронтир",
    desc: "Продвижение линии соприкосновения",
    color: "#ec4899"
  },
  {
    key: "oppChoke",
    aliases: ["oppChoke", "choke", "WEIGHT_OPP_CHOKE"],
    label: "Блокировка соперника",
    desc: "Удушение путей развития противника",
    color: "#ef4444"
  },
  {
    key: "bottleneck",
    aliases: ["bottleneck", "bottle", "WEIGHT_BOTTLENECK"],
    label: "Узкие места и углы",
    desc: "Контроль критических горлышек",
    color: "#6366f1"
  },
  {
    key: "loopCapture",
    aliases: ["loopCapture", "capture", "loop", "WEIGHT_CAPTURE"],
    label: "Захват контуром",
    desc: "Замыкание пустот и захват клеток",
    color: "#14b8a6"
  }
];

export default class DecisionTreeViewer extends Component {
  state = {
    expandedCandidates: { 1: true }, // Candidate #1 expanded by default
    activeTab: "full", // "full" | "tree" | "cards"
    hoveredRank: null
  };

  toggleExpand = rank => {
    this.setState(prevState => ({
      expandedCandidates: {
        ...prevState.expandedCandidates,
        [rank]: !prevState.expandedCandidates[rank]
      }
    }));
  };

  expandAll = total => {
    const expanded = {};
    for (let i = 1; i <= total; i++) {
      expanded[i] = true;
    }
    this.setState({ expandedCandidates: expanded });
  };

  collapseAll = () => {
    this.setState({ expandedCandidates: {} });
  };

  getGamePhase(turn, emptyCells) {
    if (emptyCells !== undefined && emptyCells !== null) {
      if (emptyCells > 480) return "Дебют (Opening)";
      if (emptyCells > 180) return "Миттельшпиль (Midgame)";
      return "Эндшпиль (Endgame)";
    }
    if (turn <= 8) return "Дебют (Opening)";
    if (turn <= 35) return "Миттельшпиль (Midgame)";
    return "Эндшпиль (Endgame)";
  }

  extractBreakdownValue(breakdown, def) {
    if (!breakdown) return 0;
    for (const alias of def.aliases) {
      if (breakdown[alias] !== undefined && breakdown[alias] !== null) {
        return Number(breakdown[alias]);
      }
    }
    return 0;
  }

  renderTreeSvg(candidates, bestCandidate, hasStockfishStats = false) {
    if (!candidates || candidates.length === 0) return null;

    const count = candidates.length;
    const nodeWidth = 90;
    const nodeGap = 16;
    const svgWidth = Math.max(680, count * (nodeWidth + nodeGap) + 40);
    const svgHeight = 210;

    const rootX = svgWidth / 2;
    const rootY = 32;

    const startX = (svgWidth - (count * nodeWidth + (count - 1) * nodeGap)) / 2;
    const candY = 150;

    return (
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        style={{ width: "100%", maxWidth: svgWidth, height: "auto" }}
      >
        <defs>
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="goldGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="cyanGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* Tree Root Node */}
        <g transform={`translate(${rootX}, ${rootY})`}>
          <rect
            x="-70"
            y="-20"
            width="140"
            height="40"
            rx="8"
            fill="#1e293b"
            stroke="#38bdf8"
            strokeWidth="2"
          />
          <text
            x="0"
            y="-2"
            fill="#38bdf8"
            fontSize="12"
            fontWeight="bold"
            textAnchor="middle"
            alignmentBaseline="middle"
          >
            ROOT NODE
          </text>
          <text
            x="0"
            y="12"
            fill="#94a3b8"
            fontSize="10"
            textAnchor="middle"
            alignmentBaseline="middle"
          >
            Beam Size: {count}
          </text>
        </g>

        {/* Connecting Branches and Candidate Leaf Nodes */}
        {candidates.map((cand, idx) => {
          const candX = startX + idx * (nodeWidth + nodeGap) + nodeWidth / 2;
          const isBest = cand.selected || cand.rank === 1;
          const isPv = Boolean(cand.isPv || cand.pvs || (hasStockfishStats && isBest));
          const isHovered = this.state.hoveredRank === cand.rank;

          // PVS (Principal Variation Search) indicator:
          // Highlight the PV-move branch in the decision tree graph with a gold or electric-cyan border
          const strokeColor = isPv
            ? "#fbbf24" // Gold border for PV-move branch
            : isBest
            ? "#10b981" // Green border for non-Stockfish best candidate (Hero / Appex / G40)
            : isHovered
            ? "#38bdf8"
            : "#475569";

          const branchStroke = isPv
            ? "#06b6d4" // Electric-cyan curve for PV-move branch
            : isBest
            ? "#10b981"
            : isHovered
            ? "#38bdf8"
            : "#475569";

          const strokeWidth = (isPv || isBest) ? 3 : isHovered ? 2.5 : 1.5;

          // Cubic Bezier curve from root to candidate
          const pathD = `M ${rootX} ${rootY + 20} C ${rootX} ${(rootY +
            candY) /
            2}, ${candX} ${(rootY + candY) / 2}, ${candX} ${candY - 20}`;

          const rect = cand.rect || cand.move || {};
          const r = rect.rowIndex !== undefined ? rect.rowIndex : "-";
          const c = rect.columnIndex !== undefined ? rect.columnIndex : "-";
          const h = rect.rectangleHeight !== undefined ? rect.rectangleHeight : "-";
          const w = rect.rectangleWidth !== undefined ? rect.rectangleWidth : "-";

          const finalScore =
            cand.finalScore !== undefined
              ? cand.finalScore
              : cand.counterThreat && cand.counterThreat.finalScore !== undefined
              ? cand.counterThreat.finalScore
              : cand.score !== undefined
              ? cand.score
              : 0;

          return (
            <g
              key={`branch-${cand.rank || idx}`}
              style={{ cursor: "pointer" }}
              data-testid={isPv ? "pvs-pv-branch" : undefined}
              data-pvs-pv={isPv ? "true" : undefined}
              onMouseEnter={() => {
                this.setState({ hoveredRank: cand.rank });
                if (this.props.onHoverCandidate) {
                  this.props.onHoverCandidate(cand);
                }
              }}
              onMouseLeave={() => {
                this.setState({ hoveredRank: null });
                if (this.props.onHoverCandidate) {
                  this.props.onHoverCandidate(null);
                }
              }}
              onClick={() => this.toggleExpand(cand.rank)}
            >
              {/* Branch curve */}
              <path
                d={pathD}
                fill="none"
                stroke={branchStroke}
                strokeWidth={strokeWidth}
                strokeDasharray={(isPv || isBest) ? "none" : isHovered ? "4,2" : "none"}
                filter={isPv ? "url(#cyanGlow)" : isBest ? "url(#glow)" : undefined}
              />

              {/* Candidate Leaf Box */}
              <g transform={`translate(${candX}, ${candY})`}>
                {/* PVS Indicator Badge above node */}
                {isPv && (
                  <g transform="translate(0, -22)">
                    <rect
                      x="-24"
                      y="-7"
                      width="48"
                      height="13"
                      rx="3"
                      fill="#fbbf24"
                      stroke="#d97706"
                      strokeWidth="1"
                    />
                    <text
                      x="0"
                      y="2"
                      fill="#78350f"
                      fontSize="7.5"
                      fontWeight="800"
                      textAnchor="middle"
                      alignmentBaseline="middle"
                    >
                      PVS PV
                    </text>
                  </g>
                )}

                <rect
                  x={-nodeWidth / 2}
                  y="-18"
                  width={nodeWidth}
                  height="46"
                  rx="6"
                  fill={isPv ? "#1e293b" : isBest ? "#064e3b" : isHovered ? "#1e3a5f" : "#1e293b"}
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  filter={isPv ? "url(#goldGlow)" : undefined}
                />
                <text
                  x="0"
                  y="-5"
                  fill={isPv ? "#fbbf24" : isBest ? "#34d399" : "#e2e8f0"}
                  fontSize="11"
                  fontWeight="bold"
                  textAnchor="middle"
                >
                  {isBest ? `★ #${cand.rank || 1}` : `#${cand.rank || idx + 1}`} [
                  {r},{c}]
                </text>
                <text
                  x="0"
                  y="9"
                  fill="#94a3b8"
                  fontSize="9.5"
                  textAnchor="middle"
                >
                  {h}×{w} • S:{Number(finalScore).toFixed(1)}
                </text>
                <text
                  x="0"
                  y="21"
                  fill={
                    cand.counterThreat && cand.counterThreat.penalty > 0
                      ? "#f87171"
                      : "#a7f3d0"
                  }
                  fontSize="8.5"
                  textAnchor="middle"
                >
                  {cand.counterThreat && cand.counterThreat.penalty > 0
                    ? `-${Number(cand.counterThreat.penalty).toFixed(0)} угроза`
                    : "Безопасно"}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    );
  }

  renderStockfishHud(stats, bestCandidate) {
    const pvSteps = formatPvSequence(stats.pv, bestCandidate);
    const hasNnue = Boolean(stats.hasNnueStats || stats.nnueScore !== undefined);

    return (
      <StockfishHudCard data-testid="stockfish-hud">
        <StockfishHudHeader>
          <HudTitleGroup>
            <IconMemory style={{ color: "#38bdf8", fontSize: 28 }} />
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Typography
                  variant="subtitle1"
                  style={{ fontWeight: 800, color: "#f8fafc", letterSpacing: 0.3 }}
                >
                  Stockfish Engine Analysis
                </Typography>
                <Chip
                  label="WHALE TELEMETRY"
                  size="small"
                  style={{
                    backgroundColor: "rgba(6, 182, 212, 0.2)",
                    color: "#38bdf8",
                    border: "1px solid #0891b2",
                    fontWeight: 800,
                    fontSize: 10,
                    height: 20
                  }}
                />
                <Chip
                  data-testid="pvs-indicator-chip"
                  label="PVS: PV Branch Active"
                  size="small"
                  style={{
                    backgroundColor: "rgba(245, 158, 11, 0.2)",
                    color: "#fbbf24",
                    border: "1px solid #d97706",
                    fontWeight: 800,
                    fontSize: 10,
                    height: 20
                  }}
                />
              </div>
              <Typography variant="caption" style={{ color: "#94a3b8" }}>
                Alpha-Beta PVS • Transposition Table • Quiescence Search • Killer Heuristic • LMR
              </Typography>
            </div>
          </HudTitleGroup>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {/* Whale 3.0 NNUE Evaluation status chip */}
            {hasNnue && (
              <Chip
                data-testid="nnue-chip"
                label={`NNUE Active: (Score: ${stats.nnueScoreStr}, Hybrid: ${stats.hybridScoreStr})`}
                size="small"
                style={{
                  backgroundColor: "rgba(168, 85, 247, 0.2)",
                  color: "#c084fc",
                  border: "1px solid #a855f7",
                  fontWeight: 700
                }}
              />
            )}

            {/* Whale 3.0 Accumulator chip */}
            {hasNnue && (
              <Chip
                data-testid="accumulator-chip"
                label={`Accumulator: ${stats.accumulatorUnits || 256} units (${stats.accumulatorUpdates || 0} updates)`}
                size="small"
                style={{
                  backgroundColor: "rgba(6, 182, 212, 0.18)",
                  color: "#22d3ee",
                  border: "1px solid rgba(6, 182, 212, 0.4)",
                  fontWeight: 700
                }}
              />
            )}

            {/* Aspiration Window status chip */}
            <Chip
              data-testid="aspiration-chip"
              label={`Aspiration: ${stats.aspirationStr}`}
              size="small"
              style={{
                backgroundColor: "rgba(14, 165, 233, 0.18)",
                color: "#38bdf8",
                border: "1px solid rgba(56, 189, 248, 0.4)",
                fontWeight: 700
              }}
            />

            {/* Retries chip */}
            <Chip
              data-testid="retries-chip"
              label={`Retries: ${stats.aspirationRetries}`}
              size="small"
              style={{
                backgroundColor: "rgba(255, 255, 255, 0.08)",
                color: "#cbd5e1",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                fontWeight: 700
              }}
            />

            {/* Singular Extensions chip */}
            <Chip
              data-testid="singular-extensions-chip"
              label={`Singular Extensions: ${stats.singularExtensionsStr}`}
              size="small"
              style={{
                backgroundColor: stats.hasSingularExtensions
                  ? "rgba(168, 85, 247, 0.25)"
                  : "rgba(255, 255, 255, 0.08)",
                color: stats.hasSingularExtensions ? "#c084fc" : "#cbd5e1",
                border: stats.hasSingularExtensions
                  ? "1px solid #a855f7"
                  : "1px solid rgba(255, 255, 255, 0.15)",
                fontWeight: 700
              }}
            />

            {stats.timeMs !== undefined && stats.timeMs !== null && (
              <Chip
                label={`${stats.timeMs} ms`}
                size="small"
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.08)",
                  color: "#cbd5e1",
                  fontWeight: 700
                }}
              />
            )}
            <HudDepthBadge>
              <IconLayers style={{ fontSize: 16 }} />
              Depth: {stats.depth}
            </HudDepthBadge>
          </div>
        </StockfishHudHeader>

        {/* Engine Metrics HUD Grid */}
        <HudMetricsGrid>
          {/* 1. Search Depth */}
          <HudMetricBox>
            <HudMetricLabel>
              <IconLayers style={{ fontSize: 15, color: "#38bdf8" }} />
              Search Depth
            </HudMetricLabel>
            <HudMetricValue style={{ color: "#38bdf8" }}>
              Depth: {stats.depth}
            </HudMetricValue>
            <HudMetricSub>Глубина расчета (plies)</HudMetricSub>
          </HudMetricBox>

          {/* 2. Nodes Evaluated & NPS */}
          <HudMetricBox>
            <HudMetricLabel>
              <IconShowChart style={{ fontSize: 15, color: "#34d399" }} />
              Nodes Evaluated & NPS
            </HudMetricLabel>
            <HudMetricValue style={{ color: "#34d399" }}>
              {formatNumber(stats.nodes)} ({formatNps(stats.nps)} NPS)
            </HudMetricValue>
            <HudMetricSub>
              Nodes Evaluated: {formatNumber(stats.nodes)} • {formatNps(stats.nps)} NPS
            </HudMetricSub>
          </HudMetricBox>

          {/* 3. Transposition Table Hit Rate */}
          <HudMetricBox>
            <HudMetricLabel>
              <IconStorage style={{ fontSize: 15, color: "#c084fc" }} />
              Transposition Table
            </HudMetricLabel>
            <HudMetricValue style={{ color: "#c084fc" }}>
              TT Hits: {stats.ttHitRateStr}
            </HudMetricValue>
            <HudMetricSub>
              {stats.ttHits !== undefined && stats.ttProbes
                ? `${formatNumber(stats.ttHits)} / ${formatNumber(stats.ttProbes)} probes`
                : `TT Hit Rate: ${stats.ttHitRateStr}`}
            </HudMetricSub>
          </HudMetricBox>

          {/* 4. Quiescence Search Nodes */}
          <HudMetricBox>
            <HudMetricLabel>
              <IconSearch style={{ fontSize: 15, color: "#fbbf24" }} />
              Quiescence Search
            </HudMetricLabel>
            <HudMetricValue style={{ color: "#fbbf24" }}>
              QS Nodes: {formatNumber(stats.qsNodes)}
            </HudMetricValue>
            <HudMetricSub>Quiescence Search Nodes count</HudMetricSub>
          </HudMetricBox>

          {/* 5. Killer Move Hits */}
          <HudMetricBox>
            <HudMetricLabel>
              <IconFlashOn style={{ fontSize: 15, color: "#f87171" }} />
              Killer Moves
            </HudMetricLabel>
            <HudMetricValue style={{ color: "#f87171" }}>
              Killer Hits: {formatNumber(stats.killerHits)}
            </HudMetricValue>
            <HudMetricSub>Killer Move hits counter</HudMetricSub>
          </HudMetricBox>

          {/* 6. LMR (Late Move Reductions) */}
          <HudMetricBox data-testid="lmr-metric-box">
            <HudMetricLabel>
              <IconTrendingDown style={{ fontSize: 15, color: "#f43f5e" }} />
              LMR (Late Move Reductions)
            </HudMetricLabel>
            <HudMetricValue style={{ color: "#f43f5e" }}>
              LMR: {formatNumber(stats.lmrCutoffs)} cutoffs
            </HudMetricValue>
            <HudMetricSub>
              Reduced Plies: {formatNumber(stats.reducedPlies)}
            </HudMetricSub>
          </HudMetricBox>

          {/* 7. Aspiration Window */}
          <HudMetricBox data-testid="aspiration-metric-box">
            <HudMetricLabel>
              <IconTune style={{ fontSize: 15, color: "#06b6d4" }} />
              Aspiration Window
            </HudMetricLabel>
            <HudMetricValue style={{ color: "#06b6d4" }}>
              Aspiration: {stats.aspirationStr}
            </HudMetricValue>
            <HudMetricSub>
              Retries: {stats.aspirationRetries} • Dynamic [α, β] Window
            </HudMetricSub>
          </HudMetricBox>

          {/* 8. Whale 3.0 NNUE Neural Evaluation */}
          {hasNnue && (
            <HudMetricBox data-testid="nnue-metric-box">
              <HudMetricLabel>
                <IconMemory style={{ fontSize: 15, color: "#c084fc" }} />
                NNUE Neural Evaluation
              </HudMetricLabel>
              <HudMetricValue style={{ color: "#c084fc" }}>
                NNUE Score: {stats.nnueScoreStr} / HCE: {stats.hceScoreStr}
              </HudMetricValue>
              <HudMetricSub>
                Accumulator: {stats.accumulatorUpdates || 0} updates | {stats.nnueEvals || 0} evals
              </HudMetricSub>
            </HudMetricBox>
          )}
        </HudMetricsGrid>

        {/* 8. Principal Variation (PV) Ribbon */}
        <PvRibbonWrapper data-testid="pv-ribbon">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 6
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <IconTrendingUp style={{ color: "#10b981", fontSize: 18 }} />
              <Typography
                variant="caption"
                style={{
                  fontWeight: 800,
                  color: "#38bdf8",
                  textTransform: "uppercase",
                  letterSpacing: 0.5
                }}
              >
                Principal Variation (PV) Ribbon
              </Typography>
            </div>
            <Typography variant="caption" style={{ color: "#64748b", fontSize: 11 }}>
              Главная линия перебора (Primary Variation Sequence)
            </Typography>
          </div>

          {pvSteps.length > 0 ? (
            <PvStepsRow>
              {pvSteps.map((step, idx) => (
                <React.Fragment key={idx}>
                  <PvPill>
                    <PvPlyBadge isFirst={step.ply === 1}>[Ply {step.ply}]</PvPlyBadge>
                    <PvMoveText>{step.text}</PvMoveText>
                  </PvPill>
                  {idx < pvSteps.length - 1 && (
                    <PvArrow aria-label="->">
                      <span style={{ display: "none" }}>-></span>→
                    </PvArrow>
                  )}
                </React.Fragment>
              ))}
            </PvStepsRow>
          ) : (
            <Typography
              variant="body2"
              style={{ color: "#94a3b8", fontStyle: "italic", fontSize: 12 }}
            >
              PV линия недоступна
            </Typography>
          )}
        </PvRibbonWrapper>
      </StockfishHudCard>
    );
  }

  render() {
    const {
      decisionTree,
      currentStep,
      turn: propTurn,
      player: propPlayer,
      dices: propDices,
      botType: propBotType,
      searchStats: propSearchStats,
      whaleStats: propWhaleStats
    } = this.props;

    const rawSearchStats =
      (decisionTree && (decisionTree.searchStats || decisionTree.whaleStats)) ||
      propSearchStats ||
      propWhaleStats ||
      (currentStep && (currentStep.searchStats || currentStep.whaleStats)) ||
      null;

    const isWhale =
      (decisionTree && decisionTree.botType === "WHALE") ||
      propBotType === "WHALE" ||
      (currentStep && currentStep.botType === "WHALE");

    const hasNnueProp = Boolean(
      (decisionTree && (decisionTree.hasNnueStats || decisionTree.nnueScore !== undefined)) ||
      this.props.hasNnueStats
    );

    const hasStockfishStats = Boolean(rawSearchStats || isWhale || hasNnueProp);

    const hasCandidates = Boolean(
      decisionTree &&
      decisionTree.candidates &&
      Array.isArray(decisionTree.candidates) &&
      decisionTree.candidates.length > 0
    );

    // If neither candidates nor Stockfish stats are present, display friendly fallback
    if (!hasCandidates && !hasStockfishStats) {
      return (
        <FallbackCard>
          <IconCallSplit style={{ fontSize: 44, color: "#94a3b8" }} />
          <div>
            <Typography
              variant="h6"
              style={{ fontWeight: 700, color: "#334155", marginBottom: 4 }}
            >
              Дерево решений недоступно
            </Typography>
            <Typography variant="body2" style={{ color: "#64748b", maxWidth: 520 }}>
              Для данного бота дерево решений недоступно. Выберите модель Hero, Appex или G40.
            </Typography>
          </div>
          <Chip
            label="Глубокий анализ ходов (10 кандидатов) активен для модели Hero"
            variant="outlined"
            size="small"
            style={{ fontWeight: 600, color: "#475569" }}
          />
        </FallbackCard>
      );
    }

    let stockfishStats = null;
    if (hasStockfishStats) {
      const s = rawSearchStats || {};
      const nodes =
        s.nodes !== undefined
          ? s.nodes
          : s.nodesEvaluated !== undefined
          ? s.nodesEvaluated
          : s.totalNodes !== undefined
          ? s.totalNodes
          : 0;

      const nps =
        s.nps !== undefined
          ? s.nps
          : s.nodesPerSecond !== undefined
          ? s.nodesPerSecond
          : s.timeMs && s.timeMs > 0 && nodes > 0
          ? Math.round((nodes / s.timeMs) * 1000)
          : 0;

      const ttHitRateStr = formatTtHitRate(
        s.ttHitRate !== undefined ? s.ttHitRate : s.transpositionHitRate,
        s.ttHits !== undefined ? s.ttHits : s.transpositionHits,
        s.ttProbes !== undefined ? s.ttProbes : s.transpositionProbes
      );

      const qsNodes =
        s.qsNodes !== undefined
          ? s.qsNodes
          : s.quiescenceNodes !== undefined
          ? s.quiescenceNodes
          : s.qsCount !== undefined
          ? s.qsCount
          : 0;

      const killerHits =
        s.killerHits !== undefined
          ? s.killerHits
          : s.killerMoveHits !== undefined
          ? s.killerMoveHits
          : s.killerCuts !== undefined
          ? s.killerCuts
          : 0;

      const lmrCutoffs =
        s.lmrCutoffs !== undefined
          ? s.lmrCutoffs
          : s.lmr !== undefined
          ? s.lmr
          : s.lmrCount !== undefined
          ? s.lmrCount
          : s.lateMoveReductions !== undefined
          ? s.lateMoveReductions
          : 0;

      const reducedPlies =
        s.reducedPlies !== undefined
          ? s.reducedPlies
          : s.lmrPlies !== undefined
          ? s.lmrPlies
          : s.reducedPliesCount !== undefined
          ? s.reducedPliesCount
          : 0;

      const aspirationStr = formatAspiration(s.aspiration, s.aspirationWindow);
      const aspirationRetries =
        s.aspirationRetries !== undefined
          ? s.aspirationRetries
          : s.aspirationWindow && typeof s.aspirationWindow === "object" && s.aspirationWindow.retries !== undefined
          ? s.aspirationWindow.retries
          : s.aspiration && typeof s.aspiration === "object" && s.aspiration.retries !== undefined
          ? s.aspiration.retries
          : s.retries !== undefined
          ? s.retries
          : 0;

      const singularExtensionsRaw =
        s.singularExtensions !== undefined
          ? s.singularExtensions
          : s.singularExtensionCount !== undefined
          ? s.singularExtensionCount
          : s.singularExtended !== undefined
          ? s.singularExtended
          : s.singularExtensionsMoves !== undefined && Array.isArray(s.singularExtensionsMoves)
          ? s.singularExtensionsMoves.length
          : 0;

      const singularExtensionsStr = formatSingularExtensions(singularExtensionsRaw);
      const hasSingularExtensions =
        Boolean(singularExtensionsRaw) && singularExtensionsRaw !== 0 && singularExtensionsRaw !== "0";

      const hasNnueStats = Boolean(
        s.hasNnueStats ||
        s.nnueScore !== undefined ||
        (decisionTree && (decisionTree.hasNnueStats || decisionTree.nnueScore !== undefined)) ||
        this.props.hasNnueStats
      );

      const rawNnueScore =
        s.nnueScore !== undefined
          ? s.nnueScore
          : s.nnue !== undefined
          ? s.nnue
          : (decisionTree && (decisionTree.nnueScore !== undefined ? decisionTree.nnueScore : decisionTree.nnue));

      const rawHybridScore =
        s.hybridScore !== undefined
          ? s.hybridScore
          : s.hybrid !== undefined
          ? s.hybrid
          : s.hybridEval !== undefined
          ? s.hybridEval
          : (decisionTree && (decisionTree.hybridScore !== undefined ? decisionTree.hybridScore : decisionTree.hybrid));

      const rawHceScore =
        s.hceScore !== undefined
          ? s.hceScore
          : s.hce !== undefined
          ? s.hce
          : s.classicalScore !== undefined
          ? s.classicalScore
          : (decisionTree && (decisionTree.hceScore !== undefined ? decisionTree.hceScore : decisionTree.hce));

      const accumulatorUpdates =
        s.accumulatorUpdates !== undefined
          ? s.accumulatorUpdates
          : s.accumulatorUpdateCount !== undefined
          ? s.accumulatorUpdateCount
          : (s.accumulator && s.accumulator.updates !== undefined
          ? s.accumulator.updates
          : (decisionTree && decisionTree.accumulatorUpdates !== undefined ? decisionTree.accumulatorUpdates : 0));

      const accumulatorUnits =
        s.accumulatorUnits !== undefined
          ? s.accumulatorUnits
          : (s.accumulator && s.accumulator.units !== undefined
          ? s.accumulator.units
          : (decisionTree && decisionTree.accumulatorUnits !== undefined ? decisionTree.accumulatorUnits : 256));

      const nnueEvals =
        s.nnueEvals !== undefined
          ? s.nnueEvals
          : s.nnueEvaluations !== undefined
          ? s.nnueEvaluations
          : (s.nnue && s.nnue.evals !== undefined
          ? s.nnue.evals
          : (decisionTree && decisionTree.nnueEvals !== undefined ? decisionTree.nnueEvals : 0));

      const nnueScoreStr = formatScoreWithSign(rawNnueScore !== undefined ? rawNnueScore : 0);
      const hybridScoreStr = formatScoreWithSign(
        rawHybridScore !== undefined ? rawHybridScore : (rawNnueScore !== undefined ? rawNnueScore : 0)
      );
      const hceScoreStr = formatScoreWithSign(rawHceScore !== undefined ? rawHceScore : 0);

      stockfishStats = {
        depth: formatDepth(s.depth || s.searchDepth || s.maxDepth || (isWhale ? 6 : null)),
        nodes,
        nps,
        ttHitRateStr,
        ttHits: s.ttHits !== undefined ? s.ttHits : s.transpositionHits,
        ttProbes: s.ttProbes !== undefined ? s.ttProbes : s.transpositionProbes,
        qsNodes,
        killerHits,
        lmrCutoffs,
        reducedPlies,
        aspirationStr,
        aspirationRetries,
        singularExtensionsRaw,
        singularExtensionsStr,
        hasSingularExtensions,
        hasNnueStats,
        nnueScore: rawNnueScore,
        hybridScore: rawHybridScore,
        hceScore: rawHceScore,
        nnueScoreStr,
        hybridScoreStr,
        hceScoreStr,
        accumulatorUpdates,
        accumulatorUnits,
        nnueEvals,
        pvsActive: s.pvsActive !== undefined ? s.pvsActive : true,
        pv: s.pv !== undefined ? s.pv : (s.principalVariation !== undefined ? s.principalVariation : s.pvLine),
        timeMs: s.timeMs !== undefined ? s.timeMs : (s.durationMs !== undefined ? s.durationMs : s.time)
      };
    }

    const candidates = (decisionTree && decisionTree.candidates) || [];
    const totalCandidates = decisionTree ? decisionTree.totalCandidates : 0;
    const treeTurn = decisionTree ? decisionTree.turn : undefined;
    const treePlayer = decisionTree ? decisionTree.player : undefined;
    const treeDices = decisionTree ? decisionTree.dices : undefined;
    const treePhase = decisionTree ? decisionTree.phase : undefined;

    const turn = treeTurn !== undefined ? treeTurn : (propTurn !== undefined ? propTurn : (currentStep ? currentStep.turn : 0));
    const player = treePlayer !== undefined ? treePlayer : (propPlayer !== undefined ? propPlayer : (currentStep ? currentStep.player : PLAYER_1));
    const dices = treeDices || propDices || (currentStep ? currentStep.dices : [0, 0]);
    const emptyCells = currentStep && currentStep.scores ? currentStep.scores.empty : undefined;
    const gamePhase = treePhase || this.getGamePhase(turn, emptyCells);

    const isP1 = player === PLAYER_1 || player === "P1" || player === 1;
    const playerName = isP1 ? "Игрок 1 (P1)" : "Игрок 2 (P2)";
    const playerColor = isP1 ? "#375E97" : "#FB6542";

    // Sort candidates by rank ascending
    const sortedCandidates = [...candidates].sort((a, b) => (a.rank || 0) - (b.rank || 0));
    const bestCandidate = sortedCandidates.find(c => c.selected || c.rank === 1) || sortedCandidates[0];

    // Find min and max score for comparison bar scaling
    const scoresList = sortedCandidates.map(c => {
      if (c.finalScore !== undefined) return c.finalScore;
      if (c.counterThreat && c.counterThreat.finalScore !== undefined) return c.counterThreat.finalScore;
      return c.score || 0;
    });
    const maxScore = Math.max(...scoresList, 1);
    const minScore = Math.min(...scoresList, 0);
    const scoreRange = Math.max(maxScore - minScore, 1);

    const { expandedCandidates, activeTab, hoveredRank } = this.state;

    return (
      <Container>
        {/* Top Header */}
        <HeaderRow>
          <TitleGroup>
            <IconCallSplit style={{ color: "#375E97", fontSize: 26 }} />
            <div>
              <Typography variant="subtitle1" style={{ fontWeight: 800, color: "#1e293b" }}>
                Дерево решений и лучевой поиск (Decision Tree / Beam Search)
              </Typography>
              <Typography variant="caption" style={{ color: "#64748b" }}>
                Глубокая оценка кандидатов хода, 9 эвристических метрик и 2-ply контругрозы
              </Typography>
            </div>
          </TitleGroup>

          <ControlsGroup>
            <Button
              size="small"
              variant={activeTab === "full" ? "contained" : "outlined"}
              color={activeTab === "full" ? "primary" : "default"}
              onClick={() => this.setState({ activeTab: "full" })}
              style={{ fontSize: 11, padding: "3px 8px" }}
            >
              Все секции
            </Button>
            <Button
              size="small"
              variant={activeTab === "tree" ? "contained" : "outlined"}
              color={activeTab === "tree" ? "primary" : "default"}
              onClick={() => this.setState({ activeTab: "tree" })}
              style={{ fontSize: 11, padding: "3px 8px" }}
            >
              Только граф
            </Button>
            <Button
              size="small"
              variant={activeTab === "cards" ? "contained" : "outlined"}
              color={activeTab === "cards" ? "primary" : "default"}
              onClick={() => this.setState({ activeTab: "cards" })}
              style={{ fontSize: 11, padding: "3px 8px" }}
            >
              Только список
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() => this.expandAll(sortedCandidates.length)}
              style={{ fontSize: 11, padding: "3px 8px", marginLeft: 4 }}
            >
              Развернуть все
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={this.collapseAll}
              style={{ fontSize: 11, padding: "3px 8px" }}
            >
              Свернуть все
            </Button>
          </ControlsGroup>
        </HeaderRow>

        {/* Stockfish Engine Analysis HUD Banner / Card */}
        {hasStockfishStats &&
          stockfishStats &&
          this.renderStockfishHud(stockfishStats, bestCandidate)}

        {/* Root Node Summary */}
        <RootCard>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <Typography variant="subtitle2" style={{ fontWeight: 700, color: "#0f172a" }}>
              Корневой узел дерева (Root State)
            </Typography>
            <Chip
              label={`Фаза: ${gamePhase}`}
              size="small"
              style={{
                backgroundColor: gamePhase.includes("Дебют") ? "#dcfce7" : gamePhase.includes("Миттель") ? "#e0f2fe" : "#f3e8ff",
                color: gamePhase.includes("Дебют") ? "#15803d" : gamePhase.includes("Миттель") ? "#0369a1" : "#7e22ce",
                fontWeight: 700
              }}
            />
          </div>

          <RootChipsRow>
            <Chip
              label={`Ход #${turn}`}
              size="small"
              style={{ fontWeight: 700 }}
            />
            <Chip
              label={playerName}
              size="small"
              style={{
                backgroundColor: playerColor,
                color: "#ffffff",
                fontWeight: 700
              }}
            />
            <Chip
              label={`Бросок кубиков: ${dices[0]} × ${dices[1]} (S = ${dices[0] * dices[1]})`}
              size="small"
              variant="outlined"
              style={{ fontWeight: 600 }}
            />
            <Chip
              label={`Всего легальных позиций: ${totalCandidates || sortedCandidates.length}`}
              size="small"
              variant="outlined"
              style={{ fontWeight: 600 }}
            />
            <Chip
              label={`Оценено в луче (Top-K): ${sortedCandidates.length} ходов`}
              size="small"
              style={{ backgroundColor: "#e2e8f0", fontWeight: 700 }}
            />
          </RootChipsRow>
        </RootCard>

        {/* Tree Graph Visualizer */}
        {hasCandidates && (activeTab === "full" || activeTab === "tree") && (
          <TreeGraphContainer>
            <div style={{ width: "100%", display: "flex", justifyContent: "space-between", color: "#94a3b8", fontSize: 12, marginBottom: 8 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <IconTimeline style={{ fontSize: 16, color: "#38bdf8" }} />
                Иерархия ветвей лучевого поиска
              </span>
              <span>Кликните на узел для раскрытия метрик</span>
            </div>
            {this.renderTreeSvg(sortedCandidates, bestCandidate, hasStockfishStats)}
          </TreeGraphContainer>
        )}

        {/* Score Horizon Comparison */}
        {hasCandidates && (activeTab === "full" || activeTab === "cards") && (
          <ComparisonContainer>
            <Typography variant="caption" style={{ fontWeight: 700, color: "#475569", textTransform: "uppercase" }}>
              Сравнительный скор кандидатов (1-Ply vs 2-Ply Counter Threat)
            </Typography>

            {sortedCandidates.map((cand, idx) => {
              const isBest = cand.selected || cand.rank === 1;
              const isHovered = hoveredRank === cand.rank;
              const rect = cand.rect || cand.move || {};
              const rawScore = cand.score !== undefined ? cand.score : 0;
              const threatPenalty = cand.counterThreat ? (cand.counterThreat.penalty || 0) : 0;
              const finalScore = cand.finalScore !== undefined ? cand.finalScore : (rawScore - threatPenalty);

              const fillPct = Math.max(8, Math.min(100, Math.round(((finalScore - minScore) / scoreRange) * 100)));
              const penaltyPct = threatPenalty > 0 ? Math.min(25, Math.round((threatPenalty / scoreRange) * 100)) : 0;

              return (
                <ComparisonRow
                  key={`comp-${cand.rank || idx}`}
                  selected={isBest}
                  onClick={() => this.toggleExpand(cand.rank)}
                  onMouseEnter={() => {
                    this.setState({ hoveredRank: cand.rank });
                    if (this.props.onHoverCandidate) this.props.onHoverCandidate(cand);
                  }}
                  onMouseLeave={() => {
                    this.setState({ hoveredRank: null });
                    if (this.props.onHoverCandidate) this.props.onHoverCandidate(null);
                  }}
                >
                  <span style={{ fontWeight: isBest ? 800 : 600, color: isBest ? "#10b981" : "#475569" }}>
                    {isBest ? `★ #${cand.rank || 1}` : `#${cand.rank || idx + 1}`}
                  </span>
                  <span style={{ fontFamily: "monospace", color: "#334155" }}>
                    [{rect.rowIndex},{rect.columnIndex}] {rect.rectangleHeight}×{rect.rectangleWidth}
                  </span>
                  <ProgressBarWrapper>
                    <ProgressBarFill
                      pct={fillPct}
                      color={isBest ? "#10b981" : isHovered ? "#38bdf8" : "#3b82f6"}
                    />
                    {penaltyPct > 0 && <ProgressBarPenalty pct={penaltyPct} />}
                  </ProgressBarWrapper>
                  <span style={{ textAlign: "right", fontWeight: 700, color: isBest ? "#10b981" : "#1e293b" }}>
                    {Number(finalScore).toFixed(1)}
                  </span>
                </ComparisonRow>
              );
            })}
          </ComparisonContainer>
        )}

        {/* Detailed Candidate Cards Hierarchy */}
        {hasCandidates && (activeTab === "full" || activeTab === "cards") && (
          <CandidatesList>
            {sortedCandidates.map((cand, idx) => {
              const rank = cand.rank || idx + 1;
              const isBest = cand.selected || rank === 1;
              const isPv = Boolean(cand.isPv || cand.pvs || (hasStockfishStats && isBest));
              const isExpanded = !!expandedCandidates[rank];
              const isHovered = hoveredRank === rank;

              const rect = cand.rect || cand.move || {};
              const r = rect.rowIndex !== undefined ? rect.rowIndex : "-";
              const c = rect.columnIndex !== undefined ? rect.columnIndex : "-";
              const h = rect.rectangleHeight !== undefined ? rect.rectangleHeight : "-";
              const w = rect.rectangleWidth !== undefined ? rect.rectangleWidth : "-";

              const rawScore = cand.score !== undefined ? cand.score : 0;
              const counterThreat = cand.counterThreat || {};
              const threatPenalty = counterThreat.penalty !== undefined ? counterThreat.penalty : 0;
              const finalScore =
                cand.finalScore !== undefined
                  ? cand.finalScore
                  : counterThreat.finalScore !== undefined
                  ? counterThreat.finalScore
                  : rawScore - threatPenalty;

              const hasThreat = threatPenalty > 0;
              const breakdown = cand.breakdown || {};

              return (
                <CandidateCard
                  key={`card-${rank}`}
                  isPv={isPv}
                  selected={isBest}
                  hovered={isHovered}
                  onMouseEnter={() => {
                    this.setState({ hoveredRank: rank });
                    if (this.props.onHoverCandidate) this.props.onHoverCandidate(cand);
                  }}
                  onMouseLeave={() => {
                    this.setState({ hoveredRank: null });
                    if (this.props.onHoverCandidate) this.props.onHoverCandidate(null);
                  }}
                >
                  <CandidateHeader
                    selected={isBest}
                    onClick={() => this.toggleExpand(rank)}
                  >
                    <CandidateMeta>
                      {isBest ? (
                        <Chip
                          label="★ ВЫБРАННЫЙ ХОД / BEST"
                          size="small"
                          style={{
                            backgroundColor: "#10b981",
                            color: "#ffffff",
                            fontWeight: 800
                          }}
                        />
                      ) : (
                        <Chip
                          label={`Ранг #${rank}`}
                          size="small"
                          style={{ fontWeight: 700 }}
                        />
                      )}

                      {isPv && (
                        <Chip
                          data-testid="pvs-pv-chip"
                          label="PVS: PV BRANCH"
                          size="small"
                          style={{
                            backgroundColor: "#fef3c7",
                            color: "#92400e",
                            border: "1px solid #f59e0b",
                            fontWeight: 800
                          }}
                        />
                      )}

                      {(cand.singularExtended || cand.singularExtension) && (
                        <Chip
                          data-testid="candidate-singular-chip"
                          label="★ Singular Extension (+1 ply)"
                          size="small"
                          style={{
                            backgroundColor: "#f3e8ff",
                            color: "#7e22ce",
                            border: "1px solid #c084fc",
                            fontWeight: 700
                          }}
                        />
                      )}

                      <Chip
                        label={`[${r}, ${c}]`}
                        size="small"
                        variant="outlined"
                        style={{ fontFamily: "monospace", fontWeight: 700 }}
                      />
                      <Chip
                        label={`${h} × ${w} (S = ${Number(h) * Number(w)})`}
                        size="small"
                        variant="outlined"
                        style={{ fontWeight: 600 }}
                      />
                    </CandidateMeta>

                    <CandidateScores>
                      <Chip
                        label={`1-Ply: ${Number(rawScore).toFixed(1)}`}
                        size="small"
                        style={{ backgroundColor: "#f1f5f9", fontWeight: 600 }}
                      />

                      {hasThreat ? (
                        <Chip
                          label={`Угроза: -${Number(threatPenalty).toFixed(1)}`}
                          size="small"
                          style={{
                            backgroundColor: "#fee2e2",
                            color: "#b91c1c",
                            fontWeight: 700
                          }}
                        />
                      ) : (
                        <Chip
                          label="Угроза: 0 (Безопасно)"
                          size="small"
                          style={{
                            backgroundColor: "#ecfdf5",
                            color: "#047857",
                            fontWeight: 600
                          }}
                        />
                      )}

                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <Typography
                          variant="subtitle2"
                          style={{
                            fontWeight: 800,
                            color: isBest ? "#10b981" : "#1e293b",
                            fontSize: 15
                          }}
                        >
                          Итог: {Number(finalScore).toFixed(1)}
                        </Typography>
                        <IconButton
                          size="small"
                          onClick={e => {
                            e.stopPropagation();
                            this.toggleExpand(rank);
                          }}
                        >
                          {isExpanded ? <IconExpandLess /> : <IconExpandMore />}
                        </IconButton>
                      </div>
                    </CandidateScores>
                  </CandidateHeader>

                  {/* Expandable Accordion Body */}
                  {isExpanded && (
                    <CandidateDetails>
                      {/* 2-Ply Counter Threat Probe Result */}
                      <ThreatAlert hasThreat={hasThreat}>
                        {hasThreat ? (
                          <IconWarning style={{ fontSize: 20 }} />
                        ) : (
                          <IconCheckCircle style={{ fontSize: 20 }} />
                        )}
                        <div>
                          <strong>
                            2-Ply Counter Threat Probe (Анализ контругроз):
                          </strong>{" "}
                          {hasThreat ? (
                            <span>
                              Оппонент угрожает контрударом или замыканием клеток (штраф:{" "}
                              <strong>-{Number(threatPenalty).toFixed(1)}</strong>). Скор
                              скорректирован: {Number(rawScore).toFixed(1)} -{" "}
                              {Number(threatPenalty).toFixed(1)} ={" "}
                              <strong>{Number(finalScore).toFixed(1)}</strong>.
                            </span>
                          ) : (
                            <span>
                              В радиусе 2-ply прямых угроз замыкания и блокировки не обнаружено.
                              Штраф не применен.
                            </span>
                          )}
                        </div>
                      </ThreatAlert>

                      {/* 9 Evaluation Components Grid */}
                      <div>
                        <Typography
                          variant="caption"
                          style={{
                            fontWeight: 700,
                            color: "#475569",
                            textTransform: "uppercase",
                            marginBottom: 8,
                            display: "block"
                          }}
                        >
                          9 Эвристических компонентов оценки (Heuristic Decomposition)
                        </Typography>

                        <ComponentsGrid>
                          {HEURISTIC_DEFS.map(def => {
                            const val = this.extractBreakdownValue(breakdown, def);
                            return (
                              <ComponentBox key={def.key}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                  <Typography
                                    variant="caption"
                                    style={{ fontWeight: 700, color: def.color }}
                                  >
                                    {def.label}
                                  </Typography>
                                  <Typography
                                    variant="caption"
                                    style={{
                                      fontWeight: 800,
                                      color: val > 0 ? "#10b981" : val < 0 ? "#ef4444" : "#64748b"
                                    }}
                                  >
                                    {val >= 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                                  </Typography>
                                </div>
                                <Typography variant="caption" style={{ color: "#94a3b8", fontSize: 10 }}>
                                  {def.desc}
                                </Typography>
                              </ComponentBox>
                            );
                          })}
                        </ComponentsGrid>
                      </div>

                      {/* Additional Metrics if present */}
                      {(breakdown.loopDenial !== undefined || breakdown.chokepointPenalty !== undefined) && (
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                          {breakdown.loopDenial !== undefined && (
                            <Chip
                              label={`Блокировка петли оппонента: +${Number(breakdown.loopDenial).toFixed(1)}`}
                              size="small"
                              variant="outlined"
                              style={{ fontWeight: 600, color: "#0284c7" }}
                            />
                          )}
                          {breakdown.chokepointPenalty !== undefined && (
                            <Chip
                              label={`Штраф за узкий коридор: ${Number(breakdown.chokepointPenalty).toFixed(1)}`}
                              size="small"
                              variant="outlined"
                              style={{ fontWeight: 600, color: "#d97706" }}
                            />
                          )}
                        </div>
                      )}
                    </CandidateDetails>
                  )}
                </CandidateCard>
              );
            })}
          </CandidatesList>
        )}

        {!hasCandidates && hasStockfishStats && (
          <div style={{ textAlign: "center", padding: "16px 0", color: "#64748b" }}>
            <Typography variant="body2" style={{ fontWeight: 600 }}>
              Кандидаты лучевого поиска не представлены. Полная телеметрия движка Stockfish отображена в HUD выше.
            </Typography>
          </div>
        )}
      </Container>
    );
  }
}
