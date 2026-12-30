/**
 * A draft's marks for the panels the reader opens (a stop's, a line's): the side shown and the summary of
 * GET /transform/draft/marks. Null without a draft, and every reader of it then draws nothing of a change.
 */
import React, { createContext, useContext } from "react";

const ChangeMarksContext = createContext(null);

export function ChangeMarksProvider({ value, children }) {
  return <ChangeMarksContext.Provider value={value}>{children}</ChangeMarksContext.Provider>;
}

/** { side: "after" | "before", summary, draftSession, period } or null; `period`, the one a brief's draft delivers alone. */
export const useChangeMarks = () => useContext(ChangeMarksContext);
