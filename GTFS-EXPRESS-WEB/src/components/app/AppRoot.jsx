/**
 * What stands between the router and the screens: the theme, the contexts, and the operator's console beside the app.
 *
 * MUI's ThemeProvider makes its theme anew each time it is drawn, and all that reads a colour is drawn again with it,
 * a hidden tab included: what reads the address stands below it, never above.
 */
import React, { Suspense, useEffect, useMemo } from "react";
import { ThemeProvider, CssBaseline } from "@mui/material";
import { themeFor } from "../../Theme";
import { useThemeMode, LocalizedThemeDefaults } from "../../contexts/ThemeContext";
import { DetailPanelProvider } from "../../contexts/DetailPanelContext";
import { LanguageProvider } from "../../contexts/LanguageContext";
import { EditModeProvider } from "../../contexts/EditModeContext";
import { AccountProvider } from "../../contexts/AccountContext";
import { DestructiveGuardProvider } from "../../contexts/DestructiveGuardContext";
import { ShortcutsProvider } from "../../contexts/ShortcutsContext";
import GTFSApp from "../GTFSApp";
import { useRoute, documentTitle } from "../../utils/routes";

// Lazy, so the PrimeReact theme CSS it imports stays out of the app's global stylesheet.
const AdminApp = React.lazy(() => import("../admin/AdminApp"));

const AdminTitle = () => {
  useEffect(() => {
    document.title = documentTitle("Admin");
  }, []);
  return null;
};

const App = React.memo(function App() {
  return (
    <LanguageProvider>
      <LocalizedThemeDefaults>
        <ShortcutsProvider>
          <AccountProvider>
            <EditModeProvider>
              <DestructiveGuardProvider>
                <DetailPanelProvider>
                  <GTFSApp />
                </DetailPanelProvider>
              </DestructiveGuardProvider>
            </EditModeProvider>
          </AccountProvider>
        </ShortcutsProvider>
      </LocalizedThemeDefaults>
    </LanguageProvider>
  );
});

function Screens() {
  const route = useRoute();
  // The operator's console skips the app's shell: it needs no feed and none of the edit-mode or session contexts.
  if (route.name !== "admin") return <App />;
  return (
    <>
      <AdminTitle />
      <Suspense fallback={null}>
        <AdminApp params={route.params} />
      </Suspense>
    </>
  );
}

export default function AppRoot() {
  const { mode, reducedMotion } = useThemeMode();
  const theme = useMemo(() => themeFor(mode, { reducedMotion }), [mode, reducedMotion]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Screens />
    </ThemeProvider>
  );
}
