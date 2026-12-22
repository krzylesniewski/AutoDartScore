import {
  ApiError,
  Camera,
  CameraActiveMatch,
  CameraCalibration,
  CAMERA_PHOTO_EXPORT_HEADER,
  CameraPhoto,
  CameraPhotoExport,
  CameraPhotoExportDeletion,
  CameraPhotoSummary,
  CameraPairingCode,
  FinishingDoubles,
  FrequentHitsResponse,
  HeadToHead,
  LoginResponse,
  MatchLegs,
  MatchListItem,
  MatchSnapshot,
  MatchSummary,
  PairCameraResponse,
  Player,
  PlayerDailyStats,
  PlayerForm,
  PlayerStats,
  PublicTournamentMatch,
  PublicTournamentStats,
  PublicTournamentView,
  SpectatorList,
  SpectatorMatch,
  RestMissResult,
  ReviewResult,
  STALE_STATE,
  StaleStateError,
  StatsOverall,
  StartFixtureResult,
  StatsRankings,
  ThrowResult,
  TournamentListItem,
  TournamentStats,
  TournamentView,
  UndoResult,
} from '@autoscore/schema';
import type {
  AbandonMatchRequest,
  CheckoutAttemptRequest,
  CommandRequest,
  CreateMatchRequest,
  CreatePlayerRequest,
  CorrectResultRequest,
  CreateTournamentRequest,
  FinisherAttemptRequest,
  FinisherOrderRequest,
  FinisherTarget,
  Hit,
  HitEvent,
  ListPlayersQuery,
  LoginRequest,
  MatchListQuery,
  PairCameraRequest,
  RestMissRequest,
  SharingRequest,
  SniperDartRequest,
  SniperOrderRequest,
  SniperTarget,
  StatsFilter,
  StatsPeriod,
  TournamentListQuery,
  UpdateCameraRequest,
  UpdatePlayerRequest,
  UploadCameraPhotoRequest,
  VerifyThrowRequest,
  WithdrawPlayerRequest,
} from '@autoscore/schema';
import { resolveApiBase } from './api-url';
import { handleUnauthorized, readToken } from './session';

// Domyślnie /api przez proxy Vite, więc front i API mają jeden adres.
// VITE_API_URL wskazuje osobny serwer API.
export const API_BASE = resolveApiBase(import.meta.env.VITE_API_URL);

// Zawieszone żądanie nie może trzymać ekranu gry w stanie zajętości bez końca.
export const REQUEST_TIMEOUT_MS = 8000;

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

// Serwer odrzucił komendę z nieaktualnym expectedSeq i niczego nie zapisał. state to jego bieżący stan meczu.
export class StaleStateRequestError extends ApiRequestError {
  readonly state: MatchSnapshot;

  constructor(message: string, state: MatchSnapshot) {
    super(409, STALE_STATE, message);
    this.name = 'StaleStateRequestError';
    this.state = state;
  }
}

interface Parser<T> {
  parse(value: unknown): T;
}

function withToken(init: RequestInit, token: string): RequestInit {
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token}`);
  return { ...init, headers };
}

async function send<T>(path: string, schema: Parser<T>, init: RequestInit, onUnauthorized: () => void): Promise<T> {
  // Przekroczenie czasu nie jest ApiRequestError, więc wywołujący traktują je jak błąd sieci.
  const response = await fetch(`${API_BASE}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 409) {
      const stale = StaleStateError.safeParse(body);
      if (stale.success) {
        throw new StaleStateRequestError(stale.data.message, stale.data.state);
      }
    }
    const error = ApiError.safeParse(body);
    if (error.success) {
      if (response.status === 401 && error.data.error === 'unauthorized') {
        onUnauthorized();
      }
      throw new ApiRequestError(response.status, error.data.error, error.data.message);
    }
    throw new ApiRequestError(response.status, 'http_error', `HTTP ${response.status}`);
  }
  return schema.parse(body);
}

async function request<T>(path: string, schema: Parser<T>, init: RequestInit = {}): Promise<T> {
  const sentToken = readToken();
  return send(path, schema, sentToken === null ? init : withToken(init, sentToken), () => handleUnauthorized(sentToken));
}

