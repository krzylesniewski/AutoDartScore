import { lazy, useEffect, useState } from 'react';
import { onUnauthorized } from './api/session';
import { readPairingCode } from './camera/camera-link';
import { LazyScreen } from './components/LazyScreen';
import { Stage } from './components/Stage';
import { writeMatchReturnHref } from './game/match-return';
import { GameScreen } from './screens/GameScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LoginScreen } from './screens/LoginScreen';

// Ekrany spoza gry wczytują się dopiero po wejściu na nie, żeby pierwsze ładowanie było mniejsze.
const StatsScreen = lazy(() => import('./screens/StatsScreen').then((module) => ({ default: module.StatsScreen })));
const HistoryScreen = lazy(() => import('./screens/HistoryScreen').then((module) => ({ default: module.HistoryScreen })));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen').then((module) => ({ default: module.SettingsScreen })));
const TournamentsScreen = lazy(() => import('./screens/TournamentsScreen').then((module) => ({ default: module.TournamentsScreen })));
const TournamentScreen = lazy(() => import('./screens/TournamentScreen').then((module) => ({ default: module.TournamentScreen })));
const TournamentMatchScreen = lazy(() =>
  import('./screens/TournamentMatchScreen').then((module) => ({ default: module.TournamentMatchScreen })),
);
const TournamentTvScreen = lazy(() => import('./screens/TournamentTvScreen').then((module) => ({ default: module.TournamentTvScreen })));
const PublicTournamentScreen = lazy(() =>
  import('./screens/PublicTournamentScreen').then((module) => ({ default: module.PublicTournamentScreen })),
);
const PublicMatchScreen = lazy(() => import('./screens/PublicMatchScreen').then((module) => ({ default: module.PublicMatchScreen })));
const SpectatorScreen = lazy(() => import('./screens/SpectatorScreen').then((module) => ({ default: module.SpectatorScreen })));
const SpectatorMatchScreen = lazy(() =>
  import('./screens/SpectatorMatchScreen').then((module) => ({ default: module.SpectatorMatchScreen })),
);
const CameraScreen = lazy(() => import('./screens/CameraScreen').then((module) => ({ default: module.CameraScreen })));
const CalibrationFileScreen = lazy(() =>
  import('./screens/CalibrationFileScreen').then((module) => ({ default: module.CalibrationFileScreen })),
);

const HOME = '#/';

type Route =
  | { screen: 'home' }
  | { screen: 'new-tournament' }
  | { screen: 'game'; matchId: string }
  | { screen: 'stats'; playerId: string | null }
  | { screen: 'history' }
  | { screen: 'settings' }
  | { screen: 'calibration' }
  | { screen: 'tournaments' }
  | { screen: 'tournament'; tournamentId: string }
  | { screen: 'tournament-match'; tournamentId: string; matchId: string }
  | { screen: 'tournament-tv'; tournamentId: string }
  | { screen: 'public-tournament'; tournamentId: string }
  | { screen: 'public-match'; tournamentId: string; matchId: string }
  | { screen: 'spectator' }
  | { screen: 'spectator-match'; matchId: string }
  | { screen: 'camera'; code: string | null }
  | null;

function parseRoute(hash: string): Route {
  if (hash === '' || hash === '#' || hash === HOME) {
    return { screen: 'home' };
  }
  const game = /^#\/matches\/([^/]+)$/.exec(hash);
  if (game?.[1]) {
    return { screen: 'game', matchId: decodeURIComponent(game[1]) };
  }
  if (hash === '#/history') {
    return { screen: 'history' };
  }
  if (hash === '#/settings') {
    return { screen: 'settings' };
  }
  if (hash === '#/calibration') {
    return { screen: 'calibration' };
  }
  if (hash === '#/stats') {
    return { screen: 'stats', playerId: null };
  }
  const stats = /^#\/stats\/([^/]+)$/.exec(hash);
  if (stats?.[1]) {
    return { screen: 'stats', playerId: decodeURIComponent(stats[1]) };
  }
  if (hash === '#/tournaments') {
    return { screen: 'tournaments' };
  }
  // Przed trasą z identyfikatorem, bo „new” pasuje też do niej.
  if (hash === '#/tournaments/new') {
    return { screen: 'new-tournament' };
  }
  const tournament = /^#\/tournaments\/([^/]+)$/.exec(hash);
  if (tournament?.[1]) {
    return { screen: 'tournament', tournamentId: decodeURIComponent(tournament[1]) };
  }
  const tournamentMatch = /^#\/tournaments\/([^/]+)\/matches\/([^/]+)$/.exec(hash);
  if (tournamentMatch?.[1] && tournamentMatch[2]) {
    return {
      screen: 'tournament-match',
      tournamentId: decodeURIComponent(tournamentMatch[1]),
      matchId: decodeURIComponent(tournamentMatch[2]),
    };
  }
  const tournamentTv = /^#\/tournaments\/([^/]+)\/tv$/.exec(hash);
  if (tournamentTv?.[1]) {
    return { screen: 'tournament-tv', tournamentId: decodeURIComponent(tournamentTv[1]) };
  }
  const publicTournament = /^#\/t\/([^/]+)$/.exec(hash);
  if (publicTournament?.[1]) {
    return { screen: 'public-tournament', tournamentId: decodeURIComponent(publicTournament[1]) };
  }
  const publicMatch = /^#\/t\/([^/]+)\/matches\/([^/]+)$/.exec(hash);
  if (publicMatch?.[1] && publicMatch[2]) {
    return {
      screen: 'public-match',
      tournamentId: decodeURIComponent(publicMatch[1]),
      matchId: decodeURIComponent(publicMatch[2]),
    };
  }
  if (hash === '#/spectator') {
    return { screen: 'spectator' };
  }
  const spectatorMatch = /^#\/spectator\/([^/]+)$/.exec(hash);
  if (spectatorMatch?.[1]) {
    return { screen: 'spectator-match', matchId: decodeURIComponent(spectatorMatch[1]) };
  }
  if (hash === '#/camera' || hash.startsWith('#/camera?')) {
    return { screen: 'camera', code: readPairingCode(hash) };
  }
  return null;
}

