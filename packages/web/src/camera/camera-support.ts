export type CameraSupport = 'ok' | 'insecure' | 'unsupported';

export interface CameraEnvironment {
  readonly isSecureContext: boolean;
  readonly hasGetUserMedia: boolean;
}

// Najpierw bezpieczny kontekst: Safari po http nie ma w ogóle navigator.mediaDevices, więc brak getUserMedia nie mówi wtedy nic o przeglądarce.
export function cameraSupport({ isSecureContext, hasGetUserMedia }: CameraEnvironment): CameraSupport {
  if (!isSecureContext) {
    return 'insecure';
  }
  return hasGetUserMedia ? 'ok' : 'unsupported';
}