// Publiczny link działa bez logowania: żądanie idzie bez tokenu, a odpowiedź 401 nie otwiera ekranu logowania.
function publicRequest<T>(path: string, schema: Parser<T>): Promise<T> {
  return send(path, schema, {}, () => undefined);
}

function postJson(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

// Bez expectedSeq idzie samo POST bez body, tak jak z ekranów list meczów, które nie znają eventSeq.
function postCommand(expectedSeq: number | undefined): RequestInit {
  if (expectedSeq === undefined) {
    return { method: 'POST' };
  }
  const body: CommandRequest = { expectedSeq };
  return postJson(body);
}

function withExpectedSeq(expectedSeq: number | undefined): CommandRequest {
  return expectedSeq === undefined ? {} : { expectedSeq };
}

// Tylko podane klucze, bez pustego "?", gdy nie ma żadnego.
function withQuery(path: string, query: Readonly<Record<string, string | undefined>>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, value);
    }
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

export function login(body: LoginRequest): Promise<LoginResponse> {
  return request('/auth/login', LoginResponse, postJson(body));
}

export function listPlayers(query: ListPlayersQuery = {}): Promise<Player[]> {
  return request(withQuery('/players', query), Player.array());
}

export function updatePlayer(id: string, body: UpdatePlayerRequest): Promise<Player> {
  return request(`/players/${encodeURIComponent(id)}`, Player, { ...postJson(body), method: 'PATCH' });
}

export function createPlayer(body: CreatePlayerRequest): Promise<Player> {
  return request('/players', Player, postJson(body));
}

export function createMatch(body: CreateMatchRequest): Promise<MatchSnapshot> {
  return request('/matches', MatchSnapshot, postJson(body));
}

export function listMatches(query: MatchListQuery = {}): Promise<MatchListItem[]> {
  return request(withQuery('/matches', query), MatchListItem.array());
}

export function getMatch(id: string): Promise<MatchSnapshot> {
  return request(`/matches/${encodeURIComponent(id)}`, MatchSnapshot);
}

export function createTournament(body: CreateTournamentRequest): Promise<TournamentView> {
  return request('/tournaments', TournamentView, postJson(body));
}

export function listTournaments(query: TournamentListQuery = {}): Promise<TournamentListItem[]> {
  return request(withQuery('/tournaments', query), TournamentListItem.array());
}

export function getTournament(id: string): Promise<TournamentView> {
  return request(`/tournaments/${encodeURIComponent(id)}`, TournamentView);
}

export function getTournamentStats(id: string): Promise<TournamentStats> {
  return request(`/tournaments/${encodeURIComponent(id)}/stats`, TournamentStats);
}

export function startFixture(tournamentId: string, fixtureId: string, expectedSeq?: number): Promise<StartFixtureResult> {
  return request(
    `/tournaments/${encodeURIComponent(tournamentId)}/fixtures/${encodeURIComponent(fixtureId)}/start`,
    StartFixtureResult,
    postCommand(expectedSeq),
  );
}

export function redrawTournament(tournamentId: string, expectedSeq?: number): Promise<TournamentView> {
  return request(`/tournaments/${encodeURIComponent(tournamentId)}/draw`, TournamentView, postCommand(expectedSeq));
}

export function withdrawPlayer(tournamentId: string, playerId: string, expectedSeq?: number): Promise<TournamentView> {
  const body: WithdrawPlayerRequest = { playerId, ...withExpectedSeq(expectedSeq) };
  return request(`/tournaments/${encodeURIComponent(tournamentId)}/withdrawals`, TournamentView, postJson(body));
}

// Legi w kolejności slotów meczu.
export function correctResult(
  tournamentId: string,
  fixtureId: string,
  legs: readonly [number, number],
  expectedSeq?: number,
): Promise<TournamentView> {
  const body: CorrectResultRequest = { legs: [legs[0], legs[1]], ...withExpectedSeq(expectedSeq) };
  return request(
    `/tournaments/${encodeURIComponent(tournamentId)}/fixtures/${encodeURIComponent(fixtureId)}/result`,
    TournamentView,
    postJson(body),
  );
}