// Ekran, na który wraca wyjście z zakończonej gry. null zostawia poprzedni, więc „Rewanż” wraca tam, skąd otwarto pierwszą grę.
function matchReturnHref(route: Route, hash: string): string | null {
  switch (route?.screen) {
    case 'home':
    case 'new-tournament':
      return HOME;
    case 'history':
    case 'stats':
    case 'settings':
    case 'calibration':
    case 'tournaments':
    case 'tournament':
    case 'tournament-match':
    case 'tournament-tv':
    case 'spectator':
    case 'spectator-match':
      return hash;
    case 'game':
    case 'camera':
    case 'public-tournament':
    case 'public-match':
    case undefined:
      return null;
  }
}

export function App() {
  const [hash, setHash] = useState(() => window.location.hash);
  const route = parseRoute(hash);
  const unknown = route === null;
  const returnHref = matchReturnHref(route, hash);
  const [loginRequired, setLoginRequired] = useState(false);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (unknown) {
      window.location.replace(HOME);
    }
  }, [unknown]);

  useEffect(() => {
    if (returnHref !== null) {
      writeMatchReturnHref(returnHref);
    }
  }, [returnHref]);

  useEffect(() => onUnauthorized(() => setLoginRequired(true)), []);

  // Publiczny link działa bez logowania, więc 401 z innego miejsca nie może go zasłonić ekranem logowania.
  if (route?.screen === 'public-tournament') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <PublicTournamentScreen key={route.tournamentId} tournamentId={route.tournamentId} />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'public-match') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <PublicMatchScreen key={`${route.tournamentId}/${route.matchId}`} tournamentId={route.tournamentId} matchId={route.matchId} />
        </LazyScreen>
      </Stage>
    );
  }

  // Tryb kibica jest otwarty jak publiczny link turnieju.
  if (route?.screen === 'spectator') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <SpectatorScreen />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'spectator-match') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <SpectatorMatchScreen key={route.matchId} matchId={route.matchId} />
        </LazyScreen>
      </Stage>
    );
  }

  // Telefon-kamera nie zna hasła aplikacji. Stały klucz, żeby usunięcie kodu z adresu nie montowało ekranu od nowa.
  if (route?.screen === 'camera') {
    return (
      <Stage light="center">
        <LazyScreen key={route.screen}>
          <CameraScreen key="camera" code={route.code} />
        </LazyScreen>
      </Stage>
    );
  }

  // Po zalogowaniu ekran z adresu montuje się od nowa i pobiera dane już z tokenem.
  if (loginRequired) {
    return (
      <Stage light="center">
        <LoginScreen onLoggedIn={() => setLoginRequired(false)} />
      </Stage>
    );
  }

  if (route?.screen === 'game') {
    return (
      <Stage light="game">
        <GameScreen key={route.matchId} matchId={route.matchId} />
      </Stage>
    );
  }
  // Klucz z nazwą ekranu, bo drzewo Stage z LazyScreen ma ten sam kształt na kilku trasach i bez niego błąd wczytania jednego ekranu zostałby na następnym.
  if (route?.screen === 'history') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <HistoryScreen />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'settings') {
    return (
      <Stage light="game">
        <LazyScreen key={route.screen}>
          <SettingsScreen />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'calibration') {
    return (
      <Stage light="game">
        <LazyScreen key={route.screen}>
          <CalibrationFileScreen />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'stats') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <StatsScreen playerId={route.playerId} />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'tournaments') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <TournamentsScreen />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'tournament') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <TournamentScreen key={route.tournamentId} tournamentId={route.tournamentId} />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'tournament-match') {
    return (
      <Stage light="list">
        <LazyScreen key={route.screen}>
          <TournamentMatchScreen key={`${route.tournamentId}/${route.matchId}`} tournamentId={route.tournamentId} matchId={route.matchId} />
        </LazyScreen>
      </Stage>
    );
  }
  if (route?.screen === 'tournament-tv') {
    return (
      <Stage light="game">
        <LazyScreen key={route.screen}>
          <TournamentTvScreen key={route.tournamentId} tournamentId={route.tournamentId} />
        </LazyScreen>
      </Stage>
    );
  }
  // Osobne klucze, żeby przejście między #/ a #/tournaments/new tworzyło kreator od nowa z właściwym typem.
  return (
    <Stage light="game">
      {route?.screen === 'new-tournament' ? <HomeScreen key="new-tournament" initialKind="tournament" /> : <HomeScreen key="home" />}
    </Stage>
  );
}
