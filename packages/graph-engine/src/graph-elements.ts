import type { ImageFocus, TemporalMetadata } from "schema";

export interface GraphNode {
  group: "nodes";
  data: {
    id: string;
    label: string;
    type: string;
    weight: number;
    status?: "active" | "draft";
    image?: string;
    thumbnail?: string;
    imageFocus?: ImageFocus;
    labels?: string[];
    isImportant?: boolean;
    isPast?: boolean;
    isChatEnabled?: boolean;
    date?: TemporalMetadata;
    start_date?: TemporalMetadata;
    end_date?: TemporalMetadata;
    dateLabel?: string;
    textureVariant?: number;
  };
  position?: { x: number; y: number };
  classes?: string;
}

export interface GraphEdge {
  group: "edges";
  data: {
    id: string;
    source: string;
    target: string;
    label?: string;
    connectionType: string;
    strength?: number;
  };
  classes?: string;
}

export type GraphElement = GraphNode | GraphEdge;