export function setTournamentSharing(tournamentId: string, sharing: boolean, expectedSeq?: number): Promise<TournamentView> {
  const body: SharingRequest = { sharing, ...withExpectedSeq(expectedSeq) };
  return request(`/tournaments/${encodeURIComponent(tournamentId)}/sharing`, TournamentView, postJson(body));
}

export function getPublicTournament(id: string): Promise<PublicTournamentView> {
  return publicRequest(`/public/tournaments/${encodeURIComponent(id)}`, PublicTournamentView);
}

export function getPublicTournamentStats(id: string): Promise<PublicTournamentStats> {
  return publicRequest(`/public/tournaments/${encodeURIComponent(id)}/stats`, PublicTournamentStats);
}

export function getPublicTournamentMatch(id: string, matchId: string): Promise<PublicTournamentMatch> {
  return publicRequest(`/public/tournaments/${encodeURIComponent(id)}/matches/${encodeURIComponent(matchId)}`, PublicTournamentMatch);
}

// Tryb kibica: gry w trakcie, bez logowania.
export function getSpectatorList(): Promise<SpectatorList> {
  return publicRequest('/public/live', SpectatorList);
}

export function getSpectatorMatch(matchId: string): Promise<SpectatorMatch> {
  return publicRequest(`/public/live/${encodeURIComponent(matchId)}`, SpectatorMatch);
}

export function archiveTournament(tournamentId: string, expectedSeq?: number): Promise<TournamentView> {
  return request(`/tournaments/${encodeURIComponent(tournamentId)}/archive`, TournamentView, postCommand(expectedSeq));
}

export function postThrow(matchId: string, hit: HitEvent): Promise<ThrowResult> {
  return request(`/matches/${encodeURIComponent(matchId)}/throws`, ThrowResult, postJson(hit));
}

export function postRestMiss(matchId: string, body: RestMissRequest): Promise<RestMissResult> {
  return request(`/matches/${encodeURIComponent(matchId)}/rest-miss`, RestMissResult, postJson(body));
}

export function undo(matchId: string, expectedSeq?: number): Promise<UndoResult> {
  return request(`/matches/${encodeURIComponent(matchId)}/undo`, UndoResult, postCommand(expectedSeq));
}

function throwPath(matchId: string, throwId: string, action: 'flag' | 'verify' | 'photo'): string {
  return `/matches/${encodeURIComponent(matchId)}/throws/${encodeURIComponent(throwId)}/${action}`;
}

// Bez expectedSeq: id wskazuje dokładnie jedną rzutkę, a wyścigi serwer odrzuca własnymi kodami 409.
// Trafienie z kamery, które przyjdzie w międzyczasie, nie może unieważnić wyboru gracza.
export function flagThrow(matchId: string, throwId: string): Promise<ReviewResult> {
  return request(throwPath(matchId, throwId, 'flag'), ReviewResult, postCommand(undefined));
}

export function verifyThrow(matchId: string, throwId: string, hit: Hit): Promise<ReviewResult> {
  const body: VerifyThrowRequest = { segment: hit.segment, multiplier: hit.multiplier };
  return request(throwPath(matchId, throwId, 'verify'), ReviewResult, postJson(body));
}

export function getPlayerStats(playerId: string, filter: StatsFilter, period: StatsPeriod): Promise<PlayerStats> {
  return request(withQuery(`/players/${encodeURIComponent(playerId)}/stats`, { type: filter, period }), PlayerStats);
}

export function getHeadToHead(playerId: string, opponentId: string, period: StatsPeriod): Promise<HeadToHead> {
  return request(
    withQuery(`/players/${encodeURIComponent(playerId)}/head-to-head/${encodeURIComponent(opponentId)}`, { period }),
    HeadToHead,
  );
}

export function getPlayerForm(playerId: string, filter: StatsFilter): Promise<PlayerForm> {
  return request(withQuery(`/players/${encodeURIComponent(playerId)}/form`, { type: filter }), PlayerForm);
}

export function getPlayerDaily(playerId: string, filter: StatsFilter): Promise<PlayerDailyStats> {
  return request(withQuery(`/players/${encodeURIComponent(playerId)}/daily`, { type: filter }), PlayerDailyStats);
}

