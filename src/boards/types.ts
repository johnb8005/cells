export interface Point {
  x: number;
  y: number;
}

export interface BoxData {
  text: string;
  fontSize: number;
  borderColor: string;
  bgColor: string;
  textColor: string;
  borderRadius: number;
  borderWidth: number;
  textAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  bgOpacity?: number; // 0-1
  borderOpacity?: number; // 0-1
}

export interface ArrowData {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  startElementId?: string;
  endElementId?: string;
  color: string;
  strokeWidth: number;
}

export interface DrawingData {
  points: Point[];
  color: string;
  strokeWidth: number;
}

export interface FrameData {
  title: string;
  bgColor: string;
  borderColor: string;
  borderWidth: number;
}

export interface Element {
  id: string;
  board_id: string;
  user_id: string;
  type: "box" | "arrow" | "drawing" | "frame";
  x: number;
  y: number;
  width?: number;
  height?: number;
  z_index: number;
  data: BoxData | ArrowData | DrawingData | FrameData;
  group_id?: string;
  created_at: number;
  updated_at: number;
}

export type Tool = "select" | "box" | "arrow" | "draw" | "text" | "frame";
