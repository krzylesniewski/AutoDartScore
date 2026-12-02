export type CameraErrorKind = 'denied' | 'not_found' | 'busy' | 'failed';

const KIND_BY_NAME: Readonly<Record<string, CameraErrorKind>> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'not_found',
  OverconstrainedError: 'not_found',
  NotReadableError: 'busy',
};

// Liczy się tylko nazwa błędu: OverconstrainedError nie dziedziczy po DOMException we wszystkich przeglądarkach.
export function cameraErrorKind(error: unknown): CameraErrorKind {
  if (typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string') {
    return KIND_BY_NAME[error.name] ?? 'failed';
  }
  return 'failed';
}