export function getFrequentHits(playerId: string): Promise<FrequentHitsResponse> {
  return request(`/players/${encodeURIComponent(playerId)}/frequent-hits`, FrequentHitsResponse);
}

export function getRankings(filter: StatsFilter, period: StatsPeriod): Promise<StatsRankings> {
  return request(withQuery('/stats/rankings', { type: filter, period }), StatsRankings);
}

// Bez playerId double wszystkich zapisanych graczy.
export function getFinishingDoubles(filter: StatsFilter, period: StatsPeriod, playerId?: string): Promise<FinishingDoubles> {
  return request(withQuery('/stats/finishing-doubles', { type: filter, period, playerId }), FinishingDoubles);
}

export function getOverall(period: StatsPeriod): Promise<StatsOverall> {
  return request(withQuery('/stats/overall', { period }), StatsOverall);
}

export function getMatchSummary(matchId: string): Promise<MatchSummary> {
  return request(`/matches/${encodeURIComponent(matchId)}/summary`, MatchSummary);
}

export function getMatchLegs(matchId: string): Promise<MatchLegs> {
  return request(`/matches/${encodeURIComponent(matchId)}/legs`, MatchLegs);
}

// Pusty powód (same spacje) nie idzie do serwera.
export function abandonMatch(id: string, playerId: string, reason: string | null, expectedSeq?: number): Promise<MatchSnapshot> {
  const trimmed = reason?.trim();
  const body: AbandonMatchRequest = { playerId, ...(trimmed ? { reason: trimmed } : {}), ...withExpectedSeq(expectedSeq) };
  return request(`/matches/${encodeURIComponent(id)}/abandon`, MatchSnapshot, postJson(body));
}

export function resumeMatch(id: string, expectedSeq?: number): Promise<MatchSnapshot> {
  return request(`/matches/${encodeURIComponent(id)}/resume`, MatchSnapshot, postCommand(expectedSeq));
}

export function endPractice(id: string, expectedSeq?: number): Promise<MatchSnapshot> {
  return request(`/matches/${encodeURIComponent(id)}/end`, MatchSnapshot, postCommand(expectedSeq));
}

// tripleMiss idzie w body tylko jako true, bo schemat odrzuca false.
export function postCheckoutAttempt(matchId: string, success: boolean, tripleMiss: boolean, expectedSeq?: number): Promise<MatchSnapshot> {
  const body: CheckoutAttemptRequest = { success, ...(tripleMiss ? { tripleMiss: true } : {}), ...withExpectedSeq(expectedSeq) };
  return request(`/matches/${encodeURIComponent(matchId)}/checkout-attempts`, MatchSnapshot, postJson(body));
}

export function postCheckoutSkip(matchId: string, expectedSeq?: number): Promise<MatchSnapshot> {
  return request(`/matches/${encodeURIComponent(matchId)}/checkout-skips`, MatchSnapshot, postCommand(expectedSeq));
}

export function postSniperDart(matchId: string, hit: boolean, tripleMiss: boolean, expectedSeq?: number): Promise<MatchSnapshot> {
  const body: SniperDartRequest = { hit, ...(tripleMiss ? { tripleMiss: true } : {}), ...withExpectedSeq(expectedSeq) };
  return request(`/matches/${encodeURIComponent(matchId)}/sniper/darts`, MatchSnapshot, postJson(body));
}

export function postSniperOrder(
  matchId: string,
  order: { playerIds: readonly string[] } | { targets: readonly SniperTarget[] },
  expectedSeq?: number,
): Promise<MatchSnapshot> {
  const body: SniperOrderRequest =
    'playerIds' in order
      ? { playerIds: [...order.playerIds], ...withExpectedSeq(expectedSeq) }
      : { targets: [...order.targets], ...withExpectedSeq(expectedSeq) };
  return request(`/matches/${encodeURIComponent(matchId)}/sniper/order`, MatchSnapshot, postJson(body));
}

export function postSniperSkip(matchId: string, expectedSeq?: number): Promise<MatchSnapshot> {
  return request(`/matches/${encodeURIComponent(matchId)}/sniper/skip`, MatchSnapshot, postCommand(expectedSeq));
}

