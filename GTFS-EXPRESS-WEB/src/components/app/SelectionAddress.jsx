/**
 * The address of a network's page carries the reader's selection, so a link shows what one sees; it is written again
 * when something else wrote the address (a panel opened). A component of its own, which draws nothing: the address
 * changes at every line chosen, and only this is drawn again for it.
 */
import { memo, useEffect } from "react";
import { history, locationOf, useLocation } from "../../utils/routes";
import { searchWithSelection } from "../../utils/readerSelection";

// The pages whose address carries it: a network's, a project's reader.
const SELECTION_PATH = /^\/r\/[^/]+\/|\/voir\//;

/** `agencies`: how many the network has; the address names one only among several. */
function SelectionAddress({ agencies, agencyId, routeId, directionId, date }) {
  const address = useLocation();
  useEffect(() => {
    // As it stands now, not as it was drawn: a tab clicked in between has moved it, and must not be taken back.
    const { pathname, search, hash } = locationOf(history.getSnapshot());
    if (!agencies || !routeId || !SELECTION_PATH.test(pathname)) return;
    const next = searchWithSelection(search, { agencyId, routeId, directionId, date }, { withAgency: agencies > 1 });
    if (next !== search) history.replace(`${pathname}${next}${hash}`);
  }, [agencies, agencyId, routeId, directionId, date, address]);
  return null;
}

export default memo(SelectionAddress);
