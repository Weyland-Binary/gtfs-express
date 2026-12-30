/**
 * The reader's tabs shown to everyone, in their order, with their icon: the header draws them, and the opening
 * animation's outline of the reader those every network has. A tab `asked` is offered only where the server says it
 * has something to read of the network in hand (utils/demandAvailability).
 */
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import RouteOutlinedIcon from "@mui/icons-material/RouteOutlined";
import EditLocationAltIcon from "@mui/icons-material/EditLocationAlt";
import PrintOutlinedIcon from "@mui/icons-material/PrintOutlined";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";

export const READER_TABS = Object.freeze([
  { slug: "apercu", testid: "tab-home", label: "explorer.overview", Icon: DashboardOutlinedIcon },
  { slug: "horaires", testid: "tab-schedules", label: "header.tabSchedules", Icon: RouteOutlinedIcon },
  { slug: "traces", testid: "tab-shape-studio", label: "explorer.shapes", Icon: EditLocationAltIcon },
  { slug: "fiches", testid: "tab-sheets", label: "header.tabSheets", Icon: PrintOutlinedIcon },
  { slug: "offre", testid: "tab-offer", label: "header.tabOffer", Icon: InsightsOutlinedIcon },
  { slug: "demande", testid: "tab-demand", label: "header.tabDemand", Icon: GroupsOutlinedIcon, asked: true },
]);
