// Who else is in the open workbook and where: their selection, drawn on
// the grid in their colour, and their names next to the Cloud button.
import { LivePresence } from "@desk/zk/livePresence";
import type { CellRange } from "../engine/types";

/** Where someone is: a tab (by name) and their selection on it. */
export interface CellsWhere {
  sheet: string;
  range: CellRange;
}

/** What each browser tells the others about itself (a live "signal"). */
export interface PresenceSignal extends CellsWhere {
  name: string;
  /** Answer with your own presence (sent by someone who just arrived). */
  hello?: boolean;
}

export const presence = new LivePresence<CellsWhere>();