export function postFinisherAttempt(matchId: string, success: boolean, expectedSeq?: number): Promise<MatchSnapshot> {
  const body: FinisherAttemptRequest = { success, ...withExpectedSeq(expectedSeq) };
  return request(`/matches/${encodeURIComponent(matchId)}/finisher/attempts`, MatchSnapshot, postJson(body));
}

export function postFinisherOrder(
  matchId: string,
  order: { playerIds: readonly string[] } | { targets: readonly FinisherTarget[] },
  expectedSeq?: number,
): Promise<MatchSnapshot> {
  const body: FinisherOrderRequest =
    'playerIds' in order
      ? { playerIds: [...order.playerIds], ...withExpectedSeq(expectedSeq) }
      : { targets: [...order.targets], ...withExpectedSeq(expectedSeq) };
  return request(`/matches/${encodeURIComponent(matchId)}/finisher/order`, MatchSnapshot, postJson(body));
}

export function postFinisherSkip(matchId: string, expectedSeq?: number): Promise<MatchSnapshot> {
  return request(`/matches/${encodeURIComponent(matchId)}/finisher/skip`, MatchSnapshot, postCommand(expectedSeq));
}

// DELETE odpowiada 204 bez treści, a send() zamienia pustą treść na null.
const NO_CONTENT: Parser<void> = { parse: () => undefined };

export function requestPairingCode(): Promise<CameraPairingCode> {
  return request('/cameras/pairing', CameraPairingCode, { method: 'POST' });
}

export function listCameras(): Promise<Camera[]> {
  return request('/cameras', Camera.array());
}

export function disconnectCamera(cameraId: string): Promise<void> {
  return request(`/cameras/${encodeURIComponent(cameraId)}`, NO_CONTENT, { method: 'DELETE' });
}

