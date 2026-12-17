import { app } from "@electron/remote";
import { BrowserRouter, HashRouter, Route, Routes } from "react-router";
import { CarouselWindow, HomeWindow, MusicPlayerWindow, ShotsWindow, Views } from "medior/views";

export const App = () => {
  const isShotsMode = !app.isPackaged && !!process.env.SHOTS;

  const routes = (
    <Routes>
      <Route path="/" element={<HomeWindow />} />

      <Route path="/carousel" element={<CarouselWindow />} />

      <Route path="/music-player" element={<MusicPlayerWindow />} />

      {isShotsMode && <Route path="/shots" element={<ShotsWindow />} />}
    </Routes>
  );

  return (
    <Views.AppWrapper>
      {isShotsMode && <Views.ShotRequests />}

      {app.isPackaged || !!process.env.BUILD_DEV ? (
        <HashRouter>{routes}</HashRouter>
      ) : (
        <BrowserRouter>{routes}</BrowserRouter>
      )}
    </Views.AppWrapper>
  );
};
