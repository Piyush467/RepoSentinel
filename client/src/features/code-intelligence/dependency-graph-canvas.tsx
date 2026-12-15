"use client";

import * as React from "react";
import type { DependencyGraphData, DependencyGraphNode } from "@reposentinel/shared";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useIsDarkTheme } from "@/lib/theme";
import "@xyflow/react/dist/style.css";

interface ModuleNodeData extends Record<string, unknown> {
  module: DependencyGraphNode;
  isSelected: boolean;
  isConnected: boolean;
  isDimmed: boolean;
}

type ModuleFlowNode = Node<ModuleNodeData, "moduleNode">;

function ModuleNodeCard({ data }: NodeProps<ModuleFlowNode>) {
  const { module, isSelected, isConnected, isDimmed } = data;
  const parts = module.relativePath.split("/");
  const fileName = parts[parts.length - 1] ?? module.relativePath;
  const dirName = parts.slice(0, -1).join("/") || ".";

  let borderClass = "border-border-strong bg-subtle";
  if (isSelected) {
    borderClass = "border-success/30 bg-success/5 ring-1 ring-primary/40";
  } else if (module.inCycle) {
    borderClass = "border-danger/30 bg-danger/5";
  } else if (isConnected) {
    borderClass = "border-primary/30 bg-primary/5";
  }

  return (
    <div
      className={`w-[220px] rounded-md border px-3 py-2 text-left shadow-md transition-opacity ${borderClass} ${
        isDimmed ? "opacity-35" : "opacity-100"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-border-strong !bg-primary"
      />
      <div className="flex items-center justify-between gap-2">
        <span
          className="truncate text-xs font-semibold text-foreground"
          title={module.relativePath}
        >
          {fileName}
        </span>
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-primary">
          {module.language}
        </span>
      </div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground" title={dirName}>
        {dirName}
      </div>
      <div className="mt-1.5 flex items-center justify-between font-mono text-xs text-muted-foreground">
        <span>in:{module.incomingCount}</span>
        <span>out:{module.outgoingCount}</span>
        <span>sym:{module.symbolCount}</span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-border-strong !bg-primary"
      />
    </div>
  );
}

const GRAPH_COLORS = {
  light: { edge: "#cfd3dc", grid: "#e3e5ea", out: "#2536d4", in: "#b84a0b", cycle: "#bb1f34" },
  dark: { edge: "#3a4152", grid: "#272c39", out: "#8c98ff", in: "#ff9a5c", cycle: "#ff7b8b" },
} as const;

const nodeTypes = {
  moduleNode: ModuleNodeCard,
};

function computeLayeredPositions(
  graph: DependencyGraphData,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();

  // Assign columns based on structural role: entry/consumers (low incoming) -> hubs -> core leaves (high incoming, low outgoing)
  const columns = new Map<number, DependencyGraphNode[]>();
  for (const node of graph.nodes) {
    let col = 1;
    if (node.incomingCount === 0 && node.outgoingCount === 0) {
      col = 3;
    } else if (node.incomingCount === 0 && node.outgoingCount > 0) {
      col = 0;
    } else if (node.outgoingCount === 0 && node.incomingCount > 0) {
      col = 2;
    } else if (node.outgoingCount > node.incomingCount) {
      col = 0;
    } else if (node.incomingCount > node.outgoingCount) {
      col = 2;
    }
    const bucket = columns.get(col) ?? [];
    bucket.push(node);
    columns.set(col, bucket);
  }

  for (const [colIndex, bucket] of columns.entries()) {
    bucket.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    bucket.forEach((node, rowIndex) => {
      positions.set(node.fileId, {
        x: colIndex * 300,
        y: rowIndex * 115,
      });
    });
  }

  return positions;
}

interface DependencyGraphCanvasProps {
  graph: DependencyGraphData;
  selectedFileId: string | null;
  searchQuery: string;
  onSelectFile: (fileId: string) => void;
}

export function DependencyGraphCanvas({
  graph,
  selectedFileId,
  searchQuery,
  onSelectFile,
}: DependencyGraphCanvasProps) {
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const mode = useIsDarkTheme() ? "dark" : "light";
  const colors = GRAPH_COLORS[mode];

  const { flowNodes, flowEdges } = React.useMemo(() => {
    const positions = computeLayeredPositions(graph);
    const connectedIds = new Set<string>();
    const outgoingEdgeIds = new Set<string>();
    const incomingEdgeIds = new Set<string>();

    if (selectedFileId) {
      connectedIds.add(selectedFileId);
      for (const edge of graph.edges) {
        if (edge.sourceFileId === selectedFileId) {
          connectedIds.add(edge.targetFileId);
          outgoingEdgeIds.add(edge.id);
        }
        if (edge.targetFileId === selectedFileId) {
          connectedIds.add(edge.sourceFileId);
          incomingEdgeIds.add(edge.id);
        }
      }
    }

    const nodes: ModuleFlowNode[] = graph.nodes.map((mod) => {
      const matchesSearch =
        normalizedSearch === "" || mod.relativePath.toLowerCase().includes(normalizedSearch);
      const isSelected = mod.fileId === selectedFileId;
      const isConnected = Boolean(selectedFileId && connectedIds.has(mod.fileId));
      const isDimmed =
        (normalizedSearch !== "" && !matchesSearch) ||
        (Boolean(selectedFileId) && !isSelected && !isConnected);

      return {
        id: mod.fileId,
        type: "moduleNode",
        position: positions.get(mod.fileId) ?? { x: 0, y: 0 },
        data: {
          module: mod,
          isSelected,
          isConnected,
          isDimmed,
        },
      };
    });

    const edges: Edge[] = graph.edges.map((edge) => {
      const isOut = outgoingEdgeIds.has(edge.id);
      const isIn = incomingEdgeIds.has(edge.id);
      const hasFocus = Boolean(selectedFileId);

      let stroke: string = colors.edge;
      let strokeWidth = 1.5;
      let opacity = hasFocus ? 0.2 : 0.75;

      if (isOut) {
        stroke = colors.out;
        strokeWidth = 2.2;
        opacity = 1;
      } else if (isIn) {
        stroke = colors.in;
        strokeWidth = 2.2;
        opacity = 1;
      }

      return {
        id: edge.id,
        source: edge.sourceFileId,
        target: edge.targetFileId,
        animated: isOut || isIn,
        style: { stroke, strokeWidth, opacity },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 16,
          height: 16,
        },
      };
    });

    return { flowNodes: nodes, flowEdges: edges };
  }, [graph, normalizedSearch, selectedFileId, colors]);

  return (
    <div className="h-[520px] w-full overflow-hidden rounded-lg border border-border bg-subtle">
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.2}
        maxZoom={1.75}
        forceColorMode={mode}
        onNodeClick={(_event, node) => {
          onSelectFile(node.id);
        }}
      >
        <Background color={colors.grid} gap={20} size={1} />
        <Controls />
        <MiniMap
          nodeColor={(node) => {
            const data = node.data as ModuleNodeData | undefined;
            if (data?.isSelected) return colors.out;
            if (data?.module?.inCycle) return colors.cycle;
            return colors.edge;
          }}
          maskColor={mode === "dark" ? "rgba(0, 0, 0, 0.6)" : "rgba(238, 240, 243, 0.7)"}
        />
      </ReactFlow>
    </div>
  );
}
