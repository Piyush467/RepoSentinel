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

  let borderClass = "border-slate-700/80 bg-[#0c121d]";
  if (isSelected) {
    borderClass = "border-emerald-400 bg-emerald-950/30 ring-1 ring-emerald-400/50";
  } else if (module.inCycle) {
    borderClass = "border-red-500/70 bg-red-950/20";
  } else if (isConnected) {
    borderClass = "border-cyan-400/70 bg-cyan-950/25";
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
        className="!h-2 !w-2 !border-slate-600 !bg-cyan-400"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-semibold text-slate-100" title={module.relativePath}>
          {fileName}
        </span>
        <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
          {module.language}
        </span>
      </div>
      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400" title={dirName}>
        {dirName}
      </div>
      <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
        <span>in:{module.incomingCount}</span>
        <span>out:{module.outgoingCount}</span>
        <span>sym:{module.symbolCount}</span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-slate-600 !bg-emerald-400"
      />
    </div>
  );
}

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

      let stroke = "#334155";
      let strokeWidth = 1.5;
      let opacity = hasFocus ? 0.2 : 0.75;

      if (isOut) {
        stroke = "#10b981";
        strokeWidth = 2.2;
        opacity = 1;
      } else if (isIn) {
        stroke = "#22d3ee";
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
  }, [graph, normalizedSearch, selectedFileId]);

  return (
    <div className="h-[520px] w-full overflow-hidden rounded-lg border border-border bg-[#060a11]">
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.2}
        maxZoom={1.75}
        className="dark"
        onNodeClick={(_event, node) => {
          onSelectFile(node.id);
        }}
      >
        <Background color="#1e293b" gap={20} size={1} />
        <Controls />
        <MiniMap
          nodeColor={(node) => {
            const data = node.data as ModuleNodeData | undefined;
            if (data?.isSelected) return "#10b981";
            if (data?.module?.inCycle) return "#ef4444";
            return "#334155";
          }}
          maskColor="rgba(6, 10, 17, 0.75)"
        />
      </ReactFlow>
    </div>
  );
}
