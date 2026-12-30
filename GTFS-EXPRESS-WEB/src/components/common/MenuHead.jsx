/** What heads a menu above its items: a menu opens on its first item, so the arrows answer at once, never on its head. */
import React from "react";
import { Box } from "@mui/material";

const MenuHead = (props) => <Box component="li" role="presentation" {...props} />;
// MUI hands the focus to the first child that does not carry this.
MenuHead.muiSkipListHighlight = true;

export default MenuHead;