export function updateCamera(cameraId: string, body: UpdateCameraRequest): Promise<Camera> {
  const init: RequestInit = { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  return request(`/cameras/${encodeURIComponent(cameraId)}`, Camera, init);
}

// Telefon nie zna hasła aplikacji, więc parowanie idzie bez tokenu, a 401 nie otwiera ekranu logowania.
export function pairCamera(body: PairCameraRequest): Promise<PairCameraResponse> {
  return send('/cameras/pair', PairCameraResponse, postJson(body), () => undefined);
}

// 401 z tokenem kamery znaczy odłączony telefon. Nie może skasować tokenu aplikacji ani otworzyć ekranu logowania.
export function getOwnCamera(token: string): Promise<Camera> {
  return send('/cameras/me', Camera, withToken({}, token), () => undefined);
}

// null, gdy telefon nie ma jeszcze zapisanej kalibracji.
export async function getCameraCalibration(cameraId: string, token: string): Promise<CameraCalibration | null> {
  try {
    return await send(`/cameras/${encodeURIComponent(cameraId)}/calibration`, CameraCalibration, withToken({}, token), () => undefined);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function saveCameraCalibration(cameraId: string, calibration: CameraCalibration, token: string): Promise<CameraCalibration> {
  const init: RequestInit = { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calibration) };
  return send(`/cameras/${encodeURIComponent(cameraId)}/calibration`, CameraCalibration, withToken(init, token), () => undefined);
}

export function getCameraActiveMatch(cameraId: string, token: string): Promise<CameraActiveMatch> {
  return send(`/cameras/${encodeURIComponent(cameraId)}/active-match`, CameraActiveMatch, withToken({}, token), () => undefined);
}

export function uploadCameraPhoto(cameraId: string, body: UploadCameraPhotoRequest, token: string): Promise<CameraPhoto> {
  return send(`/cameras/${encodeURIComponent(cameraId)}/photos`, CameraPhoto, withToken(postJson(body), token), () => undefined);
}

// Serwer wpuszcza token kamery tylko do aktywnej gry tej kamery. Każda inna gra daje 403 camera_forbidden.
export function getMatchAsCamera(matchId: string, token: string): Promise<MatchSnapshot> {
  return send(`/matches/${encodeURIComponent(matchId)}`, MatchSnapshot, withToken({}, token), () => undefined);
}

export function verifyThrowAsCamera(matchId: string, throwId: string, hit: Hit, token: string): Promise<ReviewResult> {
  const body: VerifyThrowRequest = { segment: hit.segment, multiplier: hit.multiplier };
  return send(throwPath(matchId, throwId, 'verify'), ReviewResult, withToken(postJson(body), token), () => undefined);
}

// Serwer przyjmuje od tokenu kamery tylko trafienia do jej aktywnej gry, z jej własnym źródłem i przy włączonym przełączniku.
export function postThrowAsCamera(matchId: string, hit: HitEvent, token: string): Promise<ThrowResult> {
  return send(`/matches/${encodeURIComponent(matchId)}/throws`, ThrowResult, withToken(postJson(hit), token), () => undefined);
}

async function sendBlob(path: string, init: RequestInit, onUnauthorized: () => void): Promise<Blob> {
  const response = await fetch(`${API_BASE}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    const error = ApiError.safeParse(await response.json().catch(() => null));
    if (!error.success) {
      throw new ApiRequestError(response.status, 'http_error', `HTTP ${response.status}`);
    }
    if (response.status === 401 && error.data.error === 'unauthorized') {
      onUnauthorized();
    }
    throw new ApiRequestError(response.status, error.data.error, error.data.message);
  }
  return response.blob();
}

// JPEG wycinka tarczy z lotką. 404, dopóki zdjęcie nie dotrze na serwer.
export function getThrowPhoto(matchId: string, throwId: string): Promise<Blob> {
  const sentToken = readToken();
  return sendBlob(throwPath(matchId, throwId, 'photo'), sentToken === null ? {} : withToken({}, sentToken), () =>
    handleUnauthorized(sentToken),
  );
}

export function getThrowPhotoAsCamera(matchId: string, throwId: string, token: string): Promise<Blob> {
  return sendBlob(throwPath(matchId, throwId, 'photo'), withToken({}, token), () => undefined);
}

export function getCameraPhotoSummary(cameraId: string): Promise<CameraPhotoSummary> {
  return request(`/cameras/${encodeURIComponent(cameraId)}/photos`, CameraPhotoSummary);
}

// Duży ZIP pobiera się dłużej niż REQUEST_TIMEOUT_MS, więc ten jeden plik ma własny limit czasu.
export const PHOTO_EXPORT_TIMEOUT_MS = 5 * 60_000;

// exportId pozwala potem usunąć z serwera dokładnie pobrane zdjęcia. null, gdy serwer nie przysłał nagłówka.
export async function downloadCameraPhotos(cameraId: string): Promise<{ blob: Blob; exportId: string | null }> {
  const sentToken = readToken();
  const init: RequestInit = { signal: AbortSignal.timeout(PHOTO_EXPORT_TIMEOUT_MS) };
  const response = await fetch(
    `${API_BASE}/cameras/${encodeURIComponent(cameraId)}/photos/export`,
    sentToken === null ? init : withToken(init, sentToken),
  );
  if (!response.ok) {
    const error = ApiError.safeParse(await response.json().catch(() => null));
    if (!error.success) {
      throw new ApiRequestError(response.status, 'http_error', `HTTP ${response.status}`);
    }
    if (response.status === 401 && error.data.error === 'unauthorized') {
      handleUnauthorized(sentToken);
    }
    throw new ApiRequestError(response.status, error.data.error, error.data.message);
  }
  return { blob: await response.blob(), exportId: response.headers.get(CAMERA_PHOTO_EXPORT_HEADER) };
}

function photoExportPath(cameraId: string, exportId: string): string {
  return `/cameras/${encodeURIComponent(cameraId)}/photos/exports/${encodeURIComponent(exportId)}`;
}

export function getCameraPhotoExport(cameraId: string, exportId: string): Promise<CameraPhotoExport> {
  return request(photoExportPath(cameraId, exportId), CameraPhotoExport);
}

export function deleteCameraPhotoExport(cameraId: string, exportId: string): Promise<CameraPhotoExportDeletion> {
  return request(photoExportPath(cameraId, exportId), CameraPhotoExportDeletion, { method: 'DELETE' });
}
