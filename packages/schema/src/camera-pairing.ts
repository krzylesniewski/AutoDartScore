import { z } from 'zod';

// name: null znaczy, że telefon nie podał nazwy. Zastępczą nazwę po polsku pokazuje front.
export const Camera = z.object({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  name: z.string().min(1).nullable(),
  pairedAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  liveHits: z.boolean(), // przełącznik „Rzuty z kamery” na laptopie
});
export type Camera = z.infer<typeof Camera>;

export const UpdateCameraRequest = z.object({ liveHits: z.boolean() });
export type UpdateCameraRequest = z.infer<typeof UpdateCameraRequest>;

export const CameraPairingCode = z.object({
  code: z.string().min(1),
  expiresAt: z.iso.datetime(),
});
export type CameraPairingCode = z.infer<typeof CameraPairingCode>;

export const PairCameraRequest = z.object({
  code: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(40).optional(),
});
export type PairCameraRequest = z.infer<typeof PairCameraRequest>;

export const PairCameraResponse = z.object({
  token: z.string().min(1),
  camera: Camera,
});
export type PairCameraResponse = z.infer<typeof PairCameraResponse>;
